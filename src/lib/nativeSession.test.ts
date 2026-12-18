import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  native: true,
  plugin: {
    get: vi.fn(async () => ({ session: null as null | Record<string, unknown> })),
    set: vi.fn(async () => undefined),
    clear: vi.fn(async () => undefined),
    addListener: vi.fn(),
  },
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => mocks.native, getPlatform: () => "ios" },
  registerPlugin: () => mocks.plugin,
}));

const storage = new Map<string, string>();
Object.defineProperty(window, "localStorage", { configurable: true, value: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
} });

import { createNativeAwareAuthStorage, markNativeSessionCheckPending } from "./nativeSession";

const key = "sb-test-auth-token";
const webSession = {
  access_token: "web-access",
  refresh_token: "web-refresh",
  expires_at: 1_000,
  user: { id: "user-1" },
};
const config = { supabaseUrl: "https://example.supabase.co", anonKey: "anon" };

describe("native-aware auth storage", () => {
  beforeEach(() => {
    mocks.native = true;
    mocks.plugin.get.mockReset();
    mocks.plugin.set.mockReset();
    mocks.plugin.clear.mockReset();
    mocks.plugin.get.mockResolvedValue({ session: null });
    window.localStorage.clear();
    window.localStorage.setItem(key, JSON.stringify(webSession));
    markNativeSessionCheckPending();
  });

  it("mirrors persisted sessions into the Keychain and clears them on sign-out", async () => {
    const storage = createNativeAwareAuthStorage(config);
    await storage.setItem(key, JSON.stringify(webSession));
    expect(mocks.plugin.set).toHaveBeenCalledWith({
      supabaseUrl: config.supabaseUrl,
      anonKey: config.anonKey,
      accessToken: "web-access",
      refreshToken: "web-refresh",
      expiresAt: 1_000,
      userId: "user-1",
    });

    await storage.removeItem(key);
    expect(window.localStorage.getItem(key)).toBeNull();
    expect(mocks.plugin.clear).toHaveBeenCalledOnce();
  });

  it("adopts tokens refreshed natively so the web client never reuses a rotated refresh token", async () => {
    mocks.plugin.get.mockResolvedValue({ session: {
      supabaseUrl: config.supabaseUrl, anonKey: config.anonKey, userId: "user-1",
      accessToken: "native-access", refreshToken: "native-refresh", expiresAt: 5_000,
    } });
    const storage = createNativeAwareAuthStorage(config);

    const adopted = JSON.parse((await storage.getItem(key)) as string);
    expect(adopted).toMatchObject({ access_token: "native-access", refresh_token: "native-refresh", expires_at: 5_000, user: { id: "user-1" } });
    expect(JSON.parse(window.localStorage.getItem(key) as string).refresh_token).toBe("native-refresh");
  });

  it("does not adopt a newer native session belonging to another user", async () => {
    mocks.plugin.get.mockResolvedValue({ session: {
      supabaseUrl: config.supabaseUrl, anonKey: config.anonKey, userId: "user-2",
      accessToken: "other-access", refreshToken: "other-refresh", expiresAt: 5_000,
    } });
    const storage = createNativeAwareAuthStorage(config);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(JSON.parse((await storage.getItem(key)) as string)).toEqual(webSession);
    expect(JSON.parse(window.localStorage.getItem(key) as string)).toEqual(webSession);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("keeps the newer web session and only consults the Keychain once per resume", async () => {
    mocks.plugin.get.mockResolvedValue({ session: {
      supabaseUrl: config.supabaseUrl, anonKey: config.anonKey, userId: "user-1",
      accessToken: "stale-native", refreshToken: "stale-refresh", expiresAt: 500,
    } });
    const storage = createNativeAwareAuthStorage(config);

    expect(JSON.parse((await storage.getItem(key)) as string).refresh_token).toBe("web-refresh");
    await storage.getItem(key);
    expect(mocks.plugin.get).toHaveBeenCalledOnce();

    markNativeSessionCheckPending();
    await storage.getItem(key);
    expect(mocks.plugin.get).toHaveBeenCalledTimes(2);
  });

  it("falls back to plain localStorage off iOS", async () => {
    mocks.native = false;
    const storage = createNativeAwareAuthStorage(config);
    expect(await storage.getItem(key)).toBe(JSON.stringify(webSession));
    await storage.setItem(key, "{}");
    expect(mocks.plugin.set).not.toHaveBeenCalled();
  });
});
