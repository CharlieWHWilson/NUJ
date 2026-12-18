import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import {
  ACKNOWLEDGE_NUJ_ACTION_ID,
  CHECKIN_ACTION_ID,
  CHECKIN_REMINDER_CATEGORY,
  CHECKIN_REMINDER_PUSH_TYPE,
  NEW_NUJ_CATEGORY,
} from "@/lib/notificationCategories";
import { performCheckin } from "@/lib/checkin";
import { acknowledgeNujAndNotifySender } from "@/lib/nujs";

export type NotificationActionIntent =
  | { kind: "check-in" }
  | { kind: "acknowledge-nuj"; nujId: string }
  | { kind: "open"; path: string }
  | { kind: "ignore" };

const isNative = () => Capacitor.isNativePlatform();

// iOS categories are app-wide, so registering them through LocalNotifications also makes the
// actions appear on APNs pushes whose `aps.category` matches.
export const registerNotificationActionTypes = async () => {
  if (!isNative()) return;
  try {
    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: CHECKIN_REMINDER_CATEGORY,
          actions: [{ id: CHECKIN_ACTION_ID, title: "👍 I'm good" }],
        },
        {
          id: NEW_NUJ_CATEGORY,
          actions: [{ id: ACKNOWLEDGE_NUJ_ACTION_ID, title: "👋 Got it" }],
        },
      ],
    });
  } catch (error) {
    console.warn("Failed to register notification actions", error);
  }
};

// Push payloads nest the app data under `data`; local notifications use `extra`.
const readPayload = (raw: unknown): Record<string, unknown> => {
  if (!raw || typeof raw !== "object") return {};
  const record = raw as Record<string, unknown>;
  const nested = record.data;
  return nested && typeof nested === "object" ? nested as Record<string, unknown> : record;
};

export const resolveNotificationAction = (actionId: string | undefined, rawPayload: unknown): NotificationActionIntent => {
  const payload = readPayload(rawPayload);

  if (actionId === CHECKIN_ACTION_ID) return { kind: "check-in" };
  if (actionId === ACKNOWLEDGE_NUJ_ACTION_ID) {
    return typeof payload.nujId === "string" ? { kind: "acknowledge-nuj", nujId: payload.nujId } : { kind: "ignore" };
  }
  if (actionId === "dismiss") return { kind: "ignore" };

  // Default tap: reminders land on the check-in button, everything else on the dashboard.
  return { kind: "open", path: payload.type === CHECKIN_REMINDER_PUSH_TYPE ? "/check-in" : "/dashboard" };
};

// Native code already performed these on iOS; re-running them is idempotent and covers the case
// where the native session wasn't available.
export const performNotificationAction = async (intent: NotificationActionIntent) => {
  switch (intent.kind) {
    case "check-in":
      await performCheckin();
      return;
    case "acknowledge-nuj":
      await acknowledgeNujAndNotifySender(intent.nujId);
      if (typeof window !== "undefined") window.dispatchEvent(new Event("nuj:refresh"));
      return;
    default:
      return;
  }
};

let localListenerRegistered = false;

export const registerLocalNotificationActionListener = () => {
  if (!isNative() || localListenerRegistered) return;
  localListenerRegistered = true;

  void LocalNotifications.addListener("localNotificationActionPerformed", async (event) => {
    const intent = resolveNotificationAction(event.actionId, event.notification?.extra);
    try {
      await performNotificationAction(intent);
    } catch (error) {
      console.warn("Notification action failed", error);
    }
  });
};
