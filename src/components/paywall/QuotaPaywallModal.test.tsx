import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QuotaPaywallModal } from "./QuotaPaywallModal";

const CHECKOUT = "https://pay.example.com/upgrade";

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

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubEnv("VITE_PRO_CHECKOUT_URL", CHECKOUT);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllEnvs();
});

describe("Task 8.3 — paywall copy and close behavior", () => {
  it("renders distinct copy for each reason", () => {
    const titles: string[] = [];
    for (const reason of ["pdf_limit", "cloud_sync", "pricing"] as const) {
      renderModal({ reason });
      titles.push(screen.getByRole("heading", { level: 2 }).textContent ?? "");
      cleanup();
    }
    expect(new Set(titles).size).toBe(3);
    expect(titles[0]).toMatch(/PDF imports/i);
    expect(titles[1]).toMatch(/Cross-device/i);
    expect(titles[2]).toMatch(/Pro/i);
  });

  it("closes on Escape, overlay and the close button", () => {
    const onClose = vi.fn();
    renderModal({ onClose });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("dialog").parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Close upgrade dialog" }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("uses only theme tokens and no legacy brand strings", () => {
    const { container } = renderModal();
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
    expect(container.innerHTML).not.toMatch(/JEE CBT|Twilight Mock Tests/);
    expect(container.querySelector(".nta-exam-scope")).toBeNull();
  });
});

describe("Task 8.3 — guest, checkout and popup safety", () => {
  it("sends guests to sign in without opening checkout", () => {
    const onRequireAuth = vi.fn();
    const onClose = vi.fn();
    const openSpy = vi.spyOn(window, "open");
    renderModal({ user: null, onRequireAuth, onClose });

    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Pro" }));

    expect(onRequireAuth).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("opens the built checkout URL for signed-in users and disables while busy", () => {
    const openSpy = vi
      .spyOn(window, "open")
      .mockImplementation(() => ({}) as Window);
    renderModal({
      user: { id: "user-1", email: "aspirant@example.com" },
    });

    const button = screen.getByRole("button", { name: "Upgrade to Pro" });
    openSpy.mockImplementation(() => {
      expect(button).toHaveProperty("disabled", true);
      return {} as Window;
    });
    fireEvent.click(button);

    expect(openSpy).toHaveBeenCalledTimes(1);
    const [url, target, features] = openSpy.mock.calls[0];
    const parsed = new URL(String(url));
    expect(parsed.origin + parsed.pathname).toBe(CHECKOUT);
    expect(parsed.searchParams.get("client_reference_id")).toBe("user-1");
    expect(parsed.searchParams.get("prefilled_email")).toBe(
      "aspirant@example.com",
    );
    expect(target).toBe("_blank");
    expect(features).toBe("noopener,noreferrer");
    expect(button).toHaveProperty("disabled", false);
  });

  it("resets busy after window.open throws or is blocked", async () => {
    const openSpy = vi
      .spyOn(window, "open")
      .mockImplementationOnce(() => {
        throw new Error("blocked");
      })
      .mockReturnValueOnce(null);
    renderModal({ user: { id: "user-1", email: null } });

    const button = screen.getByRole("button", { name: "Upgrade to Pro" });
    fireEvent.click(button);
    expect(button).toHaveProperty("disabled", false);
    expect(await screen.findByText(/blocked the checkout window/i)).toBeTruthy();

    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveProperty("disabled", false));
    expect(openSpy).toHaveBeenCalledTimes(2);
  });

  it("shows clean copy when checkout is missing or invalid", () => {
    vi.stubEnv("VITE_PRO_CHECKOUT_URL", "");
    const openSpy = vi.spyOn(window, "open");
    renderModal({ user: { id: "user-1", email: null } });

    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Pro" }));

    expect(
      screen.getByText(
        "Pro checkout is temporarily unavailable. Please try again shortly.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/VITE_PRO_CHECKOUT_URL/)).toBeNull();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("resets transient messages when closed and reopened", async () => {
    vi.stubEnv("VITE_PRO_CHECKOUT_URL", "");
    const { rerender } = renderModal({
      user: { id: "user-1", email: null },
    });

    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Pro" }));
    expect(screen.getByText(/temporarily unavailable/i)).toBeTruthy();

    rerender(
      <QuotaPaywallModal
        open={false}
        reason="pricing"
        onClose={vi.fn()}
        user={{ id: "user-1", email: null }}
      />,
    );
    rerender(
      <QuotaPaywallModal
        open
        reason="pricing"
        onClose={vi.fn()}
        user={{ id: "user-1", email: null }}
      />,
    );

    await waitFor(() =>
      expect(screen.queryByText(/temporarily unavailable/i)).toBeNull(),
    );
  });
});
