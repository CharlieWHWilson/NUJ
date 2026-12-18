import AppIntents
import Foundation

/// "Hey Siri, check in on NUJ" — also exposed to Shortcuts automations (e.g. when an alarm stops,
/// when arriving home, from an NFC tag), Spotlight and the Action Button. Runs in-process without
/// opening the app, using the session mirrored by NujSessionPlugin.
@available(iOS 16.0, *)
struct CheckInIntent: AppIntent {
    static var title: LocalizedStringResource = "Check in on NUJ"
    static var description = IntentDescription(
        "Lets your mates know you're around today, without opening the app.",
        categoryName: "Check-in"
    )
    static var openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await NujApi.shared.checkIn()
        return .result(dialog: "You're checked in. Your mates will see you're around today.")
    }
}

@available(iOS 16.0, *)
struct NujShortcuts: AppShortcutsProvider {
    static var shortcutTileColor: ShortcutTileColor = .navy

    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: CheckInIntent(),
            phrases: [
                "Check in on \(.applicationName)",
                "I'm good on \(.applicationName)",
                "Tell \(.applicationName) I'm here",
            ],
            shortTitle: "Check in",
            systemImageName: "hand.thumbsup"
        )
    }
}
