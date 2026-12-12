import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SiteFooter } from "./SiteFooter";

function renderFooter() {
  return render(
    <MemoryRouter>
      <SiteFooter />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("SiteFooter", () => {
  it("links to all platform and legal pages", () => {
    renderFooter();
    const expected: [string, string][] = [
      ["/pricing", "Pricing"],
      ["/about", "About"],
      ["/contact", "Contact"],
      ["/terms", "Terms of Service"],
      ["/privacy", "Privacy Policy"],
      ["/refund-policy", "Refund Policy"],
      ["/shipping-policy", "Shipping Policy"],
    ];

    for (const [href, label] of expected) {
      const link = screen.getByRole("link", { name: label });
      expect(link.getAttribute("href")).toBe(href);
    }
  });

  it("shows the Protests wordmark, copyright and disclaimer", () => {
    renderFooter();
    expect(screen.getByLabelText("Protests")).toBeTruthy();
    expect(screen.getByText("© 2026 Protests")).toBeTruthy();
    expect(screen.getByText(/Not affiliated with/i)).toBeTruthy();
    expect(screen.getByText(/National Testing Agency/i)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/grinder/i);
  });

  it("uses theme tokens only", () => {
    const { container } = renderFooter();
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
  });
});
