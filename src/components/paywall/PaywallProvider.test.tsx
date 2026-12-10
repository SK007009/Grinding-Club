import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PaywallProvider, usePaywall } from "./PaywallProvider";

const authMocks = vi.hoisted(() => ({
  user: null as { id: string; email: string | null } | null,
  refreshProfile: vi.fn(async () => {}),
  openAuthModal: vi.fn(),
}));

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({
    user: authMocks.user,
    refreshProfile: authMocks.refreshProfile,
    openAuthModal: authMocks.openAuthModal,
  }),
}));

vi.mock("./QuotaPaywallModal", () => ({
  QuotaPaywallModal: (props: {
    open: boolean;
    reason: string;
    user?: { id: string } | null;
    onRequireAuth?: () => void;
    onClose: () => void;
  }) => {
    if (!props.open) return null;
    return (
      <div
        data-testid="paywall-modal"
        data-reason={props.reason}
        data-user={props.user?.id ?? "guest"}
      >
        <button
          type="button"
          onClick={() => {
            props.onRequireAuth?.();
            props.onClose();
          }}
        >
          guest-upgrade
        </button>
        <button type="button" onClick={props.onClose}>
          close-modal
        </button>
      </div>
    );
  },
}));

function Probe() {
  const { showPaywall, hidePaywall } = usePaywall();
  return (
    <>
      <button type="button" onClick={() => showPaywall("pdf_limit")}>
        show-pdf
      </button>
      <button type="button" onClick={() => showPaywall("pricing")}>
        show-pricing
      </button>
      <button type="button" onClick={hidePaywall}>
        hide-paywall
      </button>
    </>
  );
}

function renderProvider() {
  return render(
    <PaywallProvider>
      <Probe />
    </PaywallProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  authMocks.user = null;
  authMocks.refreshProfile.mockClear();
  authMocks.openAuthModal.mockClear();
  window.history.replaceState({}, "", "/dashboard?tab=pdf");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Task 8.4 — single modal and auth wiring", () => {
  it("mounts one modal, replaces its reason and removes it on hide", () => {
    renderProvider();
    expect(screen.queryByTestId("paywall-modal")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "show-pdf" }));
    expect(screen.getAllByTestId("paywall-modal")).toHaveLength(1);
    expect(screen.getByTestId("paywall-modal").dataset.reason).toBe("pdf_limit");

    fireEvent.click(screen.getByRole("button", { name: "show-pricing" }));
    expect(screen.getAllByTestId("paywall-modal")).toHaveLength(1);
    expect(screen.getByTestId("paywall-modal").dataset.reason).toBe("pricing");

    fireEvent.click(screen.getByRole("button", { name: "hide-paywall" }));
    expect(screen.queryByTestId("paywall-modal")).toBeNull();
  });

  it("passes the signed-in user to the modal", () => {
    authMocks.user = { id: "user-7", email: "aspirant@example.com" };
    renderProvider();

    fireEvent.click(screen.getByRole("button", { name: "show-pricing" }));
    expect(screen.getByTestId("paywall-modal").dataset.user).toBe("user-7");
  });

  it("sends a guest upgrade to signup and closes the paywall", () => {
    renderProvider();
    fireEvent.click(screen.getByRole("button", { name: "show-pricing" }));

    fireEvent.click(screen.getByRole("button", { name: "guest-upgrade" }));

    expect(authMocks.openAuthModal).toHaveBeenCalledWith("signup");
    expect(screen.queryByTestId("paywall-modal")).toBeNull();
  });
});

describe("Task 8.4 — checkout return refresh", () => {
  it("refreshes once and strips only checkout params when upgraded", async () => {
    window.history.replaceState({}, "", "/dashboard?upgraded=1&tab=pdf#section");
    renderProvider();

    await waitFor(() => expect(authMocks.refreshProfile).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(window.location.search).toBe("?tab=pdf"));
    expect(window.location.pathname).toBe("/dashboard");
    expect(window.location.hash).toBe("#section");
  });

  it("does nothing without the upgraded flag", () => {
    window.history.replaceState({}, "", "/dashboard?upgraded=0&tab=pdf");
    renderProvider();

    expect(authMocks.refreshProfile).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?upgraded=0&tab=pdf");
  });
});
