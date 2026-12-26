import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  canUseCloudSync,
  PaywallError,
  quotaFromProfile,
  quotaRemaining,
  resolveEffectiveTier,
  saveTestAttempt,
  trialDaysRemaining,
  type NewTestAttempt,
  type PlanTier,
} from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { usePaywall } from "../paywall/PaywallProvider";
import { FREE_PRO_UNTIL_LABEL, isPaymentWindowClosed } from "../../lib/paymentWindow";

interface AccountQuotaCardProps {
  attempt: NewTestAttempt;
}

const TIER_LABEL: Record<PlanTier, string> = {
  starter: "Starter",
  pro: "Pro Trial",
  pro_plus: "Pro Plus",
  ultra: "Ultra",
};

function tierSummary(
  tier: PlanTier,
  trialDays: number,
  hasUser: boolean,
): string {
  if (!hasUser) return "Guest · attempts stay in this browser";
  if (tier === "pro") {
    if (isPaymentWindowClosed()) return `Pro · free until ${FREE_PRO_UNTIL_LABEL}`;
    return `Pro Trial · ${trialDays} day${trialDays === 1 ? "" : "s"} left`;
  }
  if (tier === "pro_plus") return "Pro Plus · 30 PDF imports";
  if (tier === "ultra") return "Ultra · unlimited PDFs, cloud sync on";
  return "Starter · attempts stay in this browser";
}

/**
 * Account, quota and cloud sync. Cloud sync here is one of the paywall
 * triggers; PDF quota is enforced by the server from `/upload-pdf`.
 */
export function AccountQuotaCard({ attempt }: AccountQuotaCardProps) {
  const navigate = useNavigate();
  const { showPaywall } = usePaywall();
  const { user, profile, loading, signOut, openAuthModal } = useAuth();

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const quota = profile ? quotaFromProfile(profile) : null;
  const tier = resolveEffectiveTier(profile);
  const isPaid = tier !== "starter";
  const cloudSync = canUseCloudSync(profile);
  const trialDays = trialDaysRemaining(profile);
  const remaining = quota ? quotaRemaining(quota) : null;
  const usedPercent = !quota
    ? 0
    : tier === "ultra"
      ? 100
      : quota.limit > 0
        ? Math.min(100, (quota.used / quota.limit) * 100)
        : 100;

  const handleSignOut = async () => {
    setBusy(true);
    setStatus(null);
    setError(null);
    try {
      await signOut();
      setStatus("Signed out.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-out failed.");
    } finally {
      setBusy(false);
    }
  };

  const syncAttempt = async () => {
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      await saveTestAttempt(attempt, profile);
      setStatus("Attempt saved to the cloud — available on every device.");
    } catch (err) {
      if (err instanceof PaywallError) {
        showPaywall(err.reason, err.quota);
        return;
      }
      setError(err instanceof Error ? err.message : "Cloud sync failed.");
    } finally {
      setBusy(false);
    }
  };

  const quotaLine = !quota
    ? "—"
    : tier === "ultra"
      ? `${quota.used} used · unlimited`
      : `${remaining ?? 0} of ${quota.limit} left`;

  const quotaNote = !user
    ? "Sign in to check your PDF quota."
    : tier === "ultra"
      ? "Unlimited imports · saved in the cloud"
      : tier === "pro"
        ? isPaymentWindowClosed() ? `Cloud sync on · free until ${FREE_PRO_UNTIL_LABEL}` : "Saved in the cloud · reverts to Starter after the trial"
        : tier === "pro_plus"
          ? "Saved in the cloud · 30 imports a cycle"
          : quota?.allowed
            ? "Quota available · imports saved to this browser"
            : "Free limit reached — upgrade for more imports";

  return (
    <section className="rounded-sm border border-twilight-line bg-twilight-surface shadow-cbt">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-twilight-line px-4 py-2.5">
        <h2 className="text-[12px] font-bold uppercase tracking-wide text-twilight-gold">
          Account &amp; Cloud
        </h2>
        <span
          className={`rounded-[2px] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
            isPaid
              ? "bg-twilight-gold text-twilight-bg"
              : "bg-twilight-sunken text-twilight-muted"
          }`}
        >
          {tier === "pro" && isPaymentWindowClosed() ? "Pro" : TIER_LABEL[tier]}
        </span>
      </div>

      <div className="grid gap-4 px-4 py-3 md:grid-cols-2">
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-twilight-faint">
            Account
          </p>

          {loading ? (
            <p className="mt-2 text-[12px] text-twilight-muted">Checking session…</p>
          ) : user ? (
            <div className="mt-1.5">
              <p className="truncate text-[12.5px] font-semibold text-twilight-ink">
                {profile?.full_name?.trim() ||
                  user.email?.split("@")[0] ||
                  "Student"}
              </p>
              <p className="truncate text-[11px] text-twilight-muted">
                {user.email}
              </p>
              <p className="mt-0.5 text-[11px] text-twilight-muted">
                {tierSummary(tier, trialDays, true)}
              </p>
              {!isPaid && (
                <button
                  type="button"
                  onClick={() => showPaywall("pricing")}
                  className="mt-2 rounded-sm border border-twilight-gold/40 px-2 py-1 text-[11px] font-semibold text-twilight-gold hover:bg-twilight-gold/10"
                >
                  Upgrade plan
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                disabled={busy}
                className="mt-2 ml-2 text-[11.5px] font-medium text-twilight-gold underline-offset-2 hover:underline disabled:opacity-50"
              >
                Logout
              </button>
            </div>
          ) : (
            <div className="mt-1.5">
              <p className="text-[11.5px] leading-4 text-twilight-muted">
                You&apos;re taking this test as <strong>Guest Aspirant</strong>.
                Sign in to save attempts and sync devices.
              </p>
              <button
                type="button"
                onClick={() => openAuthModal("signin")}
                className="cbt-btn-primary mt-2 px-3 py-1.5 text-[12px]"
              >
                Sign In / Sign Up
              </button>
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between">
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-twilight-faint">
              PDF imports
            </p>
            <p className="font-mono text-[11px] text-twilight-muted">
              {quotaLine}
            </p>
          </div>

          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-twilight-sunken">
            <div
              className={`h-full rounded-full ${
                quota?.allowed === false
                  ? "bg-state-not-answered"
                  : "bg-state-answered"
              }`}
              style={{ width: `${usedPercent}%` }}
            />
          </div>
          <p className="mt-1 text-[10.5px] text-twilight-muted">{quotaNote}</p>

          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigate("/upload-pdf")}
              disabled={busy}
              className="cbt-btn-secondary px-3 py-1.5 text-[12px]"
            >
              Generate from PDF
            </button>
            <button
              type="button"
              onClick={syncAttempt}
              disabled={busy}
              className={
                cloudSync
                  ? "cbt-btn-primary px-3 py-1.5 text-[12px]"
                  : "cbt-btn-mark px-3 py-1.5 text-[12px]"
              }
            >
              {cloudSync ? "Sync this attempt" : "Enable cloud sync"}
            </button>
          </div>

          {status && (
            <p className="mt-2 text-[11.5px] text-twilight-body">{status}</p>
          )}
          {error && (
            <p className="mt-2 text-[11.5px] text-state-not-answered">{error}</p>
          )}
        </div>
      </div>
    </section>
  );
}
