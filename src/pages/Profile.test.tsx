import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import Profile from "./Profile";

const mocks = vi.hoisted(() => ({
  update: vi.fn(), reset: vi.fn(), groups: vi.fn(), invoke: vi.fn(), refresh: vi.fn(),
  signOut: vi.fn(), appleCode: vi.fn(),
  user: { id: "user", username: "Charlie", email: "charlie@example.test", userCode: "ABC1234" },
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => mocks.user }));
vi.mock("@/lib/auth", () => ({ updateCurrentUsername: mocks.update, requestPasswordReset: mocks.reset, logoutUser: vi.fn() }));
vi.mock("@/lib/dailyReminder", () => ({
  REMINDER_INTERVAL_OPTIONS: [1, 2, 3, 4, 5, 6, 7],
  loadDailyReminderSettings: () => ({ enabled: false, time: "08:00", intervalDays: 1 }),
  requestDailyReminderPermission: vi.fn(), saveDailyReminderSettings: vi.fn(), scheduleDailyReminderNotification: vi.fn(),
  isServerReminderDeliveryActive: vi.fn(() => false), setServerReminderDeliveryActive: vi.fn(),
}));
vi.mock("@/lib/attentionBadge", () => ({ initializeAttentionBadge: vi.fn() }));
vi.mock("@/lib/sharedGroups", () => ({ listSharedGroups: mocks.groups }));
vi.mock("@/lib/appleSignIn", () => ({ requestAppleAuthorizationCode: mocks.appleCode }));
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/utils")>(),
  clearAppStorage: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { refreshSession: mocks.refresh, signOut: mocks.signOut }, functions: { invoke: mocks.invoke } },
}));

function mount() { render(<MemoryRouter><Profile /></MemoryRouter>); }

describe("profile username editing", () => {
  beforeEach(() => {
    mocks.update.mockReset();
    mocks.update.mockResolvedValue("Charlie Wilson");
    mocks.reset.mockReset();
    mocks.reset.mockResolvedValue(undefined);
    mocks.groups.mockReset();
    mocks.groups.mockResolvedValue([]);
    mocks.invoke.mockReset();
    mocks.refresh.mockReset().mockResolvedValue({ data: { session: { access_token: "access" } }, error: null });
    mocks.signOut.mockReset().mockResolvedValue({ error: null });
    mocks.appleCode.mockReset().mockResolvedValue("apple-code");
  });

  it("starts read-only and keeps the NUJ code unchanged after saving", async () => {
    mount();
    expect(screen.getByLabelText("Username")).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", { name: "Edit username" }));
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "Charlie Wilson" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Username saved");
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith("Charlie Wilson");
    expect(screen.getByLabelText("Username")).toHaveValue("Charlie Wilson");
    expect(screen.getByLabelText("Username")).toHaveAttribute("readonly");
    expect(screen.getByText("ABC1234")).toBeInTheDocument();
  });

  it("does not offer automatic check-in on app open", () => {
    mount();
    expect(screen.queryByRole("switch", { name: /count opening NUJ as a check-in/i })).not.toBeInTheDocument();
  });

  it("cancels without writing or changing the displayed username", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit username" }));
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "Different name" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.update).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Username")).toHaveValue("Charlie");
  });

  it("warns owners about group deletion and lets them cancel before deleting", async () => {
    mocks.groups.mockResolvedValueOnce([{ id: "group", isOwner: true }]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringContaining("cancel and transfer ownership")));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("for every member"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete account" })).toBeEnabled());
    confirm.mockRestore();
  });

  it("requests Apple reauthorization and retries account deletion when needed", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    mocks.invoke.mockResolvedValueOnce({
      error: { context: new Response(JSON.stringify({ code: "APPLE_REAUTH_REQUIRED" }), { status: 409 }) },
    }).mockResolvedValueOnce({ error: null });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" }));
    expect(mocks.appleCode).toHaveBeenCalledOnce();
    expect(mocks.invoke).toHaveBeenLastCalledWith("delete-account", expect.objectContaining({
      body: { deleteOwnedSharedGroups: false, appleAuthorizationCode: "apple-code" },
    }));
    confirm.mockRestore();
  });

  it("does not delete or sign out when Apple reauthorization fails", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.invoke.mockResolvedValueOnce({
      error: { context: new Response(JSON.stringify({ code: "APPLE_REAUTH_REQUIRED" }), { status: 409 }) },
    });
    mocks.appleCode.mockRejectedValueOnce(new Error("Apple confirmation cancelled. Your account hasn't been deleted."));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(alert).toHaveBeenCalledWith("Apple confirmation cancelled. Your account hasn't been deleted."));
    expect(mocks.invoke).toHaveBeenCalledOnce();
    expect(mocks.signOut).not.toHaveBeenCalled();
    confirm.mockRestore();
    alert.mockRestore();
    log.mockRestore();
  });

  it("allows retry after a password reset failure and only confirms successful sending", async () => {
    mocks.reset.mockRejectedValueOnce(new Error("Couldn't send a reset email. Please try again."));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "reset password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("try again");
    expect(screen.getByRole("button", { name: "reset password" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "reset password" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Reset link sent");
    expect(mocks.reset).toHaveBeenCalledTimes(2);
  });

  it("disables blank saves and retains errors without claiming success", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit username" }));
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    mocks.update.mockRejectedValueOnce(new Error("That username is already in use. Try another."));
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "Taken name" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already in use");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Username")).toHaveValue("Taken name");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText("Username")).toHaveValue("Charlie");
  });

  it("prevents duplicate saves while the request is running", async () => {
    let finish: (value: string) => void;
    mocks.update.mockImplementationOnce(() => new Promise<string>((resolve) => { finish = resolve; }));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit username" }));
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "Charlie Wilson" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    finish!("Charlie Wilson");
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit username" })).toBeInTheDocument());
    expect(mocks.update).toHaveBeenCalledOnce();
  });
});