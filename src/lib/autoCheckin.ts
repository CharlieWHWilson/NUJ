import { performCheckin } from "@/lib/checkin";
import { derivePresenceStatus, getCurrentUserId, getLatestCheckinForUser } from "@/lib/supabaseData";

export const AUTO_CHECKIN_STORAGE_KEY = "nuj.auto_checkin_on_open";

export const loadAutoCheckinEnabled = () => {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(AUTO_CHECKIN_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};

export const saveAutoCheckinEnabled = (enabled: boolean) => {
  if (typeof window === "undefined") return;
  try {
    if (enabled) window.localStorage.setItem(AUTO_CHECKIN_STORAGE_KEY, "1");
    else window.localStorage.removeItem(AUTO_CHECKIN_STORAGE_KEY);
  } catch {
    // Storage unavailable; the setting simply won't persist.
  }
};

let inFlight: Promise<boolean> | null = null;

// Opt-in: opening (or returning to) the app counts as today's check-in. Returns true if it checked in.
export const maybeAutoCheckin = async (): Promise<boolean> => {
  if (!loadAutoCheckinEnabled()) return false;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const userId = await getCurrentUserId();
      if (!userId) return false;
      const latest = await getLatestCheckinForUser(userId);
      if (derivePresenceStatus(latest) === "today") return false;
      await performCheckin();
      return true;
    } catch (error) {
      console.warn("Automatic check-in failed", error);
      return false;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
};
