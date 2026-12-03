import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  PaywallError,
  quotaFromProfile,
  saveTestAttempt,
  type NewTestAttempt,
} from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { usePaywall } from "../paywall/PaywallProvider";

interface AccountQuotaCardProps {
  attempt: NewTestAttempt;
}

/**
 * Account, quota and Pro cloud sync. Cloud sync here is one of the paywall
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
  const isPro = profile?.plan_tier === "pro";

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

  return (
    <section className="rounded-sm border border-[rgba(216,181,134,0.16)] bg-[#121C29] shadow-cbt">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(216,181,134,0.16)] px-4 py-2.5">
        <h2 className="text-[12px] font-bold uppercase tracking-wide text-[#D8B586]">
          Account &amp; Cloud
        </h2>
        <span
          className={`rounded-[2px] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
            isPro ? "bg-[#D8B586] text-[#3a2606]" : "bg-white/10 text-[#C3CBD6]"
          }`}
        >
          {isPro ? "Pro" : "Free"}
        </span>
      </div>

      <div className="grid gap-4 px-4 py-3 md:grid-cols-2">
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#7F8B9B]">
            Account
          </p>

          {loading ? (
            <p className="mt-2 text-[12px] text-[#7F8B9B]">Checking session…</p>
          ) : user ? (
            <div className="mt-1.5">
              <p className="truncate text-[12.5px] font-semibold text-[#F4F2EE]">
                {profile?.full_name?.trim() || "Student"}
              </p>
              <p className="truncate text-[11px] text-[#9CA8B8]">{user.email}</p>
              <p className="mt-0.5 text-[11px] text-[#9CA8B8]">
                {isPro
                  ? "Pro · unlimited PDFs, cloud sync on"
                  : "Free · attempts stay in this browser"}
              </p>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={busy}
                className="mt-2 text-[11.5px] font-medium text-twilight-gold underline-offset-2 hover:underline disabled:opacity-50"
              >
                Logout
              </button>
            </div>
          ) : (
            <div className="mt-1.5">
              <p className="text-[11.5px] leading-4 text-[#9CA8B8]">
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
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#7F8B9B]">
              PDF imports
            </p>
            <p className="font-mono text-[11px] text-[#9CA8B8]">
              {!quota
                ? "—"
                : isPro
                  ? `${quota.used} used · unlimited`
                  : `${quota.used} / ${quota.limit}`}
            </p>
          </div>

          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full ${
                quota?.allowed === false
                  ? "bg-state-not-answered"
                  : "bg-state-answered"
              }`}
              style={{
                width: quota
                  ? `${Math.min(
                      100,
                      isPro
                        ? 20
                        : quota.limit === 0
                          ? 100
                          : (quota.used / quota.limit) * 100,
                    )}%`
                  : "0%",
              }}
            />
          </div>
          <p className="mt-1 text-[10.5px] text-[#9CA8B8]">
            {!user
              ? "Sign in to check your PDF quota."
              : quota?.allowed
                ? "Quota available · imports saved to this browser"
                : "Free limit reached — upgrade for unlimited imports"}
          </p>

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
                isPro
                  ? "cbt-btn-primary px-3 py-1.5 text-[12px]"
                  : "cbt-btn-mark px-3 py-1.5 text-[12px]"
              }
            >
              {isPro ? "Sync this attempt" : "Enable cloud sync"}
            </button>
          </div>

          {status && <p className="mt-2 text-[11.5px] text-[#C3CBD6]">{status}</p>}
          {error && (
            <p className="mt-2 text-[11.5px] text-state-not-answered">{error}</p>
          )}
        </div>
      </div>
    </section>
  );
}
