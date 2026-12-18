import Foundation
import Security

/// Supabase session mirrored from the web layer so native entry points (notification actions,
/// Siri / Shortcuts, quick actions) can call the API without the WebView running.
struct NujSession: Codable, Equatable {
    var supabaseUrl: String
    var anonKey: String
    var accessToken: String
    var refreshToken: String
    /// Unix seconds.
    var expiresAt: TimeInterval
    var userId: String

    var isExpiringSoon: Bool {
        expiresAt - Date().timeIntervalSince1970 < 60
    }
}

enum NujSessionStore {
    private static let service = "social.nuj.app.session"
    private static let account = "supabase"
    private static let queue = DispatchQueue(label: "social.nuj.app.session-store")

    static let didChangeNotification = Notification.Name("NujSessionStoreDidChange")

    static func load() -> NujSession? {
        queue.sync {
            var query = baseQuery()
            query[kSecReturnData as String] = true
            query[kSecMatchLimit as String] = kSecMatchLimitOne

            var item: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &item)
            guard status == errSecSuccess, let data = item as? Data else { return nil }
            return try? JSONDecoder().decode(NujSession.self, from: data)
        }
    }

    static func save(_ session: NujSession) throws {
        try queue.sync {
            let data = try JSONEncoder().encode(session)
            var query = baseQuery()
            let attributes: [String: Any] = [
                kSecValueData as String: data,
                // Readable after the first unlock so background actions and intents can use it.
                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
            ]

            var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
            if status == errSecItemNotFound {
                attributes.forEach { query[$0.key] = $0.value }
                status = SecItemAdd(query as CFDictionary, nil)
            }
            guard status == errSecSuccess else {
                throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
            }
        }
        NotificationCenter.default.post(name: didChangeNotification, object: nil)
    }

    static func clear() {
        queue.sync {
            SecItemDelete(baseQuery() as CFDictionary)
        }
        NotificationCenter.default.post(name: didChangeNotification, object: nil)
    }

    private static func baseQuery() -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }
}
