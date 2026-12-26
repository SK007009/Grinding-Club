import { Link } from "react-router-dom";
import { LEGAL_CONFIG } from "../../lib/legalConfig";
import { BrandWordmark } from "./BrandWordmark";
import { ReportIssueButton } from "../feedback/ReportIssueButton";

const PLATFORM_LINKS = [
  { label: "Pricing", to: "/pricing" },
  { label: "About", to: "/about" },
  { label: "Contact", to: "/contact" },
];

const LEGAL_LINKS = [
  { label: "Terms of Service", to: "/terms" },
  { label: "Privacy Policy", to: "/privacy" },
  { label: "Refund Policy", to: "/refund-policy" },
  { label: "Shipping Policy", to: "/shipping-policy" },
];

const HEADING =
  "text-[10px] font-bold uppercase tracking-[0.26em] text-twilight-faint";
const LINK =
  "text-[12.5px] leading-6 text-twilight-muted transition-colors hover:text-twilight-gold";

export function SiteFooter() {
  return (
    <footer className="border-t border-twilight-line bg-twilight-bg">
      <div className="mx-auto w-full max-w-[1200px] px-5 py-10">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <BrandWordmark className="text-[12px] uppercase tracking-[0.2em]" />
            <p className="mt-2 max-w-[240px] text-[11.5px] leading-5 text-twilight-muted">
              NTA-style JEE Main CBT practice, a growing PYQ archive and a
              PDF-to-CBT converter for your own papers.
            </p>
          </div>

          <nav aria-label="Platform">
            <p className={HEADING}>Platform</p>
            <ul className="mt-3 space-y-1">
              {PLATFORM_LINKS.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className={LINK}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Legal">
            <p className={HEADING}>Legal</p>
            <ul className="mt-3 space-y-1">
              {LEGAL_LINKS.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className={LINK}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <p className={HEADING}>Support</p>
            <ul className="mt-3 space-y-1 text-[11.5px] leading-5 text-twilight-muted">
              <li><ReportIssueButton className={LINK} /></li>
              <li>
                <a href={`mailto:${LEGAL_CONFIG.supportEmail}`} className={LINK}>
                  {LEGAL_CONFIG.supportEmail}
                </a>
              </li>
              <li>{LEGAL_CONFIG.supportHours}</li>
              <li>Grievance: {LEGAL_CONFIG.grievanceEmail}</li>
            </ul>
          </div>
        </div>

        <div className="mt-8 border-t border-twilight-line/70 pt-5">
          <p className="text-[11.5px] text-twilight-ink">
            © 2026 {LEGAL_CONFIG.brandName}
          </p>
          <p className="mt-1 text-[11px] leading-5 text-twilight-faint">
            An independent educational platform for JEE Main practice. Not
            affiliated with, endorsed by or connected to the National Testing
            Agency (NTA), JEE Main or any government body.
          </p>
        </div>
      </div>
    </footer>
  );
}
