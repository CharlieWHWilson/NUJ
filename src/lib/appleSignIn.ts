import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "./supabase";

interface AppleCredential {
  token: string;
  nonce: string;
  user: string;
  name: string;
}

interface AppleSignInPlugin {
  signIn(): Promise<AppleCredential>;
  clearPendingName(options: { user: string }): Promise<void>;
}

const AppleSignIn = registerPlugin<AppleSignInPlugin>("AppleSignIn");

export const isAppleSignInEnabled = () =>
  import.meta.env.VITE_ENABLE_APPLE_SIGN_IN === "true"
  && Capacitor.isNativePlatform()
  && Capacitor.getPlatform() === "ios";

export const loginWithApple = async (): Promise<{ notice?: string }> => {
  const credential = await AppleSignIn.signIn();
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "apple",
    token: credential.token,
    nonce: credential.nonce,
  });
  if (error) throw error;
  if (!data.user || !data.session) throw new Error("Apple sign-in did not create a session.");

  const name = credential.name.trim().replace(/\s+/g, " ");
  try {
    if (!name) {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("username")
        .eq("id", data.user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      return !profile?.username?.trim() || profile.username === data.user.email || profile.username === "Unknown user"
        ? { notice: "You can add your name in your profile." }
        : {};
    }

    const metadata = data.user.user_metadata;
    if (!metadata?.full_name && !metadata?.name && !metadata?.username) {
      const { error: metadataError } = await supabase.auth.updateUser({ data: { full_name: name } });
      if (metadataError) throw metadataError;
    }

    if (data.user.email) {
      const { error: profileError } = await supabase
        .from("profiles")
        .update({ username: name, name })
        .eq("id", data.user.id)
        .eq("username", data.user.email);
      if (profileError) throw profileError;
    }
    await AppleSignIn.clearPendingName({ user: credential.user });
    return {};
  } catch (failure) {
    console.error("Could not save Apple sign-in name", failure);
    return { notice: "Your name couldn't be saved. You can update it in your profile." };
  }
};
