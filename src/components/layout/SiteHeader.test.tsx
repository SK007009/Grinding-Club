import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AUTH_RETURN_PATH_KEY } from "../../lib/supabase";
import { SiteHeader } from "./SiteHeader";

const DAY = 86_400_000;

const mocks = vi.hoisted(() => ({
  user: null as null | { email: string },
  profile: null as null | {
    full_name: string | null;
    plan_tier: "free" | "starter" | "pro" | "pro_plus" | "ultra";
    trial_ends_at?: string | null;
    plan_expires_at?: string | null;
  },
  openAuthModal: vi.fn(),
  showPaywall: vi.fn(),
}));

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({
    user: mocks.user,
    profile: mocks.profile,
    openAuthModal: mocks.openAuthModal,
  }),
}));

vi.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: "dark",
    setTheme: vi.fn(),
    toggleTheme: vi.fn(),
  }),
}));

vi.mock("../paywall/PaywallProvider", () => ({
  usePaywall: () => ({ showPaywall: mocks.showPaywall, hidePaywall: vi.fn() }),
}));

function LocationProbe() {
  const location = useLocation();
  return (
    <p data-testid="location">
      {location.pathname}
      {location.search}
      {location.hash}
    </p>
  );
}

function renderHeader(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <SiteHeader />
      <Routes>
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  mocks.user = { email: "aspirant@example.com" };
  mocks.profile = { full_name: "Aspirant One", plan_tier: "starter" };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Task 7.6 — one-time return-path restore", () => {
  it("opens the mobile navigation and closes it after selecting a destination", () => {
    renderHeader("/dashboard");
    const menu = screen.getByRole("button", { name: "Menu" });
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(menu);
    const navigation = screen.getByRole("navigation", { name: "Mobile navigation" });
    fireEvent.click(within(navigation).getByRole("link", { name: "PYQ bank" }));
    expect(screen.getByTestId("location").textContent).toBe("/pyqs");
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).toBeNull();
  });
  it("navigates once to a stored path and clears the key", async () => {
    sessionStorage.setItem(AUTH_RETURN_PATH_KEY, "/upload-pdf?tab=draft");

    renderHeader("/mistakes");

    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toBe(
        "/upload-pdf?tab=draft",
      ),
    );
    expect(sessionStorage.getItem(AUTH_RETURN_PATH_KEY)).toBeNull();
  });

  it("skips navigation when OAuth already landed on the stored path", async () => {
    sessionStorage.setItem(AUTH_RETURN_PATH_KEY, "/mistakes?filter=all");

    renderHeader("/mistakes?filter=all");

    await waitFor(() =>
      expect(sessionStorage.getItem(AUTH_RETURN_PATH_KEY)).toBeNull(),
    );
    expect(screen.getByTestId("location").textContent).toBe(
      "/mistakes?filter=all",
    );
  });

  it("ignores unsafe stored values and keeps guests on the current route", async () => {
    sessionStorage.setItem(AUTH_RETURN_PATH_KEY, "https://evil.test/x");
    renderHeader("/mistakes");
    await waitFor(() =>
      expect(sessionStorage.getItem(AUTH_RETURN_PATH_KEY)).toBeNull(),
    );
    expect(screen.getByTestId("location").textContent).toBe("/mistakes");

    cleanup();
    sessionStorage.setItem(AUTH_RETURN_PATH_KEY, "/upload-pdf");
    mocks.user = null;
    renderHeader("/mistakes");
    expect(screen.getByTestId("location").textContent).toBe("/mistakes");
    expect(sessionStorage.getItem(AUTH_RETURN_PATH_KEY)).toBe("/upload-pdf");
  });
});

describe("Task 8.11 — four-tier chip and pricing trigger", () => {
  it("renders PRO TRIAL for an active Pro trial", () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2028-01-01T00:00:00Z"));
    mocks.profile = {
      full_name: "Aspirant One",
      plan_tier: "pro",
      trial_ends_at: new Date(Date.now() + DAY).toISOString(),
    };
    renderHeader("/dashboard");
    expect(screen.getByText("PRO TRIAL")).toBeTruthy();
  });

  it("renders PRO+ for Pro Plus and ULTRA for Ultra", () => {
    mocks.profile = { full_name: "Aspirant One", plan_tier: "pro_plus" };
    const first = renderHeader("/dashboard");
    expect(screen.getByText("PRO+")).toBeTruthy();
    first.unmount();

    mocks.profile = { full_name: "Aspirant One", plan_tier: "ultra" };
    renderHeader("/dashboard");
    expect(screen.getByText("ULTRA")).toBeTruthy();
  });

  it("shows no paid chip for Starter or an expired Pro trial", () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2028-01-01T00:00:00Z"));
    const first = renderHeader("/dashboard");
    expect(screen.queryByText("PRO TRIAL")).toBeNull();
    expect(screen.queryByText("PRO+")).toBeNull();
    expect(screen.queryByText("ULTRA")).toBeNull();
    expect(screen.queryByText("Free")).toBeNull();
    first.unmount();

    mocks.profile = {
      full_name: "Aspirant One",
      plan_tier: "pro",
      trial_ends_at: new Date(Date.now() - DAY).toISOString(),
    };
    renderHeader("/dashboard");
    expect(screen.queryByText("PRO TRIAL")).toBeNull();
  });

  it("shows Pro during the free access window", () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2027-02-16T18:29:00Z"));
    renderHeader("/dashboard");
    expect(screen.getByText("PRO")).toBeTruthy();
  });

  it("shows no chip for guests", () => {
    mocks.user = null;
    mocks.profile = null;
    renderHeader("/dashboard");
    expect(screen.queryByText("PRO TRIAL")).toBeNull();
    expect(screen.getByRole("button", { name: "SIGN IN" })).toBeTruthy();
  });

  it("opens the pricing reason once from the PRICING button", () => {
    renderHeader("/dashboard");

    const buttons = screen.getAllByRole("button", { name: "PRICING" });
    expect(buttons).toHaveLength(1);
    buttons[0].click();

    expect(mocks.showPaywall).toHaveBeenCalledTimes(1);
    expect(mocks.showPaywall).toHaveBeenCalledWith("pricing");
  });
});
