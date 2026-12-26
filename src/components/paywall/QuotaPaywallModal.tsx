import { useEffect, useState } from "react";
import {
  buildCheckoutUrl,
  getCheckoutUrlForTier,
  PRO_PDF_PARSE_LIMIT,
  PRO_PLUS_PDF_PARSE_LIMIT,
  PRO_TRIAL_DAYS,
  resolveEffectiveTier,
  trialDaysRemaining,
} from "../../lib/supabase";
import type { PdfQuota, PaywallReason, PlanTier, Profile } from "../../lib/supabase";
import { PricingPlansView } from "./PricingPlansView";
import { PaymentWindowNotice } from "./PaymentWindowNotice";
import { isPaymentWindowClosed } from "../../lib/paymentWindow";
import { useDialogFocus } from "../../lib/useDialogFocus";

interface QuotaPaywallModalProps {
  open: boolean;
  reason: PaywallReason;
  quota?: PdfQuota;
  user?: { id: string; email: string | null } | null;
  profile?: Profile | null;
  onRequireAuth?: () => void;
  onClose: () => void;
}

type PaidTier = "pro_plus" | "ultra";

const CHECKOUT_UNAVAILABLE =
  "Pro checkout is temporarily unavailable. Please try again shortly.";
const POPUP_BLOCKED =
  "Your browser blocked the checkout window. Allow pop-ups for this site, then try again.";

const COPY: Record<PaywallReason, { pill: string; title: string; body: string }> = {
  pdf_limit: {
    pill: "PDF imports used",
    title: "You've used all your PDF imports",
    body: `Starter includes 3 PDF previews, Pro includes ${PRO_PDF_PARSE_LIMIT} imports and Pro Plus includes ${PRO_PLUS_PDF_PARSE_LIMIT}. Ultra keeps PDF-to-CBT unlimited.`,
  },
  cloud_sync: {
    pill: "Cloud sync",
    title: "Cross-device sync is not on Starter",
    body: "Attempts stay in this browser on Starter. The Early Bird Pro trial and every paid plan mirror attempts, mistakes and revision notebooks to your account.",
  },
  pricing: {
    pill: "Early Bird Offer",
    title: "Choose your plan",
    body: `Early Bird unlocks the ₹299 Pro tier at ₹0 for ${PRO_TRIAL_DAYS} days when you sign up — no card. Pro Plus and Ultra keep an Early Bird price after that.`,
  },
};

