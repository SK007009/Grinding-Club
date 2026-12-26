import { Link } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { PricingPlansView } from "../components/paywall/PricingPlansView";
import { PaymentWindowNotice } from "../components/paywall/PaymentWindowNotice";
import { usePaywall } from "../components/paywall/PaywallProvider";
import { useAuth } from "../context/AuthContext";
import { LEGAL_CONFIG } from "../lib/legalConfig";
import { isPaymentWindowClosed } from "../lib/paymentWindow";
import {
  PRO_TRIAL_DAYS,
  resolveEffectiveTier,
  trialDaysRemaining,
  type PlanTier,
} from "../lib/supabase";

/**
 * Public four-tier pricing page. Reviewers and visitors can read every INR
 * price without signing in; the card actions reuse the app paywall flow.
 */
export default function PricingPage() {
  const { profile } = useAuth();
  const { showPaywall } = usePaywall();
  const tier = resolveEffectiveTier(profile);
  const trialDays = trialDaysRemaining(profile);
  const paymentWindowClosed = isPaymentWindowClosed();

  const onSelect = (id: PlanTier) => {
    if (id === "starter" || id === tier) return;
    showPaywall("pricing");
  };

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl px-5 py-12">
        {paymentWindowClosed ? (
          <div className="mt-2">
            <h1 className="sr-only">Plans &amp; Pricing</h1>
            <PaymentWindowNotice />
          </div>
        ) : (
          <>
            <header className="mx-auto max-w-3xl text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-twilight-gold/40 bg-twilight-gold/10 px-3 py-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-twilight-gold">
                Early Bird Offer
              </span>
              <h1 className="mt-5 font-display text-3xl font-bold leading-tight tracking-tight text-twilight-ink sm:text-4xl">
                Plans &amp; Pricing
              </h1>
              <p className="mx-auto mt-4 max-w-2xl text-[13.5px] leading-6 text-twilight-body">
                Practice a growing JEE Main PYQ archive in the NTA CBT shell, then
                turn your own question papers into mocks with the PDF-to-CBT engine.
                Every new account starts with {PRO_TRIAL_DAYS} days of Pro free — no
                card required.
              </p>
              <p className="mx-auto mt-3 max-w-2xl text-[12px] leading-5 text-twilight-muted">
                All prices are in Indian Rupees (INR). Plans are one-time validity
                passes, not auto-renewing subscriptions.
              </p>
            </header>

            <div className="mt-10 border-t border-twilight-line/70" />

            <div className="mt-10">
              <PricingPlansView
                tier={tier}
                highlightTier="pro_plus"
                trialDays={trialDays}
                onSelect={onSelect}
              />
            </div>

            <p className="mx-auto mt-10 max-w-3xl text-center text-[12px] leading-6 text-twilight-muted">
              Need help with a payment? Read the{" "}
              <Link
                to="/refund-policy"
                className="text-twilight-gold hover:underline"
              >
                refund policy
              </Link>{" "}
              or email{" "}
              <a
                href={`mailto:${LEGAL_CONFIG.supportEmail}`}
                className="text-twilight-gold hover:underline"
              >
                {LEGAL_CONFIG.supportEmail}
              </a>
              .
            </p>
          </>
        )}
      </main>
    </div>
  );
}
