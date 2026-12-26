import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PaywallError, type NewTestAttempt } from "../../lib/supabase";
import { AccountQuotaCard } from "./AccountQuotaCard";

const DAY = 86_400_000;

const mocks = vi.hoisted(() => ({
  user: null as null | { email: string },
  profile: null as null | {
    full_name: string | null;
    plan_tier: "free" | "starter" | "pro" | "pro_plus" | "ultra";
    trial_ends_at?: string | null;
    plan_expires_at?: string | null;
  },
  loading: false,
  signOut: vi.fn(),
  openAuthModal: vi.fn(),
  showPaywall: vi.fn(),
  saveTestAttempt: vi.fn(),
  quota: {
    allowed: true,
    used: 1,
    limit: 3,
    tier: "starter" as "free" | "starter" | "pro" | "pro_plus" | "ultra",
    isGuest: false,
  },
}));

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({
    user: mocks.user,
    profile: mocks.profile,
    loading: mocks.loading,
    signOut: mocks.signOut,
    openAuthModal: mocks.openAuthModal,
  }),
}));

vi.mock("../paywall/PaywallProvider", () => ({
  usePaywall: () => ({ showPaywall: mocks.showPaywall }),
}));

vi.mock("../../lib/supabase", async () => {
  const actual = await vi.importActual<typeof import("../../lib/supabase")>(
    "../../lib/supabase",
  );
  return {
    ...actual,
    quotaFromProfile: () => mocks.quota,
    saveTestAttempt: mocks.saveTestAttempt,
  };
});

const attempt: NewTestAttempt = {
  id: "attempt-1",
  test_source: "custom_pdf",
  test_title: "Thermodynamics mini",
  score: 4,
  max_score: 8,
  accuracy: 0.5,
  responses_json: [],
};