export function QuotaPaywallModal({
  open,
  reason,
  quota,
  user = null,
  profile = null,
  onRequireAuth,
  onClose,
}: QuotaPaywallModalProps) {
  const [checkoutUnavailable, setCheckoutUnavailable] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const dialogRef = useDialogFocus(open, onClose);

  useEffect(() => {
    if (!open) {
      setCheckoutUnavailable(false);
      setPopupBlocked(false);
      setBusy(false);
      return;
    }
  }, [open]);

  if (!open) return null;

  const copy = COPY[reason];
  const paymentWindowClosed = isPaymentWindowClosed();
  const tier = resolveEffectiveTier(profile);
  const trialDays = trialDaysRemaining(profile);
  const isProPlus = tier === "pro_plus";
  const highlightTier: PlanTier =
    reason === "pdf_limit" || isProPlus ? "ultra" : "pro_plus";

  const startTrial = () => {
    if (busy) return;
    setCheckoutUnavailable(false);
    setPopupBlocked(false);
    onRequireAuth?.();
    onClose();
  };

  const startCheckout = (target: PaidTier) => {
    if (busy) return;
    if (!user) {
      startTrial();
      return;
    }
    setCheckoutUnavailable(false);
    setPopupBlocked(false);

    const base = getCheckoutUrlForTier(
      target,
      import.meta.env as unknown as Record<string, string | undefined>,
    );
    const url = buildCheckoutUrl(base ?? undefined, {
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

  // Disabled cards never reach here; Pro is the signup trial, paid tiers open
  // checkout and fall back to sign-up for guests.
  const runAction = (id: PlanTier) => {
    if (id === "pro_plus" || id === "ultra") startCheckout(id);
    else startTrial();
  };

  const statusLine = !user
    ? `New accounts get ${PRO_TRIAL_DAYS} days of Pro — all features, no card.`
    : tier === "pro"
      ? `You are on the Early Bird Pro trial · ${trialDays} day${trialDays === 1 ? "" : "s"} left.`
      : tier === "pro_plus"
        ? `You are on Pro Plus · ${PRO_PLUS_PDF_PARSE_LIMIT} PDF imports included.`
        : tier === "ultra"
          ? "You are on Ultra — every feature is unlocked."
          : "You are on Starter. Your data stays in this browser.";

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
      tabIndex={-1}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 overflow-y-auto bg-twilight-bg text-twilight-ink"
    >
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
        aria-label="Close upgrade dialog"
        className="absolute right-4 top-4 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border border-twilight-line bg-twilight-surface text-lg leading-none text-twilight-muted transition-colors hover:border-twilight-gold/50 hover:text-twilight-ink sm:right-6 sm:top-6"
      >
        ×
      </button>

      <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-14 sm:px-6 sm:pt-16">
        {!paymentWindowClosed && (
        <header className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-twilight-gold/40 bg-twilight-gold/10 px-3 py-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-twilight-gold">
            {copy.pill}
          </span>
          <h2
            id="paywall-title"
            className="mt-5 font-display text-3xl font-bold leading-tight tracking-tight text-twilight-ink sm:text-4xl"
          >
            {copy.title}
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-[13.5px] leading-6 text-twilight-body sm:text-sm">
            {copy.body}
          </p>
          <p className="mx-auto mt-3 max-w-2xl text-[12px] leading-5 text-twilight-muted">
            Early Bird Offer — every new account starts with {PRO_TRIAL_DAYS} days
            of Pro free, no card required.
          </p>
          <p className="mx-auto mt-3 max-w-2xl text-[12px] leading-5 text-twilight-faint">
            {statusLine}
          </p>

          {quota && quota.limit > 0 && (
            <div className="mx-auto mt-5 max-w-sm">
              <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wide text-twilight-muted">
                <span>PDF imports</span>
                <span className="font-mono text-twilight-ink">
                  {Math.min(quota.used, quota.limit)} / {quota.limit}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-twilight-sunken">
                <div
                  className="h-full rounded-full bg-twilight-gold"
                  style={{
                    width: `${Math.min(
                      100,
                      (quota.used / quota.limit) * 100,
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {checkoutUnavailable && (
            <p
              role="alert"
              className="mx-auto mt-5 max-w-xl rounded-sm border border-twilight-gold/30 bg-twilight-gold/10 px-3 py-2 text-[12px] leading-5 text-twilight-gold-hover"
            >
              {CHECKOUT_UNAVAILABLE}
            </p>
          )}
          {popupBlocked && (
            <p
              role="alert"
              className="mx-auto mt-3 max-w-xl rounded-sm border border-twilight-gold/30 bg-twilight-gold/10 px-3 py-2 text-[12px] leading-5 text-twilight-gold-hover"
            >
              {POPUP_BLOCKED}
            </p>
          )}
        </header>
        )}

        {paymentWindowClosed ? (
          <div className="mx-auto mt-2 max-w-6xl">
            <PaymentWindowNotice />
          </div>
        ) : (
          <>
            <div className="mt-10 border-t border-twilight-line/70" />
            <div className="mx-auto mt-10 max-w-6xl">
              <PricingPlansView
                tier={tier}
                highlightTier={highlightTier}
                trialDays={trialDays}
                busy={busy}
                onSelect={runAction}
              />
            </div>
          </>
        )}

        <div className="mt-10 flex justify-center">
          <button type="button" onClick={onClose} className="cbt-btn-secondary">
            Maybe later
          </button>
        </div>
      </div>
    </div>
  );
}
