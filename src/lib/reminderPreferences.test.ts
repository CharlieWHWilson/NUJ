import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  upsert: vi.fn(),
  setServerDelivery: vi.fn(),
  native: vi.fn(),
  platform: vi.fn(),
  token: vi.fn(),
  userId: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.native, getPlatform: mocks.platform },
}));
vi.mock("@/lib/supabase", () => ({ supabase: { from: () => ({ upsert: mocks.upsert }) } }));
vi.mock("@/lib/dailyReminder", () => ({
  loadDailyReminderSettings: vi.fn(),
  scheduleDailyReminderNotification: vi.fn(),
  setServerReminderDeliveryActive: mocks.setServerDelivery,
}));
vi.mock("@/lib/pushNotifications", () => ({ getStoredPushToken: mocks.token }));
vi.mock("@/lib/supabaseData", () => ({ getCurrentUserId: mocks.userId }));

import { syncReminderPreferences } from "./reminderPreferences";

const settings = { enabled: true, time: "08:00", intervalDays: 1 };

describe("server reminder activation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.native.mockReturnValue(true);
    mocks.platform.mockReturnValue("ios");
    mocks.token.mockReturnValue("device-token");
    mocks.userId.mockResolvedValue("user-id");
    vi.stubEnv("VITE_SERVER_CHECKIN_REMINDERS_ENABLED", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("keeps local reminders and disables server delivery by default", async () => {
    await expect(syncReminderPreferences(settings)).resolves.toBe(false);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }), expect.anything());
    expect(mocks.setServerDelivery).toHaveBeenCalledWith(false);
  });

  it("only switches delivery when explicitly enabled and a push token exists", async () => {
    vi.stubEnv("VITE_SERVER_CHECKIN_REMINDERS_ENABLED", "true");
    await expect(syncReminderPreferences(settings)).resolves.toBe(true);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }), expect.anything());
    expect(mocks.setServerDelivery).toHaveBeenCalledWith(true);
    mocks.token.mockReturnValue(null);
    await expect(syncReminderPreferences(settings)).resolves.toBe(false);
    expect(mocks.setServerDelivery).toHaveBeenLastCalledWith(false);
  });

  it("keeps local reminders when the preference cannot be synchronized", async () => {
    vi.stubEnv("VITE_SERVER_CHECKIN_REMINDERS_ENABLED", "true");
    mocks.upsert.mockResolvedValue({ error: { message: "offline" } });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(syncReminderPreferences(settings)).resolves.toBe(false);
    expect(mocks.setServerDelivery).toHaveBeenCalledWith(false);
    warning.mockRestore();
  });
});
