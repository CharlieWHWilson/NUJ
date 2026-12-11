import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  clearPendingName: vi.fn(),
  signInWithIdToken: vi.fn(),
  updateUser: vi.fn(),
  invoke: vi.fn(),
  update: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  is: vi.fn(),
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
    functions: { invoke: mocks.invoke },
    from: () => ({ update: mocks.update, select: mocks.select }),
  },
}));

import { isAppleSignInEnabled, isAppleSignInInProgress, loginWithApple, onAppleSignInComplete, requestAppleAuthorizationCode } from "./appleSignIn";

describe("native Apple sign-in", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.signIn.mockResolvedValue({ token: "identity-token", nonce: "raw-nonce", user: "apple-user", authorizationCode: "code-1", name: "  Alex   Jones " });
    mocks.signInWithIdToken.mockResolvedValue({
      data: { user: { id: "nuj-user", email: "relay@example.test", user_metadata: {} }, session: { access_token: "access-token" } },
      error: null,
    });
    mocks.invoke.mockResolvedValue({ error: null });
    mocks.updateUser.mockResolvedValue({ error: null });
    mocks.clearPendingName.mockResolvedValue(undefined);
    const query = { eq: mocks.eq, is: mocks.is, select: mocks.select, maybeSingle: mocks.maybeSingle };
    mocks.update.mockReturnValue(query);
    mocks.select.mockReturnValue(query);
    mocks.eq.mockReturnValue(query);
    mocks.is.mockReturnValue(query);
    mocks.maybeSingle.mockResolvedValue({ data: { username: "NUJ user" }, error: null });
    mocks.native.mockReturnValue(true);
    mocks.platform.mockReturnValue("ios");
    vi.stubEnv("VITE_ENABLE_APPLE_SIGN_IN", "true");
  });

  it("reports credential storage errors without blocking sign-in", async () => {
    mocks.signIn.mockResolvedValue({ token: "t", nonce: "n", user: "u", name: "", authorizationCode: "code-1" });
    mocks.invoke.mockResolvedValue({ error: new Error("offline") });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(loginWithApple()).resolves.toEqual({ notice: expect.stringContaining("You may need to confirm your Apple account") });
    expect(mocks.invoke).toHaveBeenCalledWith("apple-link", expect.objectContaining({ body: { authorizationCode: "code-1" } }));
    warning.mockRestore();
  });

  it("reports a missing authorization code", async () => {
    mocks.signIn.mockResolvedValue({ token: "t", nonce: "n", user: "u", name: "" });
    await expect(loginWithApple()).resolves.toEqual({ notice: expect.stringContaining("You may need to confirm your Apple account") });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("requests a fresh Apple code for deletion only on native iOS", async () => {
    await expect(requestAppleAuthorizationCode()).resolves.toBe("code-1");
    mocks.platform.mockReturnValue("web");
    await expect(requestAppleAuthorizationCode()).rejects.toThrow("iPhone app");
    expect(mocks.signIn).toHaveBeenCalledOnce();
  });

  it("explains that cancellation leaves the account intact", async () => {
    mocks.signIn.mockRejectedValueOnce(Object.assign(new Error("Cancelled"), { code: "CANCELED" }));
    await expect(requestAppleAuthorizationCode()).rejects.toThrow("Apple confirmation cancelled. Your account hasn't been deleted.");
  });

  it("shows a clear message when Apple account confirmation fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.signIn.mockRejectedValueOnce(new Error("technical error"));
    await expect(requestAppleAuthorizationCode()).rejects.toThrow("Couldn't confirm your Apple account. Please try again.");
    log.mockRestore();
  });

  it("only enables the button for an explicitly enabled iOS build", () => {
    expect(isAppleSignInEnabled()).toBe(true);
    mocks.platform.mockReturnValue("android");
    expect(isAppleSignInEnabled()).toBe(false);
    mocks.platform.mockReturnValue("ios");
    vi.stubEnv("VITE_ENABLE_APPLE_SIGN_IN", "false");
    expect(isAppleSignInEnabled()).toBe(false);
  });

  it("exchanges the Apple token and replaces the generated name", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: { username: "NUJ user" }, error: null })
      .mockResolvedValueOnce({ data: { username: "Alex Jones" }, error: null });
    await expect(loginWithApple()).resolves.toEqual({});
    expect(mocks.signInWithIdToken).toHaveBeenCalledWith({ provider: "apple", token: "identity-token", nonce: "raw-nonce" });
    expect(mocks.updateUser).toHaveBeenCalledWith({ data: { full_name: "Alex Jones" } });
    expect(mocks.update).toHaveBeenCalledWith({ username: "Alex Jones", name: "Alex Jones" });
    expect(mocks.eq).toHaveBeenCalledWith("id", "nuj-user");
    expect(mocks.eq).toHaveBeenCalledWith("username", "NUJ user");
    expect(mocks.clearPendingName).toHaveBeenCalledWith({ user: "apple-user" });
  });

  it("does not overwrite existing name metadata", async () => {
    mocks.signInWithIdToken.mockResolvedValue({
      data: { user: { id: "nuj-user", email: "relay@example.test", user_metadata: { name: "Existing name" } }, session: {} },
      error: null,
    });
    mocks.maybeSingle.mockResolvedValue({ data: { username: "Existing name" }, error: null });
    await loginWithApple();
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("keeps the first name for retry and informs the user when saving it fails", async () => {
    mocks.updateUser.mockResolvedValue({ error: new Error("offline") });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loginWithApple()).resolves.toEqual({ notice: "Couldn't save your name. You can update your username in your profile." });
    expect(mocks.clearPendingName).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("suggests adding a name only when no name is available and the profile has a fallback", async () => {
    mocks.signIn.mockResolvedValue({ token: "identity-token", nonce: "raw-nonce", user: "apple-user", authorizationCode: "code-1", name: "" });
    mocks.maybeSingle.mockResolvedValue({ data: { username: "Alex Jones" }, error: null });
    await expect(loginWithApple()).resolves.toEqual({});
    mocks.maybeSingle.mockResolvedValue({ data: { username: "relay@example.test" }, error: null });
    await expect(loginWithApple()).resolves.toEqual({ notice: "You can add a username in your profile." });
  });

  it("does not discard the name when Supabase rejects the sign-in", async () => {
    mocks.signInWithIdToken.mockResolvedValue({ data: { user: null, session: null }, error: new Error("invalid token") });
    await expect(loginWithApple()).rejects.toThrow("invalid token");
    expect(mocks.clearPendingName).not.toHaveBeenCalled();
  });

  it("repairs a legacy blank profile name without requiring an email", async () => {
    mocks.signInWithIdToken.mockResolvedValue({
      data: { user: { id: "nuj-user", email: null, user_metadata: {} }, session: {} },
      error: null,
    });

    mocks.maybeSingle.mockResolvedValueOnce({ data: { username: null }, error: null })
      .mockResolvedValueOnce({ data: { username: "Alex Jones" }, error: null });
    await expect(loginWithApple()).resolves.toEqual({});
    expect(mocks.is).toHaveBeenCalledWith("username", null);
    expect(mocks.clearPendingName).toHaveBeenCalledOnce();
  });

  it("replaces a unique-index fallback without exposing the email as a name", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: { username: "NUJ user nuj-user" }, error: null })
      .mockResolvedValueOnce({ data: { username: "Alex Jones" }, error: null });
    await expect(loginWithApple()).resolves.toEqual({});
    expect(mocks.eq).toHaveBeenCalledWith("username", "NUJ user nuj-user");
  });

  it("preserves the Apple name if the profile is missing or cannot be updated", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(loginWithApple()).resolves.toHaveProperty("notice");
    expect(mocks.clearPendingName).not.toHaveBeenCalled();

    mocks.maybeSingle.mockResolvedValueOnce({ data: { username: "NUJ user" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { username: "NUJ user" }, error: null });
    await expect(loginWithApple()).resolves.toHaveProperty("notice");
    expect(mocks.clearPendingName).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("keeps a concurrently changed username instead of overwriting it", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: { username: "NUJ user" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { username: "Chosen name" }, error: null });
    await expect(loginWithApple()).resolves.toEqual({});
    expect(mocks.clearPendingName).toHaveBeenCalledOnce();
  });

  it("notifies listeners only after the sign-in and profile update finish", async () => {
    let finishSignIn: (value: { token: string; nonce: string; user: string; authorizationCode: string; name: string }) => void = () => {};
    mocks.signIn.mockImplementationOnce(() => new Promise((resolve) => { finishSignIn = resolve; }));
    const listener = vi.fn();
    const unsubscribe = onAppleSignInComplete(listener);
    const result = loginWithApple();
    expect(isAppleSignInInProgress()).toBe(true);
    await expect(loginWithApple()).rejects.toThrow("already in progress");
    expect(listener).not.toHaveBeenCalled();
    finishSignIn({ token: "identity-token", nonce: "raw-nonce", user: "apple-user", authorizationCode: "code-1", name: "Alex Jones" });
    await result;
    expect(isAppleSignInInProgress()).toBe(false);
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it("clears the in-progress state when Apple sign-in is cancelled", async () => {
    const listener = vi.fn();
    const unsubscribe = onAppleSignInComplete(listener);
    mocks.signIn.mockRejectedValueOnce(Object.assign(new Error("Cancelled"), { code: "CANCELED" }));
    await expect(loginWithApple()).rejects.toThrow("Cancelled");
    expect(isAppleSignInInProgress()).toBe(false);
    expect(listener).toHaveBeenCalledOnce();
    await expect(loginWithApple()).resolves.toEqual({});
    unsubscribe();
  });
});
