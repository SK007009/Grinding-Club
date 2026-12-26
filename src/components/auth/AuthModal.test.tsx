import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { AuthModal } from "./AuthModal";
import { AUTH_RETURN_PATH_KEY } from "../../lib/supabase";

const auth = vi.hoisted(() => ({
  signInWithGoogle: vi.fn(),
  signInWithPassword: vi.fn(),
  signUpWithPassword: vi.fn(),
  requestPasswordReset: vi.fn(),
  resendSignupConfirmation: vi.fn(),
  updatePassword: vi.fn(),
}));

vi.mock("../../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/supabase")>();
  return {
    ...actual,
    isSupabaseConfigured: true,
    signInWithGoogle: auth.signInWithGoogle,
    signInWithPassword: auth.signInWithPassword,
    signUpWithPassword: auth.signUpWithPassword,
    requestPasswordReset: auth.requestPasswordReset,
    resendSignupConfirmation: auth.resendSignupConfirmation,
    updatePassword: auth.updatePassword,
  };
});

function renderModal(mode: "signin" | "signup" | "reset" | "update-password") {
  const onClose = vi.fn();
  render(<AuthModal open mode={mode} onClose={onClose} />);
  return { onClose };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  auth.requestPasswordReset.mockResolvedValue(undefined);
  auth.updatePassword.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

it("resends confirmation after sign-in with an unconfirmed address", async () => {
  auth.signInWithPassword.mockRejectedValueOnce({ code: "email_not_confirmed" });
  renderModal("signin");
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password" } });
  fireEvent.submit(screen.getByRole("form"));
  fireEvent.click(await screen.findByRole("button", { name: "Resend confirmation email" }));
  expect(auth.resendSignupConfirmation).toHaveBeenCalledWith("test@example.com");
  expect(await screen.findByText(/new confirmation link/i)).toBeTruthy();
});

describe("Task 7.9 — brand regression", () => {
  it("keeps keyboard focus in the dialog and returns it to the opener", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const { rerender } = render(<AuthModal open mode="signin" onClose={vi.fn()} />);
    const dialog = screen.getByRole("dialog");
    const close = screen.getByRole("button", { name: "Close sign-in dialog" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(close);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    rerender(<AuthModal open={false} mode="signin" onClose={vi.fn()} />);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("renders one text brand with no legacy scope or svg mark in either theme", () => {
    for (const theme of ["light", "dark"] as const) {
      document.documentElement.dataset.theme = theme;
      renderModal("signin");
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getAllByLabelText("Protests")).toHaveLength(1);
      expect(dialog.textContent).not.toMatch(/grinder/i);
      expect(dialog.querySelector("svg")).toBeNull();
      expect(dialog.innerHTML).not.toMatch(/nta-exam-scope|NTA/);
      cleanup();
    }
    delete document.documentElement.dataset.theme;
  });
});

describe("Task 7.5 — callback error banner", () => {
  it("renders a dismissible alert", () => {
    const onClear = vi.fn();
    render(
      <AuthModal
        open
        mode="signin"
        onClose={vi.fn()}
        callbackError="Google sign-in was cancelled or denied. Try again."
        onClearCallbackError={onClear}
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "cancelled or denied",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss auth error" }),
    );
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});

describe("Task 7.2 — reset mode", () => {
  it("sends a reset email and shows a confirmation", async () => {
    renderModal("signin");

    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(screen.getByText("Reset your password")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "aspirant@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() =>
      expect(auth.requestPasswordReset).toHaveBeenCalledWith(
        "aspirant@example.com",
      ),
    );
    expect(
      await screen.findByText(/Password reset email sent/),
    ).toBeTruthy();
  });

  it("guards a blank email, maps rate limits and re-enables submit", async () => {
    renderModal("reset");

    fireEvent.submit(screen.getByRole("form"));
    expect(screen.getByText(/Enter your email/)).toBeTruthy();
    expect(auth.requestPasswordReset).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "aspirant@example.com" },
    });
    auth.requestPasswordReset.mockRejectedValue({
      code: "over_email_send_rate_limit",
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(
      await screen.findByText(/Too many email attempts/),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Send reset link" }),
    ).not.toHaveProperty("disabled", true);
  });
});

describe("Task 7.5 — Google redirect, loading and mapped errors", () => {
  it("uses the stored return path for the Google redirect", async () => {
    sessionStorage.setItem(AUTH_RETURN_PATH_KEY, "/mistakes");
    renderModal("signin");

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );

    await waitFor(() =>
      expect(auth.signInWithGoogle).toHaveBeenCalledWith(
        "http://localhost:3000/mistakes",
      ),
    );
  });

  it("falls back to the sanitized current path when no key is stored", async () => {
    window.history.replaceState({}, "", "/upload-pdf?tab=draft");
    renderModal("signin");

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );

    await waitFor(() =>
      expect(auth.signInWithGoogle).toHaveBeenCalledWith(
        "http://localhost:3000/upload-pdf?tab=draft",
      ),
    );
    window.history.replaceState({}, "", "/");
  });

  it("disables Google while busy and re-enables after failure", async () => {
    let reject: (error: unknown) => void = () => {};
    auth.signInWithGoogle.mockReturnValue(
      new Promise((_resolve, rejectPromise) => {
        reject = rejectPromise;
      }),
    );
    renderModal("signin");

    const button = screen.getByRole("button", {
      name: "Continue with Google",
    });
    fireEvent.click(button);
    expect(button).toHaveProperty("disabled", true);

    reject(new TypeError("Failed to fetch"));
    expect(
      await screen.findByText(/Network error — check your connection/),
    ).toBeTruthy();
    await waitFor(() => expect(button).toHaveProperty("disabled", false));
  });

  it("maps duplicate, unconfirmed, weak, rate-limit and network sign-in errors", async () => {
    const cases: Array<{
      setup: (error: unknown) => void;
      expected: RegExp;
      mode?: "signin" | "signup";
    }> = [
      {
        setup: (error) => auth.signUpWithPassword.mockRejectedValue(error),
        expected: /already exists/,
        mode: "signup",
      },
      {
        setup: (error) => auth.signInWithPassword.mockRejectedValue(error),
        expected: /Confirm your email/,
      },
      {
        setup: (error) => auth.signUpWithPassword.mockRejectedValue(error),
        expected: /stronger password/,
        mode: "signup",
      },
      {
        setup: (error) => auth.signInWithPassword.mockRejectedValue(error),
        expected: /Too many email attempts/,
      },
      {
        setup: (error) => auth.signInWithPassword.mockRejectedValue(error),
        expected: /Network error — check your connection/,
      },
    ];

    const payloads = [
      { code: "email_exists" },
      { code: "email_not_confirmed" },
      { code: "weak_password" },
      { status: 429 },
      new TypeError("Failed to fetch"),
    ];

    for (let index = 0; index < cases.length; index += 1) {
      const entry = cases[index];
      entry.setup(payloads[index]);
      renderModal(entry.mode ?? "signin");

      if (entry.mode === "signup") {
        fireEvent.change(screen.getByLabelText("Full name"), {
          target: { value: "Aspirant One" },
        });
      }
      fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: "aspirant@example.com" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "secret123" },
      });
      fireEvent.submit(screen.getByRole("form"));

      expect(await screen.findByText(entry.expected)).toBeTruthy();
      expect(screen.queryByText(/AuthApiError|secret123/)).toBeNull();
      cleanup();
    }
  });

  it("preserves the local full-name validation and resets on reopen", async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <AuthModal open mode="signup" onClose={onClose} />,
    );

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "aspirant@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret123" },
    });
    fireEvent.submit(screen.getByRole("form"));
    expect(screen.getByText("Enter your full name.")).toBeTruthy();

    rerender(<AuthModal open={false} mode="signup" onClose={onClose} />);
    rerender(<AuthModal open mode="signup" onClose={onClose} />);

    expect(screen.queryByText("Enter your full name.")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Create Account" }),
    ).toHaveProperty("disabled", false);
  });
});

describe("Task 7.2 — update-password recovery mode", () => {
  it("calls updatePassword and closes on success", async () => {
    const { onClose } = renderModal("update-password");

    expect(screen.getByText("Choose a new password")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "secret123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() =>
      expect(auth.updatePassword).toHaveBeenCalledWith("secret123"),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("rejects blank, weak and mismatched passwords before the helper", async () => {
    renderModal("update-password");

    fireEvent.submit(screen.getByRole("form"));
    expect(screen.getByText(/at least 6 characters/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "123" },
    });
    fireEvent.submit(screen.getByRole("form"));
    expect(screen.getByText(/at least 6 characters/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "secret123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "secret456" },
    });
    fireEvent.submit(screen.getByRole("form"));
    expect(screen.getByText(/Passwords do not match/)).toBeTruthy();

    expect(auth.updatePassword).not.toHaveBeenCalled();
  });

  it("maps a failed update and keeps the form usable", async () => {
    auth.updatePassword.mockRejectedValue(new Error("Failed to fetch"));
    renderModal("update-password");

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "secret123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));

    expect(
      await screen.findByText(/Network error — check your connection/),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Update password" }),
    ).not.toHaveProperty("disabled", true);
  });
});
