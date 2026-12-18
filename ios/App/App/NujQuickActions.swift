import Foundation
import UIKit
import Capacitor

/// Home-screen quick actions (long-press the app icon). Declared in Info.plist under
/// UIApplicationShortcutItems; routed into the web app as nuj.social URLs so the existing
/// deep-link handling takes over.
enum NujQuickActions {
    static let checkIn = "social.nuj.app.checkin"
    static let whoIsAround = "social.nuj.app.dashboard"

    @discardableResult
    static func handle(_ item: UIApplicationShortcutItem) -> Bool {
        switch item.type {
        case checkIn:
            // Check in immediately so the screen the user lands on already says "You're here today".
            Task { try? await NujApi.shared.checkIn() }
            open(path: "/check-in")
            return true
        case whoIsAround:
            open(path: "/dashboard")
            return true
        default:
            return false
        }
    }

    private static func open(path: String) {
        guard let url = URL(string: "https://nuj.social\(path)") else { return }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
    }
}
