import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { AUTH_RETURN_PATH_KEY } from "../lib/supabase";
import type { Session } from "@supabase/supabase-js";
import { AuthProvider, useAuth } from "./AuthContext";

const mocks = vi.hoisted(() => ({
  configured: true,
  getSession: vi.fn(),
  getProfile: vi.fn(),
  insertMinimalProfile: vi.fn(),
  onAuthStateChange: vi.fn(),
  signOut: vi.fn(),
  listener: null as null | ((event: string, session: unknown) => void),
  unsubscribe: vi.fn(),
  listLocal: vi.fn(),
  listCloud: vi.fn(),
  saveAttempt: vi.fn(),
  convertAttempt: vi.fn(),
}));

vi.mock("../lib/attempts", () => ({ listAttemptRecords: mocks.listLocal, toNewTestAttempt: mocks.convertAttempt }));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return {
    ...actual,
    get isSupabaseConfigured() {
      return mocks.configured;
    },
    getProfile: mocks.getProfile,
    insertMinimalProfile: mocks.insertMinimalProfile,
    listTestAttempts: mocks.listCloud,
    saveTestAttempt: mocks.saveAttempt,
    supabase: {
      auth: {
        getSession: mocks.getSession,
        onAuthStateChange: mocks.onAuthStateChange,
        signOut: mocks.signOut,
      },
    },
  };
});

function session(email = "aspirant@example.com"): Session {
  return {
    access_token: `token-${email}`,
    refresh_token: "refresh",
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id: "user-1",
      email,
      app_metadata: {},
      user_metadata: {},
      aud: "authenticated",
      created_at: "2026-01-01T00:00:00Z",
    },
  } as Session;
}

const profile = {
  id: "user-1",
  email: "aspirant@example.com",
  full_name: "Aspirant One",
  plan_tier: "free" as const,
  pdf_parses_used: 1,
  pdf_parse_limit: 3,
  created_at: "2026-01-01T00:00:00Z",
};

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <p data-testid="loading">{String(auth.loading)}</p>
      <p data-testid="email">{auth.user?.email ?? "guest"}</p>
      <p data-testid="profile">{auth.profile?.full_name ?? "none"}</p>
      <p data-testid="callback">{auth.callbackError ?? "none"}</p>
      <button type="button" onClick={() => void auth.signOut().catch(() => {})}>
        signout
      </button>
      <button type="button" onClick={() => auth.openAuthModal("signin")}>
        open-auth
      </button>
      <button type="button" onClick={() => void auth.refreshProfile()}>refresh</button>
    </div>
  );
}

function renderProvider() {
  return render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.clearAllMocks();
  mocks.configured = true;
  mocks.listener = null;
  mocks.onAuthStateChange.mockImplementation(
    (callback: (event: string, next: unknown) => void) => {
      mocks.listener = callback;
      return { data: { subscription: { unsubscribe: mocks.unsubscribe } } };
    },
  );
  mocks.getSession.mockResolvedValue({ data: { session: session() } });
  mocks.getProfile.mockResolvedValue(profile);
  mocks.insertMinimalProfile.mockResolvedValue(undefined);
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.listLocal.mockReturnValue([]);
  mocks.listCloud.mockResolvedValue([]);
  mocks.saveAttempt.mockResolvedValue({});
  mocks.convertAttempt.mockReturnValue({ id: "attempt-1" });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllEnvs();
});

