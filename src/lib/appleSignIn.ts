import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "./supabase";

interface AppleCredential {
  token: string;
  nonce: string;
  user: string;
  authorizationCode?: string;
  name: string;
}

interface AppleSignInPlugin {
  signIn(): Promise<AppleCredential>;
  clearPendingName(options: { user: string }): Promise<void>;
}

const AppleSignIn = registerPlugin<AppleSignInPlugin>("AppleSignIn");

let signInInProgress = false;
const completionListeners = new Set<() => void>();

export const isAppleSignInInProgress = () => signInInProgress;

export const onAppleSignInComplete = (listener: () => void) => {
  completionListeners.add(listener);
  return () => { completionListeners.delete(listener); };
};

export const isAppleSignInEnabled = () =>
  import.meta.env.VITE_ENABLE_APPLE_SIGN_IN === "true"
  && Capacitor.isNativePlatform()
  && Capacitor.getPlatform() === "ios";

export const requestAppleAuthorizationCode = async (): Promise<string> => {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "ios") {
    throw new Error("Please delete your account in the NUJ iPhone app, or contact support for help.");
  }
  try {
    const credential = await AppleSignIn.signIn();
    if (!credential.authorizationCode) throw new Error("Apple did not provide an authorization code.");
    return credential.authorizationCode;
  } catch (failure) {
    if (failure instanceof Error && "code" in failure && failure.code === "CANCELED") {
      throw new Error("Apple confirmation cancelled. Your account hasn't been deleted.");
    }
    console.error("Apple account confirmation failed:", failure);
    throw new Error("Couldn't confirm your Apple account. Please try again.");
  }
};

export const loginWithApple = async (): Promise<{ notice?: string }> => {
  if (signInInProgress) throw new Error("Apple sign-in is already in progress.");
  signInInProgress = true;
  try {
    return await completeAppleSignIn();
  } finally {
    signInInProgress = false;
    for (const listener of completionListeners) listener();
  }
};

const completeAppleSignIn = async (): Promise<{ notice?: string }> => {
  const credential = await AppleSignIn.signIn();
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "apple",
    token: credential.token,
    nonce: credential.nonce,
  });
  if (error) throw error;
  if (!data.user || !data.session) throw new Error("Apple sign-in did not create a session.");

  let credentialNotice: string | undefined;
  if (credential.authorizationCode) {
    try {
      const { error: linkError } = await supabase.functions.invoke("apple-link", {
        method: "POST",
        headers: { Authorization: `Bearer ${data.session.access_token}` },
        body: { authorizationCode: credential.authorizationCode },
      });
      if (linkError) throw linkError;
    } catch (linkError) {
      console.warn("Unable to store Apple credentials for revocation:", linkError);
      credentialNotice = "You're signed in. You may need to confirm your Apple account if you delete your NUJ account.";
    }
  } else {
    credentialNotice = "You're signed in. You may need to confirm your Apple account if you delete your NUJ account.";
  }

  const name = credential.name.trim().replace(/\s+/g, " ");
  try {
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("username")
      .eq("id", data.user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) throw new Error("Apple sign-in profile was not created.");

    const isFallbackName = (value: string | null) => !value?.trim()
      || value === "NUJ user" || value === `NUJ user ${data.user.id.slice(0, 6)}`
      || value === `NUJ user ${data.user.id}`
      || value === "Unknown user" || value === data.user.email;
    const username = profile.username;
    if (!name) {
      const notice = [credentialNotice, isFallbackName(username) ? "You can add a username in your profile." : undefined].filter(Boolean).join(" ");
      return notice ? { notice } : {};
    }

    const metadata = data.user.user_metadata;
    if (!metadata?.full_name && !metadata?.name && !metadata?.username) {
      const { error: metadataError } = await supabase.auth.updateUser({ data: { full_name: name } });
      if (metadataError) throw metadataError;
    }

    if (isFallbackName(username)) {
      const update = supabase
        .from("profiles")
        .update({ username: name, name })
        .eq("id", data.user.id);
      const { data: updated, error: updateError } = await (username === null
        ? update.is("username", null)
        : update.eq("username", username))
        .select("username")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!updated) {
        const { data: current, error: currentError } = await supabase
          .from("profiles")
          .select("username")
          .eq("id", data.user.id)
          .maybeSingle();
        if (currentError) throw currentError;
        if (!current || isFallbackName(current.username)) {
          throw new Error("Apple sign-in profile name was not updated.");
        }
      }
    }
    await AppleSignIn.clearPendingName({ user: credential.user });
    return credentialNotice ? { notice: credentialNotice } : {};
  } catch (failure) {
    console.error("Could not save Apple sign-in name", failure);
    return { notice: [credentialNotice, "Couldn't save your name. You can update your username in your profile."].filter(Boolean).join(" ") };
  }
};
