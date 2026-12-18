import Foundation
import Capacitor

/// Bridges the web layer's Supabase session into the Keychain (and back) so native entry points
/// can act on the user's behalf, and relays native actions to the web layer so it can refresh.
@objc(NujSessionPlugin)
public class NujSessionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NujSessionPlugin"
    public let jsName = "NujSession"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    private var observer: NSObjectProtocol?

    override public func load() {
        observer = NotificationCenter.default.addObserver(
            forName: NujApi.didPerformActionNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            var data = JSObject()
            for (key, value) in notification.userInfo ?? [:] {
                if let key = key as? String, let value = value as? String { data[key] = value }
            }
            self?.notifyListeners("nativeAction", data: data, retainUntilConsumed: true)
        }
    }

    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
    }

    @objc func get(_ call: CAPPluginCall) {
        guard let session = NujSessionStore.load() else {
            call.resolve(["session": NSNull()])
            return
        }
        call.resolve(["session": [
            "supabaseUrl": session.supabaseUrl,
            "anonKey": session.anonKey,
            "accessToken": session.accessToken,
            "refreshToken": session.refreshToken,
            "expiresAt": session.expiresAt,
            "userId": session.userId,
        ]])
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let supabaseUrl = call.getString("supabaseUrl"),
              let anonKey = call.getString("anonKey"),
              let accessToken = call.getString("accessToken"),
              let refreshToken = call.getString("refreshToken"),
              let expiresAt = call.getDouble("expiresAt"),
              let userId = call.getString("userId") else {
            call.reject("Incomplete session")
            return
        }

        do {
            try NujSessionStore.save(NujSession(
                supabaseUrl: supabaseUrl,
                anonKey: anonKey,
                accessToken: accessToken,
                refreshToken: refreshToken,
                expiresAt: expiresAt,
                userId: userId
            ))
            call.resolve()
        } catch {
            call.reject("Unable to store session", nil, error)
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        NujSessionStore.clear()
        call.resolve()
    }
}
