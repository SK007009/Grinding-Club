import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { usePaywall } from "../paywall/PaywallProvider";
import { ThemeToggle } from "./ThemeToggle";

const NAV_LINKS = [
  { label: "PYQ BANK", to: "/pyqs" },
  { label: "PDF TO CBT", to: "/upload-pdf" },
  { label: "ANALYTICS", to: "/analytics" },
];

export function SiteHeader({ overlay = false }: { overlay?: boolean }) {
  const { user, profile, openAuthModal } = useAuth();
  const { showPaywall } = usePaywall();
  const [scrolled, setScrolled] = useState(!overlay);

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
  const isPro = profile?.plan_tier === "pro";

  return (
    <header
      className={`${overlay ? "fixed" : "sticky"} inset-x-0 top-0 z-50 border-b transition-colors duration-300 ${
        scrolled
          ? "border-twilight-line bg-twilight-bg/85 backdrop-blur-xl"
          : "border-transparent bg-transparent"
      }`}
    >
      <div className="mx-auto flex w-full max-w-[1400px] items-center gap-4 px-5 py-3.5">
        <Link to="/" className="flex shrink-0 items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-twilight-gold/40 bg-twilight-gold/5">
            <svg
              viewBox="0 0 24 24"
              aria-hidden
              className="h-4 w-4 fill-none stroke-twilight-gold"
              strokeWidth="1.2"
              strokeLinecap="round"
            >
              <path d="M6 20V11a6 6 0 0 1 12 0v9" />
              <path d="M4 20h16" />
            </svg>
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-[0.34em] text-twilight-ink">
            JEE CBT
          </span>
        </Link>

        <nav className="ml-7 hidden items-center gap-7 lg:flex" aria-label="Primary">
          {NAV_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `text-[10.5px] font-medium uppercase tracking-[0.24em] transition-colors ${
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
            onClick={() => showPaywall("cloud_sync")}
            className="text-[10.5px] font-medium uppercase tracking-[0.24em] text-twilight-muted transition-colors hover:text-twilight-ink"
          >
            PRICING
          </button>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <ThemeToggle />

          {user ? (
            <Link
              to="/dashboard"
              className="flex items-center gap-2 rounded-full border border-twilight-line bg-twilight-surface/70 py-1 pl-1.5 pr-3 transition-colors hover:border-twilight-gold/40"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-twilight-gold/15 text-[10px] font-semibold uppercase text-twilight-gold">
                {name.slice(0, 1)}
              </span>
              <span className="max-w-[110px] truncate text-[11.5px] text-twilight-ink">
                {name}
              </span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-wide ${
                  isPro
                    ? "bg-twilight-gold text-twilight-bg"
                    : "bg-twilight-surface text-twilight-muted"
                }`}
              >
                {isPro ? "Pro" : "Free"}
              </span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal("signin")}
              className="text-[10.5px] font-semibold uppercase tracking-[0.24em] text-twilight-gold transition-colors hover:text-twilight-gold-hover"
            >
              SIGN IN
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
