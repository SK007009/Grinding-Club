import { useEffect, useState } from "react";
import { buildCheckoutUrl } from "../../lib/supabase";
import type { PdfQuota, PaywallReason } from "../../lib/supabase";

interface QuotaPaywallModalProps {
  open: boolean;
  reason: PaywallReason;
  quota?: PdfQuota;
  user?: { id: string; email: string | null } | null;
  onRequireAuth?: () => void;
  onClose: () => void;
}

const CHECKOUT_UNAVAILABLE =
  "Pro checkout is temporarily unavailable. Please try again shortly.";
const POPUP_BLOCKED =
  "Your browser blocked the checkout window. Allow pop-ups for this site, then try again.";

const COPY: Record<PaywallReason, { title: string; body: string }> = {
  pdf_limit: {
    title: "You've used all your free PDF imports",
    body: "Free accounts include 3 custom PDF tests. Upgrade to Pro to keep generating tests from any question paper.",
  },
  cloud_sync: {
    title: "Cross-device sync is a Pro feature",
    body: "Attempts are saved in this browser on Free. Pro syncs every attempt to your account so you can continue on any device.",
  },
  pricing: {
    title: "Upgrade to Pro",
    body: "Free keeps the essentials. Pro adds unlimited PDF imports, cross-device cloud sync and your full attempt history.",
  },
};

const PRO_FEATURES = [
  "Unlimited PDF question-paper imports",
  "Cloud-synced attempts on every device",
  "Full attempt history with time analysis",
  "Priority PDF parsing queue",
];

export function QuotaPaywallModal({
  open,
  reason,
  quota,
  user = null,
  onRequireAuth,
  onClose,
}: QuotaPaywallModalProps) {
  const [checkoutUnavailable, setCheckoutUnavailable] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setCheckoutUnavailable(false);
      setPopupBlocked(false);
      setBusy(false);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const copy = COPY[reason];
  const checkoutUrl = import.meta.env.VITE_PRO_CHECKOUT_URL;

  const upgrade = () => {
    if (busy) return;
    setCheckoutUnavailable(false);
    setPopupBlocked(false);

    if (!user) {
      onRequireAuth?.();
      onClose();
      return;
    }

    const url = buildCheckoutUrl(checkoutUrl, {
      userId: user.id,
      email: user.email,
    });
    if (!url) {
      setCheckoutUnavailable(true);
      return;
    }

    setBusy(true);
    try {
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) setPopupBlocked(true);
    } catch {
      setPopupBlocked(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-twilight-obsidian/80 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="paywall-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[460px] overflow-hidden rounded-md border border-twilight-line bg-twilight-surface shadow-2xl"
      >
        <div className="bg-twilight-obsidian px-5 pb-5 pt-4 text-twilight-ink">
          <div className="flex items-start justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-twilight-gold/40 bg-twilight-gold/15 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-twilight-gold-hover">
              <span aria-hidden>⚡</span> Pro
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close upgrade dialog"
              className="-mr-1 -mt-1 rounded-sm px-1.5 py-0.5 text-lg leading-none text-twilight-muted hover:bg-twilight-surface hover:text-twilight-ink"
            >
              ×
            </button>
          </div>
          <h2 id="paywall-title" className="mt-3 text-[17px] font-semibold leading-6">
            {copy.title}
          </h2>
          <p className="mt-1.5 text-[12.5px] leading-5 text-twilight-body">{copy.body}</p>

          {quota && (
            <div className="mt-4">
              <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wide text-twilight-muted">
                <span>PDF imports</span>
                <span className="font-mono text-twilight-ink">
                  {Math.min(quota.used, quota.limit)} / {quota.limit}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-twilight-surface">
                <div
                  className="h-full rounded-full bg-twilight-gold"
                  style={{
                    width: `${Math.min(
                      100,
                      quota.limit === 0 ? 100 : (quota.used / quota.limit) * 100,
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-sm border border-twilight-line bg-twilight-sunken/70 p-3">
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-twilight-faint">
                Free
              </p>
              <ul className="mt-1.5 space-y-1 text-[12px] text-twilight-body">
                <li>3 PDF imports</li>
                <li>Attempts in this browser</li>
              </ul>
            </div>
            <div className="rounded-sm border border-twilight-gold/40 bg-twilight-gold/10 p-3">
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-twilight-gold">
                Pro
              </p>
              <ul className="mt-1.5 space-y-1 text-[12px] text-twilight-ink">
                <li>Unlimited PDF imports</li>
                <li>Cross-device cloud sync</li>
              </ul>
            </div>
          </div>

          <ul className="mt-3 space-y-1.5">
            {PRO_FEATURES.map((feature) => (
              <li
                key={feature}
                className="flex items-start gap-2 text-[12.5px] text-twilight-ink"
              >
                <span aria-hidden className="mt-0.5 text-[11px] text-state-answered">
                  ✓
                </span>
                {feature}
              </li>
            ))}
          </ul>

          {checkoutUnavailable && (
            <p
              role="alert"
              className="mt-3 rounded-sm border border-twilight-gold/25 bg-twilight-gold/10 px-2.5 py-2 text-[11.5px] text-twilight-gold-hover"
            >
              {CHECKOUT_UNAVAILABLE}
            </p>
          )}
          {popupBlocked && (
            <p
              role="alert"
              className="mt-3 rounded-sm border border-twilight-gold/25 bg-twilight-gold/10 px-2.5 py-2 text-[11.5px] text-twilight-gold-hover"
            >
              {POPUP_BLOCKED}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-twilight-line bg-twilight-sunken px-5 py-3">
          <button type="button" onClick={onClose} className="cbt-btn-secondary">
            Maybe later
          </button>
          <button
            type="button"
            onClick={upgrade}
            disabled={busy}
            className="cbt-btn border-twilight-gold bg-twilight-gold text-twilight-bg hover:bg-twilight-gold-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            Upgrade to Pro
          </button>
        </div>
      </div>
    </div>
  );
}