describe("Task 7.3 — hydration and subscription", () => {
  it("does not upload a previous account's pending attempts after switching", async () => {
    let finishCloud!: (rows: unknown[]) => void;
    mocks.getProfile.mockResolvedValue({ ...profile, plan_tier: "ultra" });
    mocks.listLocal.mockReturnValue([{ attemptId: "attempt-1" }]);
    mocks.listCloud.mockImplementationOnce(() => new Promise((resolve) => { finishCloud = resolve; }));
    renderProvider();
    await waitFor(() => expect(mocks.listCloud).toHaveBeenCalledWith("user-1"));
    mocks.listLocal.mockReturnValue([]);
    const next = session("second@example.com");
    next.user.id = "user-2";
    mocks.getProfile.mockResolvedValue({ ...profile, id: "user-2", full_name: "Second User" });
    await act(async () => { mocks.listener?.("SIGNED_IN", next); });
    await screen.findByText("Second User");
    await act(async () => { finishCloud([]); });
    expect(mocks.saveAttempt).not.toHaveBeenCalled();
  });
  it("does not apply an old account's profile after switching accounts", async () => {
    renderProvider();
    await screen.findByText("Aspirant One");
    let finishOld!: (value: typeof profile) => void;
    mocks.getProfile.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
    fireEvent.click(screen.getByText("refresh"));
    const next = session("second@example.com");
    next.user.id = "user-2";
    mocks.getProfile.mockResolvedValue({ ...profile, id: "user-2", full_name: "Second User" });
    await act(async () => { mocks.listener?.("SIGNED_IN", next); });
    await screen.findByText("Second User");
    await act(async () => { finishOld(profile); });
    expect(screen.getByTestId("profile").textContent).toBe("Second User");
  });
  it("starts profile reads after the sign-in callback returns", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId("loading").textContent).toBe("false"));
    act(() => {
      mocks.listener?.("SIGNED_IN", session());
      expect(mocks.getProfile).not.toHaveBeenCalled();
    });
    await waitFor(() => expect(mocks.getProfile).toHaveBeenCalledTimes(1));
  });

  it("hydrates session + profile once and dedupes INITIAL_SESSION", async () => {
    renderProvider();

    await waitFor(() =>
      expect(screen.getByTestId("loading").textContent).toBe("false"),
    );
    expect(screen.getByTestId("email").textContent).toBe(
      "aspirant@example.com",
    );
    expect(screen.getByTestId("profile").textContent).toBe("Aspirant One");
    expect(mocks.getProfile).toHaveBeenCalledTimes(1);

    await act(async () => {
      mocks.listener?.("INITIAL_SESSION", session());
    });

    expect(mocks.getProfile).toHaveBeenCalledTimes(1);
  });

  it("updates the session on TOKEN_REFRESHED without refetching the profile", async () => {
    renderProvider();
    await waitFor(() =>
      expect(screen.getByTestId("loading").textContent).toBe("false"),
    );

    await act(async () => {
      mocks.listener?.("TOKEN_REFRESHED", session("newer@example.com"));
    });

    expect(screen.getByTestId("email").textContent).toBe("newer@example.com");
    expect(mocks.getProfile).toHaveBeenCalledTimes(1);
  });

  it("unsubscribes on unmount", async () => {
    const view = renderProvider();
    await waitFor(() =>
      expect(screen.getByTestId("loading").textContent).toBe("false"),
    );

    view.unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("never touches supabase.auth when unconfigured", async () => {
    mocks.configured = false;
    renderProvider();

    await waitFor(() =>
      expect(screen.getByTestId("loading").textContent).toBe("false"),
    );
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.onAuthStateChange).not.toHaveBeenCalled();
    expect(screen.getByTestId("email").textContent).toBe("guest");
  });
});

describe("Task 7.3 — sign-out and profile failures", () => {
  it("clears session/profile in finally even when auth.signOut rejects", async () => {
    mocks.signOut.mockRejectedValue(new Error("network down"));
    renderProvider();
    await waitFor(() =>
      expect(screen.getByTestId("profile").textContent).toBe("Aspirant One"),
    );

    await act(async () => {
      screen.getByRole("button", { name: "signout" }).click();
    });

    await waitFor(() =>
      expect(screen.getByTestId("email").textContent).toBe("guest"),
    );
    expect(screen.getByTestId("profile").textContent).toBe("none");
  });

  it("keeps the valid session when profile reads fail", async () => {
    mocks.getProfile.mockRejectedValue(new Error("profiles offline"));
    renderProvider();

    await waitFor(
      () => expect(screen.getByTestId("loading").textContent).toBe("false"),
      { timeout: 4000 },
    );
    expect(screen.getByTestId("email").textContent).toBe(
      "aspirant@example.com",
    );
    expect(screen.getByTestId("profile").textContent).toBe("none");
  });
});

