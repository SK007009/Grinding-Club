import { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import {
  AUTH_RETURN_PATH_KEY,
  resolveEffectiveTier,
  sanitizeAuthReturnPath,
  type PlanTier,
} from "../../lib/supabase";
import { usePaywall } from "../paywall/PaywallProvider";
import { BrandWordmark } from "./BrandWordmark";
import { ThemeToggle } from "./ThemeToggle";
import { isPaymentWindowClosed } from "../../lib/paymentWindow";

const TIER_CHIP: Record<PlanTier, string | null> = {
  starter: null,
  pro: "PRO TRIAL",
  pro_plus: "PRO+",
  ultra: "ULTRA",
};

const NAV_LINKS = [
  { label: "PYQ bank", to: "/pyqs" },
  { label: "PDF to CBT", to: "/upload-pdf" },
  { label: "Analytics", to: "/analytics" },
  { label: "Mistakes", to: "/mistakes" },
];

export function SiteHeader({ overlay = false }: { overlay?: boolean }) {
  const { user, profile, openAuthModal } = useAuth();
  const { showPaywall } = usePaywall();
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(!overlay);
  const [menuOpen, setMenuOpen] = useState(false);

  // One-time post-auth restore. The key is cleared even for unsafe values so a
  // stale entry can never redirect later, and redundant navigation is skipped
  // when OAuth already landed on the saved route.
  useEffect(() => {
    if (!user) return;

    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(AUTH_RETURN_PATH_KEY);
      window.sessionStorage.removeItem(AUTH_RETURN_PATH_KEY);
    } catch {
      raw = null;
    }

    const saved = sanitizeAuthReturnPath(raw);
    if (!saved) return;

    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (saved !== current) navigate(saved, { replace: true });
  }, [user, navigate]);

  useEffect(() => {
    if (!overlay) {
      setScrolled(true);
      return;
    }
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [overlay]);

  const name =
    profile?.full_name?.trim() || user?.email?.split("@")[0] || "Student";
  const tier = user ? resolveEffectiveTier(profile) : "starter";
  const tierChip = user ? (tier === "pro" && isPaymentWindowClosed() ? "PRO" : TIER_CHIP[tier]) : null;

  return (
    <header
      className={`${overlay ? "fixed" : "sticky"} inset-x-0 top-0 z-50 border-b transition-colors duration-300 ${
        scrolled
          ? "border-twilight-line bg-twilight-bg/85 backdrop-blur-xl"
          : "border-transparent bg-transparent"
      }`}
    >
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <div className="mx-auto flex w-full max-w-[1400px] items-center gap-2 px-4 py-3.5 sm:gap-4 sm:px-5">
        <Link to="/" className="flex shrink-0 items-center">
          <BrandWordmark className="text-[12px] uppercase tracking-[0.2em] sm:text-sm md:text-base" />
        </Link>

        <nav className="ml-7 hidden items-center gap-7 lg:flex" aria-label="Primary">
          {NAV_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `text-sm font-semibold normal-case tracking-normal transition-colors ${
                  isActive
                    ? "text-twilight-gold"
                    : "text-twilight-muted hover:text-twilight-ink"
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => showPaywall("pricing")}
            className="text-sm font-semibold text-twilight-muted transition-colors hover:text-twilight-ink"
          >
            PRICING
          </button>
        </nav>

        <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
          <ThemeToggle />

          {user ? (
            <Link
              to="/dashboard"
              className="flex min-w-0 items-center gap-2 rounded-full border border-twilight-line bg-twilight-surface/70 py-1 pl-1.5 pr-3 transition-colors hover:border-twilight-gold/40"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-twilight-gold/15 text-[10px] font-semibold uppercase text-twilight-gold">
                {name.slice(0, 1)}
              </span>
              <span className="hidden max-w-[130px] truncate text-sm font-bold text-twilight-ink sm:inline md:text-base">
                {name}
              </span>
              {tierChip && (
                <span className="rounded-full bg-twilight-gold px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-wide text-twilight-bg">
                  {tierChip}
                </span>
              )}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal("signin")}
              className="text-sm font-bold uppercase tracking-[0.18em] text-twilight-gold transition-colors hover:text-twilight-gold-hover md:text-base"
            >
              SIGN IN
            </button>
          )}
          <button
            type="button"
            className="cbt-btn-secondary min-h-11 px-3 lg:hidden"
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? "Close" : "Menu"}
          </button>
        </div>
      </div>
      {menuOpen && (
        <nav id="mobile-navigation" aria-label="Mobile navigation" className="border-t border-twilight-line bg-twilight-bg px-5 pb-4 lg:hidden">
          {NAV_LINKS.map((item) => (
            <NavLink key={item.to} to={item.to} onClick={() => setMenuOpen(false)}
              className={({ isActive }) => `block rounded px-2 py-3 text-sm font-semibold ${isActive ? "text-twilight-gold" : "text-twilight-ink"}`}>
              {item.label}
            </NavLink>
          ))}
          <button type="button" className="w-full rounded px-2 py-3 text-left text-sm font-semibold"
            onClick={() => { setMenuOpen(false); showPaywall("pricing"); }}>Pricing</button>
        </nav>
      )}
    </header>
  );
}
