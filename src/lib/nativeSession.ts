import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { SupportedStorage } from "@supabase/supabase-js";

export interface NativeSession {
  supabaseUrl: string;
  anonKey: string;
  accessToken: string;
  refreshToken: string;
  /** Unix seconds. */
  expiresAt: number;
  userId: string;
}

export interface NativeActionEvent {
  action: "check_in" | "acknowledge_nuj" | string;
  checkedInAt?: string;
  nujId?: string;
}

interface NujSessionPlugin {
  get(): Promise<{ session: NativeSession | null }>;
  set(session: NativeSession): Promise<void>;
  clear(): Promise<void>;
  addListener(eventName: "nativeAction", listener: (event: NativeActionEvent) => void): Promise<PluginListenerHandle>;
}

export const NujSession = registerPlugin<NujSessionPlugin>("NujSession");

const isNativeIos = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";

interface StoredSupabaseSession {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  user?: { id?: string } | null;
}

const parseStoredSession = (raw: string | null): StoredSupabaseSession | null => {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed as StoredSupabaseSession : null;
  } catch {
    return null;
  }
};

// Native code (Siri, notification actions) only ever touches the session while the WebView is
// suspended or not running, so the Keychain only needs consulting on start-up and on resume.
let nativeCheckPending = true;
let listenersRegistered = false;

export const markNativeSessionCheckPending = () => {
  nativeCheckPending = true;
};

const registerResumeListeners = () => {
  if (listenersRegistered || typeof document === "undefined") return;
  listenersRegistered = true;
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) markNativeSessionCheckPending();
  });
};

// Resolved on every call (like Supabase's default adapter) so tests and environments that swap
// out window.localStorage keep working.
const browserStorage: SupportedStorage = {
  getItem(key) {
    try {
      return globalThis.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key, value) {
    try {
      globalThis.localStorage.setItem(key, value);
    } catch {
      // Storage unavailable; session stays in memory for this page load.
    }
  },
  removeItem(key) {
    try {
      globalThis.localStorage.removeItem(key);
    } catch {
      // Nothing to remove.
    }
  },
};

const adoptNativeSession = async (
  key: string,
  storedRaw: string | null,
): Promise<string | null> => {
  const stored = parseStoredSession(storedRaw);
  if (!stored?.refresh_token || !stored.user?.id) return storedRaw;

  const { session: native } = await NujSession.get();
  if (!native || native.refreshToken === stored.refresh_token) return storedRaw;
  if (native.userId !== stored.user.id) {
    console.warn("Ignoring native session for a different user");
    return storedRaw;
  }
  if ((stored.expires_at ?? 0) >= native.expiresAt) return storedRaw;

  const merged = {
    ...stored,
    access_token: native.accessToken,
    refresh_token: native.refreshToken,
    expires_at: native.expiresAt,
  };
  const mergedRaw = JSON.stringify(merged);
  browserStorage.setItem(key, mergedRaw);
  return mergedRaw;
};

export const createNativeAwareAuthStorage = (config: { supabaseUrl: string; anonKey: string }): SupportedStorage => {
  if (!isNativeIos() || typeof window === "undefined") {
    return browserStorage;
  }

  registerResumeListeners();

  return {
    async getItem(key) {
      const raw = browserStorage.getItem(key) as string | null;
      if (!nativeCheckPending) return raw;
      nativeCheckPending = false;
      try {
        return await adoptNativeSession(key, raw);
      } catch (error) {
        console.warn("Unable to read native session", error);
        return raw;
      }
    },
    async setItem(key, value) {
      browserStorage.setItem(key, value);
      const session = parseStoredSession(value);
      if (!session?.access_token || !session.refresh_token || !session.user?.id) return;
      try {
        await NujSession.set({
          supabaseUrl: config.supabaseUrl,
          anonKey: config.anonKey,
          accessToken: session.access_token,
          refreshToken: session.refresh_token,
          expiresAt: session.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
          userId: session.user.id,
        });
      } catch (error) {
        console.warn("Unable to mirror session natively", error);
      }
    },
    async removeItem(key) {
      browserStorage.removeItem(key);
      try {
        await NujSession.clear();
      } catch (error) {
        console.warn("Unable to clear native session", error);
      }
    },
  };
};

export const addNativeActionListener = async (listener: (event: NativeActionEvent) => void) => {
  if (!isNativeIos()) return null;
  return NujSession.addListener("nativeAction", listener);
};
