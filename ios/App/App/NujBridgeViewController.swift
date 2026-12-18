import Capacitor

class NujBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(BadgePlugin())
        bridge?.registerPluginInstance(AppleSignInPlugin())
        bridge?.registerPluginInstance(NujSessionPlugin())
        // Capacitor just took over UNUserNotificationCenter; wrap its router so native actions still run first.
        NujNotificationDelegate.shared.install()
    }
}