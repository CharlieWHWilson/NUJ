import Foundation
import UIKit

enum NujApiError: LocalizedError {
    case notSignedIn
    case sessionExpired
    case server(status: Int, message: String)

    var errorDescription: String? {
        switch self {
        case .notSignedIn:
            return "Open NUJ and sign in first."
        case .sessionExpired:
            return "Your NUJ session needs a refresh. Open the app once and try again."
        case .server(_, let message):
            return message
        }
    }
}

/// Minimal Supabase REST client for native, WebView-free actions. Refreshed tokens are written back
/// to the shared session store; the web layer adopts them on its next read (see nativeSession.ts).
final class NujApi {
    static let shared = NujApi()

    /// Posted after a successful native action so the web layer can refresh what it shows.
    static let didPerformActionNotification = Notification.Name("NujApiDidPerformAction")

    private let session = URLSession(configuration: .ephemeral)
    private let isoFormatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    @discardableResult
    func checkIn() async throws -> Date {
        let current = try await validSession()
        let (data, _) = try await request(
            path: "/rest/v1/rpc/record_my_checkin",
            method: "POST",
            body: Data("{}".utf8),
            session: current
        )

        let checkedAt = (try? JSONDecoder().decode(String.self, from: data)).flatMap(parseTimestamp) ?? Date()
        await refreshBadge(session: current)
        notifyWebLayer(action: "check_in", payload: ["checkedInAt": isoFormatter.string(from: checkedAt)])
        return checkedAt
    }

    func acknowledgeNuj(id nujId: String) async throws {
        let current = try await validSession()
        let acknowledgedAt = isoFormatter.string(from: Date())
        let encodedId = nujId.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? nujId
        let body = try JSONSerialization.data(withJSONObject: ["acknowledged_at": acknowledgedAt])
        _ = try await request(
            path: "/rest/v1/nujs?id=eq.\(encodedId)&recipient_user_id=eq.\(current.userId)",
            method: "PATCH",
            body: body,
            session: current,
            extraHeaders: ["Prefer": "return=minimal"]
        )

        // The sender's "acknowledged" push is best-effort; the acknowledgement itself already saved.
        let pushBody = try JSONSerialization.data(withJSONObject: ["data": ["type": "nuj_acknowledged", "nujId": nujId]])
        _ = try? await request(path: "/functions/v1/send-nuj-push", method: "POST", body: pushBody, session: current)

        await refreshBadge(session: current)
        notifyWebLayer(action: "acknowledge_nuj", payload: ["nujId": nujId])
    }

    // MARK: - Session

    private func validSession() async throws -> NujSession {
        guard let stored = NujSessionStore.load() else { throw NujApiError.notSignedIn }
        guard stored.isExpiringSoon else { return stored }
        return try await refresh(stored)
    }

    private func refresh(_ stale: NujSession) async throws -> NujSession {
        guard let url = URL(string: "\(stale.supabaseUrl)/auth/v1/token?grant_type=refresh_token") else {
            throw NujApiError.sessionExpired
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue(stale.anonKey, forHTTPHeaderField: "apikey")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["refresh_token": stale.refreshToken])

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let accessToken = json["access_token"] as? String,
              let refreshToken = json["refresh_token"] as? String else {
            throw NujApiError.sessionExpired
        }

        let expiresAt: TimeInterval
        if let explicit = json["expires_at"] as? TimeInterval {
            expiresAt = explicit
        } else if let expiresIn = json["expires_in"] as? TimeInterval {
            expiresAt = Date().timeIntervalSince1970 + expiresIn
        } else {
            expiresAt = Date().timeIntervalSince1970 + 3600
        }
        let userId = ((json["user"] as? [String: Any])?["id"] as? String) ?? stale.userId

        let refreshed = NujSession(
            supabaseUrl: stale.supabaseUrl,
            anonKey: stale.anonKey,
            accessToken: accessToken,
            refreshToken: refreshToken,
            expiresAt: expiresAt,
            userId: userId
        )
        try NujSessionStore.save(refreshed)
        return refreshed
    }

    // MARK: - Requests

    @discardableResult
    private func request(
        path: String,
        method: String,
        body: Data?,
        session current: NujSession,
        extraHeaders: [String: String] = [:]
    ) async throws -> (Data, HTTPURLResponse) {
        guard let url = URL(string: current.supabaseUrl + path) else {
            throw NujApiError.server(status: 0, message: "Invalid NUJ API URL.")
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpBody = body
        request.setValue(current.anonKey, forHTTPHeaderField: "apikey")
        request.setValue("Bearer \(current.accessToken)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        extraHeaders.forEach { request.setValue($0.value, forHTTPHeaderField: $0.key) }

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw NujApiError.server(status: 0, message: "No response from NUJ.")
        }
        if http.statusCode == 401 { throw NujApiError.sessionExpired }
        guard (200..<300).contains(http.statusCode) else {
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            let message = (json?["message"] as? String) ?? (json?["error"] as? String) ?? "NUJ couldn't complete that right now."
            throw NujApiError.server(status: http.statusCode, message: message)
        }
        return (data, http)
    }

    private func refreshBadge(session current: NujSession) async {
        guard let result = try? await request(
            path: "/rest/v1/rpc/get_my_badge_count",
            method: "POST",
            body: Data("{}".utf8),
            session: current
        ), let count = try? JSONDecoder().decode(Int.self, from: result.0) else { return }

        await MainActor.run {
            UIApplication.shared.applicationIconBadgeNumber = max(0, count)
        }
    }

    private func notifyWebLayer(action: String, payload: [String: Any]) {
        var userInfo = payload
        userInfo["action"] = action
        NotificationCenter.default.post(name: NujApi.didPerformActionNotification, object: nil, userInfo: userInfo)
    }

    private func parseTimestamp(_ value: String) -> Date? {
        if let date = isoFormatter.date(from: value) { return date }
        let plain = ISO8601DateFormatter()
        return plain.date(from: value)
    }
}
