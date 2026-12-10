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

  // Best effort: lets the server revoke the Apple token when the account is deleted.
  if (credential.authorizationCode) {
    try {
      await supabase.functions.invoke("apple-link", {
        method: "POST",
        headers: { Authorization: `Bearer ${data.session.access_token}` },
        body: { authorizationCode: credential.authorizationCode },
      });
    } catch (linkError) {
      console.warn("Unable to store Apple credentials for revocation:", linkError);
    }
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
      return isFallbackName(username)
        ? { notice: "You can add your name in your profile." }
        : {};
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
    return {};
  } catch (failure) {
    console.error("Could not save Apple sign-in name", failure);
    return { notice: "Your name couldn't be saved. You can update it in your profile." };
  }
};
