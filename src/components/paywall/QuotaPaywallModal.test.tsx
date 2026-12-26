import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { Profile } from "../../lib/supabase";
import { QuotaPaywallModal } from "./QuotaPaywallModal";

// The payment window is closed by the calendar today; the plan-card tests pin
// it open and the notice test pins it closed.
const paymentWindow = vi.hoisted(() => ({ closed: false }));
vi.mock("../../lib/paymentWindow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/paymentWindow")>();
  return { ...actual, isPaymentWindowClosed: () => paymentWindow.closed };
});

const PRO_PLUS = "https://pay.example.com/pro-plus";
const ULTRA = "https://pay.example.com/ultra";
const DAY = 86_400_000;

function profileWith(
  planTier: Profile["plan_tier"],
  overrides: Partial<Profile> = {},
): Profile {
  return {
    id: "user-1",
    email: "aspirant@example.com",
    full_name: null,
    plan_tier: planTier,
    pdf_parses_used: 3,
    pdf_parse_limit: 3,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

const USER = { id: "user-1", email: "aspirant@example.com" };

function renderModal(
  overrides: Partial<React.ComponentProps<typeof QuotaPaywallModal>> = {},
) {
  return render(
    <QuotaPaywallModal
      open
      reason="pricing"
      onClose={vi.fn()}
      {...overrides}
    />,
  );
}

function openedUrl(
  openSpy: { mock: { calls: unknown[][] } },
  call = 0,
) {
  return new URL(String(openSpy.mock.calls[call][0]));
}

function card(container: HTMLElement, tier: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-tier="${tier}"]`);
  if (!el) throw new Error(`missing card ${tier}`);
  return el;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  paymentWindow.closed = false;
  vi.stubEnv("VITE_PRO_PLUS_CHECKOUT_URL", PRO_PLUS);
  vi.stubEnv("VITE_ULTRA_CHECKOUT_URL", ULTRA);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Task 8.3 — hero, layout and close behavior", () => {
  it("traps focus and restores the previously focused control", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const { rerender } = renderModal();
    const close = screen.getByRole("button", { name: "Close upgrade dialog" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(close);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    rerender(<QuotaPaywallModal open={false} reason="pricing" onClose={vi.fn()} />);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("renders a full-screen scrollable canvas with a 4-column pricing grid", () => {
    const { container } = renderModal();
    const dialog = screen.getByRole("dialog");

    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.className).toContain("fixed");
    expect(dialog.className).toContain("inset-0");
    expect(dialog.className).toContain("z-50");
    expect(dialog.className).toContain("overflow-y-auto");
    expect(dialog.className).toContain("bg-twilight-bg");

    const markup = container.innerHTML;
    expect(markup).toContain("grid-cols-1");
    expect(markup).toContain("sm:grid-cols-2");
    expect(markup).toContain("xl:grid-cols-4");
    expect(markup).toContain("max-w-6xl");
    expect(markup).toContain("mx-auto");
    expect(container.querySelectorAll("[data-tier]")).toHaveLength(4);
    expect(markup).toContain("border-t border-twilight-line");
  });

  it("blends the cards into the canvas instead of nesting a panel", () => {
    const { container } = renderModal();
    // No boxed pricing wrapper: the 4-card grid is a direct child of the
    // scroll container with no surface panel around it.
    const grid = container.querySelector("[data-tier]")?.parentElement;
    expect(grid?.className).toContain("grid");
    expect(grid?.className).not.toContain("bg-twilight-surface");
    expect(grid?.className).not.toContain("shadow-cbt");
    expect(card(container, "pro").className).toContain("bg-twilight-surface/25");
    expect(card(container, "pro").className).not.toContain("#");
  });

  it("centers a hero heading with an Early Bird note", () => {
    renderModal();
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading.textContent).toBe("Choose your plan");
    expect(heading.parentElement?.className).toContain("text-center");
    expect(screen.getByText(/Early Bird unlocks the ₹299 Pro tier/i)).toBeTruthy();
    expect(
      screen.getByText(
        "Early Bird Offer — every new account starts with 14 days of Pro free, no card required.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/21 days|21-day/)).toBeNull();
    expect(screen.queryByText(/Monthly|Yearly/)).toBeNull();
  });

  it("renders distinct hero copy for each reason", () => {
    const titles: string[] = [];
    for (const reason of ["pdf_limit", "cloud_sync", "pricing"] as const) {
      renderModal({ reason });
      titles.push(screen.getByRole("heading", { level: 2 }).textContent ?? "");
      cleanup();
    }
    expect(new Set(titles).size).toBe(3);
    expect(titles[0]).toMatch(/PDF imports/i);
    expect(titles[1]).toMatch(/sync/i);
    expect(titles[2]).toMatch(/Plan/i);
  });

  it("closes on Escape, the overlay canvas and the close button", () => {
    const onClose = vi.fn();
    renderModal({ onClose });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(
      screen.getByRole("button", { name: "Close upgrade dialog" }),
    );
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("uses only theme tokens and no legacy brand strings", () => {
    const { container } = renderModal();
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
    expect(container.innerHTML).not.toMatch(/JEE CBT|Twilight Mock Tests/);
    expect(container.querySelector(".nta-exam-scope")).toBeNull();
  });
});

describe("Task 8.11 — Early Bird four-tier cards", () => {
  it("renders Starter, Pro, Pro Plus and Ultra with slashed prices", () => {
    const { container } = renderModal({ reason: "pricing" });

    expect(screen.getByText("Starter")).toBeTruthy();
    expect(screen.getByText("Pro")).toBeTruthy();
    expect(screen.getByText("Pro Plus")).toBeTruthy();
    expect(screen.getByText("Ultra")).toBeTruthy();

    expect(screen.getAllByText("₹0")).toHaveLength(2);
    expect(screen.getByText("₹99")).toBeTruthy();
    expect(screen.getByText("₹149")).toBeTruthy();
    for (const regular of ["₹299", "₹499", "₹799"]) {
      expect(screen.getByText(regular).className).toContain("line-through");
    }

    expect(screen.getByText("/ forever")).toBeTruthy();
    expect(screen.getByText("/ 14 days")).toBeTruthy();
    expect(screen.getAllByText("/ month")).toHaveLength(2);
    expect(card(container, "starter").textContent).not.toContain(
      "Early Bird Offer",
    );
    for (const tier of ["pro", "pro_plus", "ultra"]) {
      expect(card(container, tier).textContent).toContain("Early Bird Offer");
    }
  });

  it("lists each tier's Early Bird features and import limits", () => {
    const { container } = renderModal({ reason: "pricing" });

    const starter = card(container, "starter").textContent ?? "";
    expect(starter).toContain("Baseline PYQ practice");
    expect(starter).toContain("Local Mistakes Hub (browser only)");
    expect(starter).toContain("3 PDF previews");

    const pro = card(container, "pro").textContent ?? "";
    expect(pro).toContain("Full PYQ Bank & Analysis");
    expect(pro).toContain(
      "Supabase cloud sync (attempts, mistakes & revision notebooks)",
    );
    expect(pro).toContain("10 PDF-to-CBT imports");
    expect(pro).toContain("unlocked at ₹0 for 14 days");
    expect(pro).toContain("Reverts cleanly to Starter after 14 days.");

    const plus = card(container, "pro_plus").textContent ?? "";
    expect(plus).toContain("Full PYQ Bank & deep Analysis");
    expect(plus).toContain("30 PDF-to-CBT imports");
    expect(plus).not.toContain("requires Ultra");

    const ultra = card(container, "ultra").textContent ?? "";
    expect(ultra).toContain("Everything in Pro Plus");
    expect(ultra).toContain("Unlimited PDF-to-CBT imports");
    expect(ultra).toContain("Full cross-device attempt history");

    expect(screen.getAllByText("Practice & Sync")).toHaveLength(4);
    expect(screen.getAllByText("PDF-to-CBT")).toHaveLength(4);
  });

  it("highlights Pro Plus by default and Ultra for PDF limits or Pro Plus", () => {
    const { container, rerender } = renderModal({ reason: "pricing" });
    expect(card(container, "pro_plus").dataset.highlight).toBe("true");
    expect(card(container, "ultra").dataset.highlight).toBe("false");

    rerender(
      <QuotaPaywallModal open reason="pdf_limit" onClose={vi.fn()} />,
    );
    expect(card(container, "ultra").dataset.highlight).toBe("true");
    expect(card(container, "pro_plus").dataset.highlight).toBe("false");

    rerender(
      <QuotaPaywallModal
        open
        reason="cloud_sync"
        onClose={vi.fn()}
        user={USER}
        profile={profileWith("pro_plus")}
      />,
    );
    expect(card(container, "ultra").dataset.highlight).toBe("true");
  });

  it("sends guests to sign-up for Pro, Pro Plus and Ultra", () => {
    const onRequireAuth = vi.fn();
    const onClose = vi.fn();
    const openSpy = vi.spyOn(window, "open");
    const { container } = renderModal({
      user: null,
      profile: null,
      onRequireAuth,
      onClose,
    });

    expect(
      screen.getByRole("button", { name: "Current plan" }),
    ).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Pro" }));
    expect(onRequireAuth).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByRole("button", { name: "Upgrade to Pro Plus" }),
    );
    expect(onRequireAuth).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Ultra" }));
    expect(onRequireAuth).toHaveBeenCalledTimes(3);
    expect(onClose).toHaveBeenCalledTimes(3);

    expect(openSpy).not.toHaveBeenCalled();
    expect(card(container, "starter").textContent).toContain("Current plan");
  });

  it("opens the Pro Plus and Ultra checkout URLs for a signed-in Starter user", () => {
    const openSpy = vi
      .spyOn(window, "open")
      .mockImplementation(() => ({}) as Window);
    const onRequireAuth = vi.fn();
    renderModal({
      user: USER,
      profile: profileWith("starter"),
      reason: "pdf_limit",
      onRequireAuth,
    });

    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Pro" }));
    expect(onRequireAuth).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "Upgrade to Pro Plus" }),
    );
    const proPlus = openedUrl(openSpy);
    expect(proPlus.origin + proPlus.pathname).toBe(PRO_PLUS);
    expect(proPlus.searchParams.get("client_reference_id")).toBe("user-1");
    expect(proPlus.searchParams.get("prefilled_email")).toBe(
      "aspirant@example.com",
    );

    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Ultra" }));
    const ultra = openedUrl(openSpy, 1);
    expect(ultra.origin + ultra.pathname).toBe(ULTRA);
    expect(ultra.searchParams.get("client_reference_id")).toBe("user-1");

    expect(openSpy).toHaveBeenCalledTimes(2);
    expect(openSpy.mock.calls[0][1]).toBe("_blank");
    expect(openSpy.mock.calls[0][2]).toBe("noopener,noreferrer");
  });

  it("marks the active tier as Your plan and pushes Ultra for Pro Plus", () => {
    const openSpy = vi
      .spyOn(window, "open")
      .mockImplementation(() => ({}) as Window);
    const { container, rerender } = renderModal({
      user: USER,
      profile: profileWith("pro_plus"),
      reason: "pdf_limit",
      quota: {
        allowed: false,
        used: 30,
        limit: 30,
        tier: "pro_plus",
        isGuest: false,
      },
    });

    expect(card(container, "pro_plus").textContent).toContain("Your plan");
    expect(card(container, "starter").textContent).not.toContain("Your plan");

    const current = screen.getByRole("button", { name: "Current plan" });
    expect(current).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Ultra" }));
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openedUrl(openSpy).origin + openedUrl(openSpy).pathname).toBe(ULTRA);

    rerender(
      <QuotaPaywallModal
        open
        reason="pricing"
        onClose={vi.fn()}
        user={USER}
        profile={profileWith("ultra")}
      />,
    );
    expect(card(container, "ultra").textContent).toContain("Your plan");
    expect(
      screen.getByRole("button", { name: "Upgrade to Pro Plus" }),
    ).toBeTruthy();
  });

  it("shows the active Pro trial badge with the days left", () => {
    const { container } = renderModal({
      user: USER,
      profile: profileWith("pro", {
        trial_ends_at: new Date(Date.now() + 4 * DAY + 3_600_000).toISOString(),
      }),
      reason: "pricing",
    });

    expect(card(container, "pro").textContent).toContain("Your plan");
    expect(card(container, "pro").textContent).toContain("5 days left");
    expect(
      screen.getByRole("button", { name: "Upgrade to Pro Plus" }),
    ).toBeTruthy();
  });

  it("treats an expired Pro trial as Starter", () => {
    const { container } = renderModal({
      user: USER,
      profile: profileWith("pro", {
        trial_ends_at: new Date(Date.now() - DAY).toISOString(),
      }),
      reason: "pricing",
    });

    expect(card(container, "starter").textContent).toContain("Current plan");
    expect(screen.getByText(/You are on Starter/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Upgrade to Pro" })).toBeTruthy();
  });
});

describe("Task 8.3 — checkout and popup safety", () => {
  it("disables the paid buttons while opening and resets in finally", () => {
    const openSpy = vi
      .spyOn(window, "open")
      .mockImplementation(() => ({}) as Window);
    renderModal({ user: USER, profile: profileWith("starter") });

    const button = screen.getByRole("button", { name: "Upgrade to Pro Plus" });
    openSpy.mockImplementation(() => {
      expect(button).toHaveProperty("disabled", true);
      return {} as Window;
    });
    fireEvent.click(button);

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(button).toHaveProperty("disabled", false);
  });

  it("resets busy after window.open throws or is blocked", async () => {
    const openSpy = vi
      .spyOn(window, "open")
      .mockImplementationOnce(() => {
        throw new Error("blocked");
      })
      .mockReturnValueOnce(null);
    renderModal({
      user: { id: "user-1", email: null },
      profile: profileWith("starter"),
    });

    const button = screen.getByRole("button", { name: "Upgrade to Ultra" });
    fireEvent.click(button);
    expect(button).toHaveProperty("disabled", false);
    expect(
      await screen.findByText(/blocked the checkout window/i),
    ).toBeTruthy();

    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveProperty("disabled", false));
    expect(openSpy).toHaveBeenCalledTimes(2);
  });

  it("shows clean copy when no tier checkout URL is configured", () => {
    vi.stubEnv("VITE_PRO_PLUS_CHECKOUT_URL", "");
    vi.stubEnv("VITE_ULTRA_CHECKOUT_URL", "");
    const openSpy = vi.spyOn(window, "open");
    const { container } = renderModal({
      user: { id: "user-1", email: null },
      profile: profileWith("starter"),
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Upgrade to Pro Plus" }),
    );

    expect(
      screen.getByText(
        "Pro checkout is temporarily unavailable. Please try again shortly.",
      ),
    ).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/VITE_/);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("resets transient messages when closed and reopened", async () => {
    vi.stubEnv("VITE_PRO_PLUS_CHECKOUT_URL", "");
    vi.stubEnv("VITE_ULTRA_CHECKOUT_URL", "");
    const profile = profileWith("starter");
    const { rerender } = renderModal({
      user: { id: "user-1", email: null },
      profile,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Upgrade to Pro Plus" }),
    );
    expect(screen.getByText(/temporarily unavailable/i)).toBeTruthy();

    rerender(
      <QuotaPaywallModal
        open={false}
        reason="pricing"
        onClose={vi.fn()}
        user={{ id: "user-1", email: null }}
        profile={profile}
      />,
    );
    rerender(
      <QuotaPaywallModal
        open
        reason="pricing"
        onClose={vi.fn()}
        user={{ id: "user-1", email: null }}
        profile={profile}
      />,
    );

    await waitFor(() =>
      expect(screen.queryByText(/temporarily unavailable/i)).toBeNull(),
    );
  });

  it("hides the plan cards and shows the payment-window notice while it is closed", () => {
    paymentWindow.closed = true;
    const { container } = renderModal();

    expect(container.querySelectorAll("[data-tier]")).toHaveLength(0);
    expect(screen.queryByText("Choose your plan")).toBeNull();
    expect(screen.queryByText("Early Bird Offer")).toBeNull();
    expect(
      screen.getByText(/payment window is under work/i),
    ).toBeTruthy();
    expect(screen.getByText(/free Pro tier until 16 February 2027/i)).toBeTruthy();
  });
});
