import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ enabled: vi.fn(), login: vi.fn() }));
vi.mock("@/lib/appleSignIn", () => ({ isAppleSignInEnabled: mocks.enabled, loginWithApple: mocks.login }));
vi.mock("@/components/WhatIsNujDialog", () => ({ WhatIsNujDialog: () => null }));
vi.mock("@/lib/auth", () => ({
  getRegistrationNameError: vi.fn(),
  registerUser: vi.fn(),
  loginUser: vi.fn(),
  requestPasswordReset: vi.fn(),
}));

import Auth from "./Auth";

describe("Apple sign-in on the auth page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enabled.mockReturnValue(true);
  });

  it("starts Apple sign-in and displays errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.login.mockRejectedValue(new Error("technical backend error"));
    render(<MemoryRouter><Auth /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Apple" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't sign in with Apple. Please try again.");
    expect(mocks.login).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("does not display an error when the user cancels", async () => {
    mocks.login.mockRejectedValue(Object.assign(new Error("Cancelled"), { code: "CANCELED" }));
    render(<MemoryRouter><Auth /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Apple" }));
    await waitFor(() => expect(mocks.login).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue with Apple" })).toBeEnabled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not show the button when the feature is disabled", () => {
    mocks.enabled.mockReturnValue(false);
    render(<MemoryRouter><Auth /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Continue with Apple" })).not.toBeInTheDocument();
  });
});
