import { upsertCurrentUserCheckin } from "@/lib/supabaseData";
import { recordLastCheckin } from "@/lib/dailyReminder";
import { clearAttentionBadgeCount, setNeedsCheckInAndSyncBadge } from "@/lib/attentionBadge";

export const CHECKIN_UPDATED_EVENT = "nuj:checkin-updated";

// Shared by the check-in button and every low-touch entry point (notification actions, auto check-in).
export const performCheckin = async () => {
  await upsertCurrentUserCheckin();
  recordLastCheckin(new Date());
  await clearAttentionBadgeCount();
  await setNeedsCheckInAndSyncBadge(false);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHECKIN_UPDATED_EVENT));
    window.dispatchEvent(new Event("nuj:refresh"));
  }
};
