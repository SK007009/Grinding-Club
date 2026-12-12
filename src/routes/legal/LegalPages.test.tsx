import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LEGAL_CONFIG } from "../../lib/legalConfig";
import AboutPage from "./AboutPage";
import ContactPage from "./ContactPage";
import TermsPage from "./TermsPage";
import PrivacyPage from "./PrivacyPage";
import RefundPolicyPage from "./RefundPolicyPage";
import ShippingPolicyPage from "./ShippingPolicyPage";
import PricingPage from "../PricingPage";

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ user: null, profile: null, openAuthModal: vi.fn() }),
}));

vi.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({ theme: "dark", setTheme: vi.fn(), toggleTheme: vi.fn() }),
}));

vi.mock("../../components/paywall/PaywallProvider", () => ({
  usePaywall: () => ({ showPaywall: vi.fn(), hidePaywall: vi.fn() }),
}));

function renderPage(element: React.ReactElement) {
  return render(<MemoryRouter initialEntries={["/"]}>{element}</MemoryRouter>);
}

const PAGES = [
  { name: "About", element: <AboutPage />, heading: /About Protests/i },
  { name: "Contact", element: <ContactPage />, heading: /Contact us/i },
  { name: "Terms", element: <TermsPage />, heading: /Terms of Service/i },
  { name: "Privacy", element: <PrivacyPage />, heading: /Privacy Policy/i },
  {
    name: "Refund",
    element: <RefundPolicyPage />,
    heading: /Refund Policy/i,
  },
  {
    name: "Shipping",
    element: <ShippingPolicyPage />,
    heading: /Shipping Policy/i,
  },
  { name: "Pricing", element: <PricingPage />, heading: /Plans & Pricing/i },
];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("public compliance pages", () => {
  it("renders a heading for all 7 public pages", () => {
    for (const page of PAGES) {
      const { unmount } = renderPage(page.element);
      expect(
        screen.getByRole("heading", { level: 1 }).textContent,
      ).toMatch(page.heading);
      unmount();
    }
  });

  it("About states the independent, non-affiliated disclaimer", () => {
    renderPage(<AboutPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("not affiliated with");
    expect(text).toContain("National Testing Agency (NTA)");
    expect(text).toContain("independent educational technology platform");
    expect(text).toContain("Growing PYQ archive");
    expect(text).toContain("PDF-to-CBT converter");
    expect(text).not.toContain("500+ papers");
  });

  it("Contact shows every legal config detail and billing help", () => {
    renderPage(<ContactPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain(LEGAL_CONFIG.legalEntityName);
    expect(text).toContain(LEGAL_CONFIG.registeredAddress);
    expect(text).toContain(LEGAL_CONFIG.supportEmail);
    expect(text).toContain(LEGAL_CONFIG.supportPhone);
    expect(text).toContain(LEGAL_CONFIG.supportHours);
    expect(text).toContain(LEGAL_CONFIG.grievanceOfficerName);
    expect(text).toContain("do not pay again");
    expect(text).toContain("Razorpay Payment/Order ID");
  });

  it("Terms covers plans, licences and jurisdiction", () => {
    renderPage(<TermsPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("₹0");
    expect(text).toContain("₹99");
    expect(text).toContain("₹149");
    expect(text).toContain("₹299");
    expect(text).toContain("₹499");
    expect(text).toContain("₹799");
    expect(text).toContain("10 PDF-to-CBT imports");
    expect(text).toContain("30 PDF-to-CBT imports");
    expect(text).toContain("unlimited PDF-to-CBT imports");
    expect(text).toContain("parent");
    expect(text).toContain("throwaway accounts");
    expect(text).toContain(LEGAL_CONFIG.governingJurisdiction);
  });

  it("Privacy names processors, payment handling and deletion rights", () => {
    renderPage(<PrivacyPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Supabase");
    expect(text).toContain("Vercel");
    expect(text).toContain("Google Gemini");
    expect(text).toContain("Razorpay");
    expect(text).toContain("does not store card numbers");
    expect(text).toContain("7–14 business days");
    expect(text).toContain(LEGAL_CONFIG.supportEmail);
    expect(text).toContain(LEGAL_CONFIG.grievanceOfficerName);
  });

  it("Refund policy states non-refundable access, exceptions and timelines", () => {
    renderPage(<RefundPolicyPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("non-refundable");
    expect(text).toContain("Duplicate payment");
    expect(text).toContain("within 24 hours");
    expect(text).toContain("within 7 days");
    expect(text).toContain("5–7 business days");
    expect(text).toContain("48 hours");
    expect(text).toContain("no automatic renewal");
  });

  it("Shipping policy states digital-only delivery and activation timing", () => {
    renderPage(<ShippingPolicyPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("100% digital");
    expect(text).toContain("SaaS");
    expect(text).toContain("Shipping charges are ₹0");
    expect(text).toContain("within 15 minutes");
    expect(text).toContain("within 24 hours");
  });

  it("Pricing shows all four INR tiers without login", () => {
    renderPage(<PricingPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Starter");
    expect(text).toContain("Pro Plus");
    expect(text).toContain("Ultra");
    expect(screen.getAllByText("₹0")).toHaveLength(2);
    expect(screen.getByText("₹99")).toBeTruthy();
    expect(screen.getByText("₹149")).toBeTruthy();
    for (const regular of ["₹299", "₹499", "₹799"]) {
      expect(screen.getByText(regular).className).toContain("line-through");
    }
    expect(screen.getAllByText("Early Bird Offer").length).toBeGreaterThan(3);
  });

  it("keeps every new page on theme tokens with no legacy branding", () => {
    for (const page of PAGES) {
      const { container, unmount } = renderPage(page.element);
      expect(container.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
      expect(container.innerHTML).not.toMatch(/JEE CBT|Twilight Mock Tests/);
      expect(container.innerHTML).not.toMatch(/grinder/i);
      expect(container.querySelector(".nta-exam-scope")).toBeNull();
      unmount();
    }
  });
});
