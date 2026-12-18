import { Capacitor } from "@capacitor/core";
import { supabase } from "@/lib/supabase";
import {
  loadDailyReminderSettings,
  scheduleDailyReminderNotification,
  setServerReminderDeliveryActive,
  type DailyReminderSettings,
} from "@/lib/dailyReminder";
import { getStoredPushToken } from "@/lib/pushNotifications";
import { getCurrentUserId } from "@/lib/supabaseData";

export const getDeviceTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

// Server delivery needs somewhere to push to; without an iOS push token we keep local reminders.
const serverRemindersEnabled = () => import.meta.env.VITE_SERVER_CHECKIN_REMINDERS_ENABLED === "true";
const canUseServerDelivery = () =>
  serverRemindersEnabled()
  && Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios" && Boolean(getStoredPushToken());

// Mirrors the device's reminder settings to reminder_preferences so send-checkin-reminders can
// nudge only people who haven't checked in. Returns whether the server now owns delivery here.
export const syncReminderPreferences = async (settings: DailyReminderSettings = loadDailyReminderSettings()) => {
  const userId = await getCurrentUserId();
  if (!userId) {
    setServerReminderDeliveryActive(false);
    return false;
  }

  const serverDelivery = settings.enabled && canUseServerDelivery();
  const { error } = await supabase.from("reminder_preferences").upsert(
    {
      user_id: userId,
      enabled: settings.enabled && serverRemindersEnabled(),
      reminder_time: settings.time,
      interval_days: settings.intervalDays,
      timezone: getDeviceTimezone(),
    },
    { onConflict: "user_id" },
  );

  if (error) {
    console.warn("Failed to sync reminder preferences", error.message);
    setServerReminderDeliveryActive(false);
    return false;
  }

  setServerReminderDeliveryActive(serverDelivery);
  return serverDelivery;
};

export const syncReminderPreferencesAndSchedule = async (settings?: DailyReminderSettings) => {
  try {
    await syncReminderPreferences(settings);
  } catch (error) {
    console.warn("Failed to sync reminder preferences", error);
    setServerReminderDeliveryActive(false);
  }
  await scheduleDailyReminderNotification();
};
