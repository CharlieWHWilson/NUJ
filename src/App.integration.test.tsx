import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Capacitor } from "@capacitor/core";

const isAuthenticatedMock = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
const getCurrentUserMock = vi.hoisted(() => vi.fn());
const supabaseGetUserMock = vi.hoisted(() => vi.fn());
const resetPasswordMock = vi.hoisted(() => vi.fn());
const appleMocks = vi.hoisted(() => ({
  enabled: false,
  inProgress: false,
  listeners: new Set<() => void>(),
  login: vi.fn(),
}));
const onAuthStateChangeMock = vi.hoisted(() =>
  vi.fn((_callback: (event: string, session: { user: { email_confirmed_at: string } } | null) => void) => ({
    data: {
      subscription: {
        unsubscribe: vi.fn(),
      },
    },
  }))
);

vi.mock("./lib/auth", () => ({
  isAuthenticated: isAuthenticatedMock,
  getCurrentUser: getCurrentUserMock,
  requestPasswordReset: resetPasswordMock,
  isVerifiedAuthUser: (user: { email_confirmed_at?: string } | null) => Boolean(user?.email_confirmed_at),
}));

vi.mock("./lib/appleSignIn", () => ({
  isAppleSignInEnabled: () => appleMocks.enabled,
  isAppleSignInInProgress: () => appleMocks.inProgress,
  onAppleSignInComplete: (listener: () => void) => {
    appleMocks.listeners.add(listener);
    return () => { appleMocks.listeners.delete(listener); };
  },
  loginWithApple: appleMocks.login,
}));

vi.mock("./lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: supabaseGetUserMock,
      onAuthStateChange: onAuthStateChangeMock,
    },
  },
}));

vi.mock("./lib/dailyReminder", () => ({
  scheduleDailyReminderNotification: vi.fn(),
  recordLastCheckin: vi.fn(),
  hasReminderIntervalElapsed: vi.fn(() => true),
  isCheckinReminderNotificationId: vi.fn(() => false),
  loadDailyReminderSettings: vi.fn(() => ({ enabled: false, time: "08:00", intervalDays: 1 })),
  isServerReminderDeliveryActive: vi.fn(() => false),
  setServerReminderDeliveryActive: vi.fn(),
}));

import App from "./App";

