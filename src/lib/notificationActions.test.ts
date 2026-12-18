import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  native: false,
  performCheckin: vi.fn(async () => undefined),
  acknowledge: vi.fn(async () => null),
  registerActionTypes: vi.fn(async () => undefined),
}));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => mocks.native, getPlatform: () => "ios" } }));
vi.mock("@capacitor/local-notifications", () => ({ LocalNotifications: { registerActionTypes: mocks.registerActionTypes, addListener: vi.fn() } }));
vi.mock("@/lib/checkin", () => ({ performCheckin: mocks.performCheckin }));
vi.mock("@/lib/nujs", () => ({ acknowledgeNujAndNotifySender: mocks.acknowledge }));

import {
  performNotificationAction,
  registerNotificationActionTypes,
  resolveNotificationAction,
} from "./notificationActions";

describe("resolveNotificationAction", () => {
  it("maps the lock-screen actions to check-in and acknowledge", () => {
    expect(resolveNotificationAction("NUJ_CHECK_IN", {})).toEqual({ kind: "check-in" });
    expect(resolveNotificationAction("NUJ_ACKNOWLEDGE", { aps: {}, data: { type: "new_nuj", nujId: "n-1" } }))
      .toEqual({ kind: "acknowledge-nuj", nujId: "n-1" });
    expect(resolveNotificationAction("NUJ_ACKNOWLEDGE", { type: "new_nuj" })).toEqual({ kind: "ignore" });
  });

  it("sends reminder taps to the check-in button and everything else to the dashboard", () => {
    expect(resolveNotificationAction("tap", { data: { type: "checkin_reminder" } })).toEqual({ kind: "open", path: "/check-in" });
    expect(resolveNotificationAction("tap", { data: { type: "new_nuj", nujId: "n-1" } })).toEqual({ kind: "open", path: "/dashboard" });
    expect(resolveNotificationAction(undefined, undefined)).toEqual({ kind: "open", path: "/dashboard" });
    expect(resolveNotificationAction("dismiss", {})).toEqual({ kind: "ignore" });
  });
});

describe("performNotificationAction", () => {
  beforeEach(() => {
    mocks.performCheckin.mockClear();
    mocks.acknowledge.mockClear();
    mocks.registerActionTypes.mockClear();
  });

  it("performs the matching write and leaves navigation intents alone", async () => {
    await performNotificationAction({ kind: "check-in" });
    expect(mocks.performCheckin).toHaveBeenCalledOnce();

    await performNotificationAction({ kind: "acknowledge-nuj", nujId: "n-1" });
    expect(mocks.acknowledge).toHaveBeenCalledWith("n-1");

    await performNotificationAction({ kind: "open", path: "/dashboard" });
    await performNotificationAction({ kind: "ignore" });
    expect(mocks.performCheckin).toHaveBeenCalledOnce();
    expect(mocks.acknowledge).toHaveBeenCalledOnce();
  });

  it("registers both categories natively and nothing on the web", async () => {
    mocks.native = false;
    await registerNotificationActionTypes();
    expect(mocks.registerActionTypes).not.toHaveBeenCalled();

    mocks.native = true;
    await registerNotificationActionTypes();
    expect(mocks.registerActionTypes).toHaveBeenCalledWith({
      types: [
        { id: "NUJ_CHECKIN_REMINDER", actions: [{ id: "NUJ_CHECK_IN", title: expect.stringContaining("I'm good") }] },
        { id: "NUJ_NEW_NUJ", actions: [{ id: "NUJ_ACKNOWLEDGE", title: expect.stringContaining("Got it") }] },
      ],
    });
  });
});
