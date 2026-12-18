import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  performCheckin: vi.fn(async () => undefined),
  getCurrentUserId: vi.fn(async () => "user-1" as string | null),
  latest: null as string | null,
}));
vi.mock("@/lib/checkin", () => ({ performCheckin: mocks.performCheckin }));
vi.mock("@/lib/supabaseData", () => ({
  getCurrentUserId: mocks.getCurrentUserId,
  getLatestCheckinForUser: async () => mocks.latest,
  derivePresenceStatus: (value: string | null) => (value && new Date(value).toDateString() === new Date().toDateString() ? "today" : "few-days"),
}));

const storage = new Map<string, string>();
Object.defineProperty(window, "localStorage", { configurable: true, value: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
} });

import { loadAutoCheckinEnabled, maybeAutoCheckin, saveAutoCheckinEnabled } from "./autoCheckin";

describe("auto check-in on open", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.performCheckin.mockClear();
    mocks.latest = null;
  });

  it("does nothing unless the user opted in", async () => {
    expect(await maybeAutoCheckin()).toBe(false);
    expect(mocks.performCheckin).not.toHaveBeenCalled();
  });

  it("checks in once per day when enabled and dedupes concurrent calls", async () => {
    saveAutoCheckinEnabled(true);
    expect(loadAutoCheckinEnabled()).toBe(true);

    const [first, second] = await Promise.all([maybeAutoCheckin(), maybeAutoCheckin()]);
    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(mocks.performCheckin).toHaveBeenCalledOnce();

    mocks.latest = new Date().toISOString();
    expect(await maybeAutoCheckin()).toBe(false);
    expect(mocks.performCheckin).toHaveBeenCalledOnce();
  });
});
