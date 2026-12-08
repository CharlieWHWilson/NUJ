import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  clearPendingName: vi.fn(),
  signInWithIdToken: vi.fn(),
  updateUser: vi.fn(),
  update: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  native: vi.fn(),
  platform: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.native, getPlatform: mocks.platform },
  registerPlugin: () => ({ signIn: mocks.signIn, clearPendingName: mocks.clearPendingName }),
}));

vi.mock("./supabase", () => ({
  supabase: {
    auth: { signInWithIdToken: mocks.signInWithIdToken, updateUser: mocks.updateUser },
    from: () => ({ update: mocks.update, select: mocks.select }),
  },
}));

import { isAppleSignInEnabled, loginWithApple } from "./appleSignIn";

describe("native Apple sign-in", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signIn.mockResolvedValue({ token: "identity-token", nonce: "raw-nonce", user: "apple-user", name: "  Alex   Jones " });
    mocks.signInWithIdToken.mockResolvedValue({
      data: { user: { id: "nuj-user", email: "relay@example.test", user_metadata: {} }, session: {} },
      error: null,
    });
    mocks.updateUser.mockResolvedValue({ error: null });
    mocks.clearPendingName.mockResolvedValue(undefined);
    mocks.update.mockReturnValue({ eq: mocks.eq });
    mocks.select.mockReturnValue({ eq: mocks.eq });
    mocks.eq.mockReturnValue({ eq: mocks.eq, maybeSingle: mocks.maybeSingle, then: (resolve: (value: unknown) => void) => resolve({ error: null }) });
    mocks.maybeSingle.mockResolvedValue({ data: { username: "Alex Jones" }, error: null });
    mocks.native.mockReturnValue(true);
    mocks.platform.mockReturnValue("ios");
    vi.stubEnv("VITE_ENABLE_APPLE_SIGN_IN", "true");
  });

  it("only enables the button for an explicitly enabled iOS build", () => {
    expect(isAppleSignInEnabled()).toBe(true);
    mocks.platform.mockReturnValue("android");
    expect(isAppleSignInEnabled()).toBe(false);
    mocks.platform.mockReturnValue("ios");
    vi.stubEnv("VITE_ENABLE_APPLE_SIGN_IN", "false");
    expect(isAppleSignInEnabled()).toBe(false);
  });

  it("exchanges the Apple token and saves a name only over the generated email fallback", async () => {
    await expect(loginWithApple()).resolves.toEqual({});
    expect(mocks.signInWithIdToken).toHaveBeenCalledWith({ provider: "apple", token: "identity-token", nonce: "raw-nonce" });
    expect(mocks.updateUser).toHaveBeenCalledWith({ data: { full_name: "Alex Jones" } });
    expect(mocks.update).toHaveBeenCalledWith({ username: "Alex Jones", name: "Alex Jones" });
    expect(mocks.eq).toHaveBeenCalledWith("id", "nuj-user");
    expect(mocks.eq).toHaveBeenCalledWith("username", "relay@example.test");
    expect(mocks.clearPendingName).toHaveBeenCalledWith({ user: "apple-user" });
  });

  it("does not overwrite existing name metadata", async () => {
    mocks.signInWithIdToken.mockResolvedValue({
      data: { user: { id: "nuj-user", email: "relay@example.test", user_metadata: { name: "Existing name" } }, session: {} },
      error: null,
    });
    await loginWithApple();
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("keeps the first name for retry and informs the user when saving it fails", async () => {
    mocks.updateUser.mockResolvedValue({ error: new Error("offline") });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loginWithApple()).resolves.toEqual({ notice: "Your name couldn't be saved. You can update it in your profile." });
    expect(mocks.clearPendingName).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("suggests adding a name only when no name is available and the profile has a fallback", async () => {
    mocks.signIn.mockResolvedValue({ token: "identity-token", nonce: "raw-nonce", user: "apple-user", name: "" });
    await expect(loginWithApple()).resolves.toEqual({});
    mocks.maybeSingle.mockResolvedValue({ data: { username: "relay@example.test" }, error: null });
    await expect(loginWithApple()).resolves.toEqual({ notice: "You can add your name in your profile." });
  });

  it("does not discard the name when Supabase rejects the sign-in", async () => {
    mocks.signInWithIdToken.mockResolvedValue({ data: { user: null, session: null }, error: new Error("invalid token") });
    await expect(loginWithApple()).rejects.toThrow("invalid token");
    expect(mocks.clearPendingName).not.toHaveBeenCalled();
  });
});
