import Foundation
import UIKit
import UserNotifications

/// Performs NUJ notification actions natively so they work from the lock screen even when the
/// WebView never boots, then forwards every notification event to Capacitor's own router so the
/// web layer still hears about it and refreshes.
final class NujNotificationDelegate: NSObject, UNUserNotificationCenterDelegate {
    static let shared = NujNotificationDelegate()

    // Mirrored in src/lib/notificationCategories.ts and the edge functions.
    static let checkInCategory = "NUJ_CHECKIN_REMINDER"
    static let checkInAction = "NUJ_CHECK_IN"
    static let newNujCategory = "NUJ_NEW_NUJ"
    static let acknowledgeNujAction = "NUJ_ACKNOWLEDGE"

    private weak var forward: UNUserNotificationCenterDelegate?

    /// Wraps whatever delegate is currently installed (Capacitor's router once the bridge loads).
    func install() {
        let center = UNUserNotificationCenter.current()
        guard center.delegate !== self else { return }
        forward = center.delegate
        center.delegate = self
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        let selector = #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:willPresent:withCompletionHandler:))
        if let forward, forward.responds(to: selector) {
            forward.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
        } else {
            completionHandler([])
        }
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let forward = self.forward
        let forwardToCapacitor = {
            let selector = #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:didReceive:withCompletionHandler:))
            if let forward, forward.responds(to: selector) {
                forward.userNotificationCenter?(center, didReceive: response, withCompletionHandler: {})
            }
        }

        guard let work = nativeWork(for: response) else {
            forwardToCapacitor()
            completionHandler()
            return
        }

        let backgroundTask = BackgroundTaskHandle(name: "nuj.notification-action")
        Task {
            do {
                try await work()
            } catch {
                NSLog("NUJ notification action failed: \(error.localizedDescription)")
            }
            await MainActor.run {
                // The web layer re-runs the same (idempotent) action if it boots, so a native
                // failure still gets a second chance.
                forwardToCapacitor()
                completionHandler()
                backgroundTask.end()
            }
        }
    }

    private func nativeWork(for response: UNNotificationResponse) -> (() async throws -> Void)? {
        switch response.actionIdentifier {
        case Self.checkInAction:
            return { try await NujApi.shared.checkIn() }
        case Self.acknowledgeNujAction:
            guard let nujId = Self.nujId(from: response.notification.request.content.userInfo) else { return nil }
            return { try await NujApi.shared.acknowledgeNuj(id: nujId) }
        default:
            return nil
        }
    }

    private static func nujId(from userInfo: [AnyHashable: Any]) -> String? {
        let data = userInfo["data"] as? [AnyHashable: Any]
        return (data?["nujId"] as? String) ?? (userInfo["nujId"] as? String)
    }
}

/// Keeps the process alive long enough to finish a network call started from a notification action.
final class BackgroundTaskHandle {
    private var identifier: UIBackgroundTaskIdentifier = .invalid
    private let lock = NSLock()

    init(name: String) {
        identifier = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
            self?.end()
        }
    }

    func end() {
        lock.lock()
        defer { lock.unlock() }
        guard identifier != .invalid else { return }
        UIApplication.shared.endBackgroundTask(identifier)
        identifier = .invalid
    }
}