describe("App integration routing", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/");
    getCurrentUserMock.mockResolvedValue(null);
    supabaseGetUserMock.mockResolvedValue({ data: { user: null } });
    resetPasswordMock.mockReset();
    resetPasswordMock.mockResolvedValue(undefined);
    appleMocks.enabled = false;
    appleMocks.inProgress = false;
    appleMocks.listeners.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("opens the website explainer without waiting for authentication", async () => {
    window.history.pushState({}, "", "/explainer");
    isAuthenticatedMock.mockImplementation(() => new Promise<boolean>(() => {}));

    render(<App />);

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Stay connected");
    expect(window.location.pathname).toBe("/explainer");
    expect(screen.queryByText("Sign in or create an account")).not.toBeInTheDocument();
  });

  it("keeps the explainer out of the native app and hides its sign-in link", async () => {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");
    window.history.pushState({}, "", "/explainer");
    isAuthenticatedMock.mockResolvedValue(false);

    render(<App />);

    expect(await screen.findByText("Sign in or create an account")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/auth");
    expect(screen.queryByRole("link", { name: "About NUJ" })).not.toBeInTheDocument();
  });

  it("lands on auth from / when unauthenticated", async () => {
    isAuthenticatedMock.mockResolvedValue(false);

    render(<App />);

    expect(await screen.findByText("Sign in or create an account")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/auth");
    expect(screen.queryByRole("button", { name: "Get in touch" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "About NUJ" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What is NUJ?" })).toBeInTheDocument();
  });

  it("waits for Apple profile setup before redirecting an authenticated user", async () => {
    appleMocks.enabled = true;
    isAuthenticatedMock.mockResolvedValue(false);
    let finish: () => void = () => {};
    appleMocks.login.mockImplementation(() => {
      appleMocks.inProgress = true;
      return new Promise<{ notice?: string }>((resolve) => {
        finish = () => {
          appleMocks.inProgress = false;
          appleMocks.listeners.forEach((listener) => listener());
          resolve({});
        };
      });
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue with Apple" }));
    const callback = onAuthStateChangeMock.mock.calls.at(-1)?.[0];
    expect(callback).toBeDefined();
    act(() => callback?.("SIGNED_IN", { user: { email_confirmed_at: "2026-01-01" } }));
    expect(screen.getByText("Sign in or create an account")).toBeInTheDocument();

    isAuthenticatedMock.mockResolvedValue(true);
    await act(async () => { finish(); });
    expect(await screen.findByText("You good?")).toBeInTheDocument();
  });

  it("lands on check-in from / when authenticated", async () => {
    isAuthenticatedMock.mockResolvedValue(true);

    render(<App />);

    expect(await screen.findByText("You good?")).toBeInTheDocument();
    await waitFor(() => {
      expect(window.location.pathname).toBe("/check-in");
    });
  });

  it("opens registration directly from the explainer's online signup link", async () => {
    window.history.pushState({}, "", "/explainer");
    isAuthenticatedMock.mockResolvedValue(false);
    render(<App />);

    const links = await screen.findAllByRole("link", { name: /create an account online/i });
    fireEvent.click(links[0]);

    expect(await screen.findByPlaceholderText("Confirm password")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/auth");
    expect(window.location.search).toBe("?mode=register");
  });

  it("lets a logged-out user request password recovery and retry a failed request", async () => {
    isAuthenticatedMock.mockResolvedValue(false);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Forgot password?" }));
    fireEvent.change(screen.getByLabelText("Reset email"), { target: { value: "friend@example.test" } });
    resetPasswordMock.mockRejectedValueOnce(new Error("Couldn't send a reset email. Please try again."));
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("try again");
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("If an account exists");
    expect(resetPasswordMock).toHaveBeenCalledTimes(2);
  });

  it("redirects logged-out users from /dashboard to /auth", async () => {
    window.history.pushState({}, "", "/dashboard");
    isAuthenticatedMock.mockResolvedValue(false);

    render(<App />);

    expect(await screen.findByText("Sign in or create an account")).toBeInTheDocument();
    await waitFor(() => {
      expect(window.location.pathname).toBe("/auth");
    });
  });

  it("keeps logged-in users on /dashboard", async () => {
    window.history.pushState({}, "", "/dashboard");
    isAuthenticatedMock.mockResolvedValue(true);

    render(<App />);

    expect(await screen.findByText("Not checked in yet")).toBeInTheDocument();
    await waitFor(() => {
      expect(window.location.pathname).toBe("/dashboard");
    });
    const header = screen.getByRole("banner", { name: "App header" });
    const content = screen.getByRole("main", { name: "Dashboard content" });
    const footer = screen.getByRole("contentinfo", { name: "App footer" });
    expect(within(footer).getByText("Stay connected")).toHaveClass("text-black");
    expect(content).not.toContainElement(footer);
    expect(header).toContainElement(screen.getByText("Not checked in yet"));
    expect(within(header).getByRole("button", { name: "Profile" })).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "What is NUJ?" })).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "Get in touch" })).toBeInTheDocument();
    expect(content).not.toContainElement(header);
    const groups = within(content).getByRole("button", { name: /Groups/ });
    fireEvent.click(groups);
    expect(groups).toHaveAttribute("aria-expanded", "true");
    expect(within(content).getByRole("separator", { name: "Personal and shared groups" })).toBeInTheDocument();
    expect(screen.getByRole("banner", { name: "App header" })).toBe(header);
    expect(screen.getByRole("contentinfo", { name: "App footer" })).toBe(footer);
  });
});
