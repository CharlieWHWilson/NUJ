import AppIntents
import Foundation

/// Siri and Shortcuts require confirmation before checking in, including when run by an automation.
@available(iOS 16.0, *)
struct CheckInIntent: AppIntent {
    static var title: LocalizedStringResource = "Check in on NUJ"
    static var description = IntentDescription(
        "Lets your mates know you're around today, without opening the app.",
        categoryName: "Check-in"
    )
    static var openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await requestConfirmation()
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
