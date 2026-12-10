import AuthenticationServices
import Capacitor
import CryptoKit
import Security
import UIKit

@objc(AppleSignInPlugin)
public class AppleSignInPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "AppleSignInPlugin"
    public let jsName = "AppleSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearPendingName", returnType: CAPPluginReturnPromise)
    ]

    private var pendingCall: CAPPluginCall?
    private var nonce: String?
    private var presentationWindow: UIWindow?

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pendingCall == nil else {
                call.reject("Apple sign-in is already in progress.")
                return
            }
            guard let window = self.bridge?.viewController?.view.window else {
                call.reject("Unable to open Apple sign-in.")
                return
            }

            var bytes = [UInt8](repeating: 0, count: 32)
            guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
                call.reject("Unable to prepare Apple sign-in.")
                return
            }
            let rawNonce = bytes.map { String(format: "%02x", $0) }.joined()
            let hashedNonce = SHA256.hash(data: Data(rawNonce.utf8)).map { String(format: "%02x", $0) }.joined()
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            request.nonce = hashedNonce

            self.pendingCall = call
            self.nonce = rawNonce
            self.presentationWindow = window
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    @objc func clearPendingName(_ call: CAPPluginCall) {
        guard let user = call.getString("user"), !user.isEmpty else {
            call.reject("Missing Apple user identifier.")
            return
        }
        UserDefaults.standard.removeObject(forKey: "appleSignIn.pendingName.\(user)")
        call.resolve()
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return presentationWindow!
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = pendingCall else { return }
        defer { clearRequest() }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let token = String(data: tokenData, encoding: .utf8),
              let nonce = nonce else {
            call.reject("Apple did not return a valid identity token.")
            return
        }

        let authorizationCode = credential.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? ""
        let nameKey = "appleSignIn.pendingName.\(credential.user)"
        if let fullName = credential.fullName {
            let name = [fullName.givenName, fullName.middleName, fullName.familyName]
                .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
                .joined(separator: " ")
            if !name.isEmpty {
                UserDefaults.standard.set(name, forKey: nameKey)
            }
        }

        call.resolve([
            "token": token,
            "nonce": nonce,
            "user": credential.user,
            "authorizationCode": authorizationCode,
            "name": UserDefaults.standard.string(forKey: nameKey) ?? ""
        ])
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = pendingCall else { return }
        defer { clearRequest() }
        if let authorizationError = error as? ASAuthorizationError, authorizationError.code == .canceled {
            call.reject("Apple sign-in was cancelled.", "CANCELED")
        } else {
            call.reject("Apple sign-in failed. Please try again.", nil, error)
        }
    }

    private func clearRequest() {
        pendingCall = nil
        nonce = nil
        presentationWindow = nil
    }
}