describe("Task 7.3 — OAuth callback cleanup and recovery event", () => {
  it("strips auth callback query/hash after hydration", async () => {
    window.history.replaceState({}, "", "/upload-pdf?code=abc#access_token=x");
    mocks.getSession.mockResolvedValue({ data: { session: null } });

    renderProvider();
    await waitFor(() =>
      expect(screen.getByTestId("loading").textContent).toBe("false"),
    );

    await waitFor(() => {
      expect(window.location.pathname).toBe("/upload-pdf");
      expect(window.location.search).toBe("");
      expect(window.location.hash).toBe("");
    });
  });

  it("captures an OAuth error, cleans the URL and auto-opens the modal", async () => {
    window.history.replaceState(
      {},
      "",
      "/?error=access_denied&error_description=Denied",
    );
    mocks.getSession.mockResolvedValue({ data: { session: null } });

    renderProvider();

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/Google sign-in was cancelled or denied/),
    ).toBeTruthy();
    expect(screen.getByTestId("callback").textContent).toContain(
      "cancelled or denied",
    );
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("opens update-password mode on PASSWORD_RECOVERY", async () => {
    renderProvider();
    await waitFor(() =>
      expect(screen.getByTestId("loading").textContent).toBe("false"),
    );

    await act(async () => {
      mocks.listener?.("PASSWORD_RECOVERY", session());
    });

    expect(
      await screen.findByRole("heading", { name: "Choose a new password" }),
    ).toBeTruthy();
  });
});

describe("Task 7.9 — guest browser data", () => {
  it("leaves guest attempts and preferences untouched across sign-in and sign-out", async () => {
    localStorage.setItem("cbt_attempts_history_v1", "guest-attempts");
    localStorage.setItem("gc_theme", "dark");
    renderProvider();
    await waitFor(() =>
      expect(screen.getByTestId("loading").textContent).toBe("false"),
    );

    act(() => mocks.listener?.("SIGNED_IN", session()));
    await waitFor(() =>
      expect(screen.getByTestId("email").textContent).toBe(
        "aspirant@example.com",
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "signout" }));
    await waitFor(() =>
      expect(screen.getByTestId("email").textContent).toBe("guest"),
    );

    expect(localStorage.getItem("cbt_attempts_history_v1")).toBe(
      "guest-attempts",
    );
    expect(localStorage.getItem("gc_theme")).toBe("dark");
  });
});

describe("Task 7.6 — return-path capture", () => {
  it("stores the sanitized current path whenever the modal opens", async () => {
    renderProvider();
    await waitFor(() =>
      expect(screen.getByTestId("loading").textContent).toBe("false"),
    );

    for (const path of [
      "/upload-pdf?tab=draft",
      "/mistakes",
      "/analysis/shift-1",
    ]) {
      window.history.replaceState({}, "", path);
      fireEvent.click(screen.getByRole("button", { name: "open-auth" }));
      expect(sessionStorage.getItem(AUTH_RETURN_PATH_KEY)).toBe(path);
    }
  });
});

describe("Task 7.4 — missing profile bootstrap", () => {
  it("inserts the minimal profile once and exposes the re-read row", async () => {
    mocks.getProfile
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(profile);

    renderProvider();

    await waitFor(() =>
      expect(screen.getByTestId("profile").textContent).toBe("Aspirant One"),
    );
    expect(mocks.insertMinimalProfile).toHaveBeenCalledTimes(1);
    expect(mocks.insertMinimalProfile).toHaveBeenCalledWith(
      "user-1",
      "aspirant@example.com",
    );
  });
});