function renderCard() {
  return render(
    <MemoryRouter>
      <AccountQuotaCard attempt={attempt} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2028-01-01T00:00:00Z"));
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  mocks.loading = false;
  mocks.user = { email: "aspirant@example.com" };
  mocks.profile = { full_name: null, plan_tier: "starter" };
  mocks.quota = {
    allowed: true,
    used: 1,
    limit: 3,
    tier: "starter",
    isGuest: false,
  };
  mocks.saveTestAttempt.mockReset();
  mocks.saveTestAttempt.mockResolvedValue(undefined);
  document.documentElement.dataset.theme = "dark";
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("Task 7.8 — themed account card and display name", () => {
  it("shows the free Pro deadline and cloud sync", () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2027-02-16T18:00:00Z"));
    renderCard();
    expect(screen.getByText(/Pro · free until 16 February 2027/)).toBeTruthy();
    expect(screen.getByText(/Cloud sync on · free until/)).toBeTruthy();
  });
  it("falls back to the email local-part instead of a generic label", () => {
    renderCard();
    expect(screen.getByText("aspirant")).toBeTruthy();
    expect(screen.queryByText("Student")).toBeNull();
  });

  it("uses Twilight tokens in light and dark without hard-coded slate hexes", () => {
    for (const theme of ["light", "dark"] as const) {
      document.documentElement.dataset.theme = theme;
      const { container, unmount } = renderCard();
      const section = container.querySelector("section");
      expect(section?.className).toContain("bg-twilight-surface");
      expect(container.innerHTML).not.toMatch(/#121C29|#F4F2EE|#D8B586|#7F8B9B/i);
      unmount();
    }
  });

  it("keeps the guest trigger and logout wired", () => {
    mocks.user = null;
    mocks.profile = null;
    renderCard();
    screen.getByRole("button", { name: "Sign In / Sign Up" }).click();
    expect(mocks.openAuthModal).toHaveBeenCalledWith("signin");
    cleanup();

    mocks.user = { email: "aspirant@example.com" };
    mocks.profile = { full_name: "Aspirant One", plan_tier: "starter" };
    renderCard();
    screen.getByRole("button", { name: "Logout" }).click();
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });
});

describe("Task 8.6 — shared entitlement helpers", () => {
  it("shows remaining imports and clamps over-limit values", () => {
    renderCard();
    expect(screen.getByText("2 of 3 left")).toBeTruthy();
    cleanup();

    mocks.quota = {
      allowed: false,
      used: 5,
      limit: 3,
      tier: "starter",
      isGuest: false,
    };
    renderCard();
    expect(screen.getByText("0 of 3 left")).toBeTruthy();
    expect(screen.queryByText(/-1|NaN/)).toBeNull();
  });

  it("opens the paywall for a Starter sync without showing raw error text", async () => {
    const quota = {
      allowed: true,
      used: 1,
      limit: 3,
      tier: "starter" as const,
      isGuest: false,
    };
    mocks.saveTestAttempt.mockRejectedValueOnce(
      new PaywallError(
        "cloud_sync",
        "Cross-device cloud sync is a Pro feature.",
        quota,
      ),
    );
    renderCard();

    screen.getByRole("button", { name: "Enable cloud sync" }).click();

    await waitFor(() =>
      expect(mocks.showPaywall).toHaveBeenCalledWith("cloud_sync", quota),
    );
    expect(
      screen.queryByText("Cross-device cloud sync is a Pro feature."),
    ).toBeNull();
  });

  it("treats a downgraded Starter profile as not synced", async () => {
    mocks.profile = { full_name: null, plan_tier: "starter" };
    mocks.quota = {
      allowed: false,
      used: 3,
      limit: 3,
      tier: "starter",
      isGuest: false,
    };
    mocks.saveTestAttempt.mockRejectedValueOnce(
      new PaywallError("cloud_sync", "Cross-device cloud sync is a Pro feature.", {
        allowed: false,
        used: 3,
        limit: 3,
        tier: "starter",
        isGuest: false,
      }),
    );
    renderCard();

    screen.getByRole("button", { name: "Enable cloud sync" }).click();

    await waitFor(() => expect(mocks.showPaywall).toHaveBeenCalledTimes(1));
    expect(mocks.showPaywall.mock.calls[0][0]).toBe("cloud_sync");
    expect(mocks.saveTestAttempt).toHaveBeenCalledWith(attempt, mocks.profile);
  });
});

describe("Task 8.11 — four-tier labels and state", () => {
  it("labels a Starter account and offers the upgrade CTA", () => {
    renderCard();

    expect(screen.getByText("Starter")).toBeTruthy();
    expect(
      screen.getByText("Starter · attempts stay in this browser"),
    ).toBeTruthy();
    expect(screen.getByText("2 of 3 left")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enable cloud sync" })).toBeTruthy();

    screen.getByRole("button", { name: "Upgrade plan" }).click();
    expect(mocks.showPaywall).toHaveBeenCalledWith("pricing");
  });

  it("shows Pro Trial with the countdown and 10 imports", () => {
    mocks.profile = {
      full_name: null,
      plan_tier: "pro",
      trial_ends_at: new Date(Date.now() + 4 * DAY + 3_600_000).toISOString(),
    };
    mocks.quota = {
      allowed: true,
      used: 9,
      limit: 10,
      tier: "pro",
      isGuest: false,
    };
    renderCard();

    expect(screen.getByText("Pro Trial")).toBeTruthy();
    expect(screen.getByText("Pro Trial · 5 days left")).toBeTruthy();
    expect(screen.getByText("1 of 10 left")).toBeTruthy();
    expect(
      screen.getByText("Saved in the cloud · reverts to Starter after the trial"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sync this attempt" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Enable cloud sync" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Upgrade plan" })).toBeNull();
  });

  it("shows Pro Plus with its 30 import allowance", () => {
    mocks.profile = { full_name: null, plan_tier: "pro_plus" };
    mocks.quota = {
      allowed: true,
      used: 4,
      limit: 30,
      tier: "pro_plus",
      isGuest: false,
    };
    renderCard();

    expect(screen.getByText("Pro Plus")).toBeTruthy();
    expect(screen.getByText("Pro Plus · 30 PDF imports")).toBeTruthy();
    expect(screen.getByText("26 of 30 left")).toBeTruthy();
    expect(screen.getByText("Saved in the cloud · 30 imports a cycle")).toBeTruthy();
    expect(screen.queryByText(/requires Ultra|needs Ultra/)).toBeNull();
    expect(screen.getByRole("button", { name: "Sync this attempt" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Upgrade plan" })).toBeNull();
  });

  it("shows Ultra as unlimited with no upsell", () => {
    mocks.profile = { full_name: null, plan_tier: "ultra" };
    mocks.quota = {
      allowed: true,
      used: 12,
      limit: 3,
      tier: "ultra",
      isGuest: false,
    };
    renderCard();

    expect(screen.getByText("Ultra")).toBeTruthy();
    expect(screen.getByText("12 used · unlimited")).toBeTruthy();
    expect(
      screen.getByText("Unlimited imports · saved in the cloud"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sync this attempt" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Upgrade plan" })).toBeNull();
  });

  it("renders an expired Pro trial as Starter with the upgrade CTA", () => {
    mocks.profile = {
      full_name: null,
      plan_tier: "pro",
      trial_ends_at: new Date(Date.now() - DAY).toISOString(),
    };
    mocks.quota = {
      allowed: true,
      used: 1,
      limit: 3,
      tier: "starter",
      isGuest: false,
    };
    renderCard();

    expect(screen.getByText("Starter")).toBeTruthy();
    expect(screen.queryByText(/Pro Trial/)).toBeNull();
    expect(screen.getByRole("button", { name: "Upgrade plan" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enable cloud sync" })).toBeTruthy();
  });
});
