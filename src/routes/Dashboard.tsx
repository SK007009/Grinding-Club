import { useNavigate } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { useAuth } from "../context/AuthContext";
import { SAMPLE_PAPER } from "../lib/pyq";
import { quotaFromProfile } from "../lib/supabase";
import { latestAttemptForTest, latestAttemptRecord } from "../lib/attempts";
import { enterFullscreen } from "../lib/fullscreen";

export default function Dashboard() {
  const navigate = useNavigate();
  const { user, profile, loading, openAuthModal } = useAuth();

  const displayName =
    profile?.full_name?.trim() || user?.email?.split("@")[0] || "Guest Aspirant";
  const quota = profile ? quotaFromProfile(profile) : null;
  const isPro = profile?.plan_tier === "pro";
  const latestAttempt = latestAttemptForTest(SAMPLE_PAPER.paperId);
  const latestAnyAttempt = latestAttemptRecord();

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main className="mx-auto w-full max-w-[1200px] space-y-4 px-5 py-10">
        <section className="glass-card p-6">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-medium text-twilight-gold">
              Welcome{loading ? "" : `, ${displayName}`}
            </p>
            {isPro && (
              <span className="rounded-full bg-twilight-gold px-2 py-0.5 text-[8.5px] font-bold uppercase tracking-wide text-twilight-bg">
                Pro
              </span>
            )}
          </div>
          <h1 className="mt-2 font-display text-2xl font-semibold leading-tight sm:text-3xl">
            Your practice
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-twilight-muted">
            Choose a paper, create a test from a PDF, or review your recent attempts.
          </p>
          <button type="button" onClick={() => navigate(latestAnyAttempt ? `/analysis/${latestAnyAttempt.attemptId}` : "/pyqs")}
            className="cbt-btn-primary mt-5 min-h-11">
            {latestAnyAttempt ? "Review latest attempt" : "Browse PYQ papers"}
          </button>

          {!user && !loading && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-twilight-line bg-twilight-sunken px-4 py-3">
              <p className="min-w-0 flex-1 text-[11.5px] leading-5 text-twilight-muted">
                <strong className="text-twilight-ink">
                  Practising as Guest Aspirant.
                </strong>{" "}
                Sign in to save attempts, sync devices and unlock Pro analytics.
              </p>
              <button
                type="button"
                onClick={() => openAuthModal("signin")}
                className="cbt-btn-primary px-3 py-1.5 text-[11.5px]"
              >
                Sign In / Sign Up
              </button>
            </div>
          )}
        </section>

        <div className="grid gap-4 md:grid-cols-2">
          <article className="glass-card flex flex-col p-6">
            <p className="text-[9px] font-medium uppercase tracking-[0.3em] text-twilight-gold/70">
              Sample test
            </p>
            <h2 className="mt-2 text-[16px] font-medium leading-6 text-twilight-ink">
              {SAMPLE_PAPER.title}
            </h2>
            <p className="mt-1.5 text-[11.5px] leading-6 text-twilight-muted">
              {SAMPLE_PAPER.questions.length} questions ·{" "}
              {Math.round(SAMPLE_PAPER.durationMinutes / 60)} hours · NTA marking
              +4 / −1 · Physics, Chemistry, Mathematics
            </p>

            <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-twilight-line pt-5">
              <button
                type="button"
                onClick={() => {
                  void enterFullscreen();
                  navigate(`/test/${SAMPLE_PAPER.paperId}?fresh=1`);
                }}
                className="cbt-btn-primary"
              >
                Start Test
              </button>
              {latestAttempt && (
                <button
                  type="button"
                  onClick={() => navigate(`/analysis/${latestAttempt.attemptId}`)}
                  className="cbt-btn-secondary"
                >
                  View Analysis
                </button>
              )}
              <span className="text-[10.5px] text-twilight-muted/70">
                Guest access enabled
              </span>
            </div>
          </article>

          <article className="glass-card flex flex-col p-6">
            <p className="text-[9px] font-medium uppercase tracking-[0.3em] text-twilight-gold/70">
              Custom Test · PDF
            </p>
            <h2 className="mt-2 text-[16px] font-medium leading-6 text-twilight-ink">
              Generate a mock from any question paper
            </h2>
            <p className="mt-1.5 text-[11.5px] leading-6 text-twilight-muted">
              Upload a PDF, let vision AI extract the questions, then fix LaTeX,
              crop diagrams and launch the CBT. Requires sign-in so the server can
              enforce your PDF quota.
            </p>
            <p className="mt-3 text-[11px] text-twilight-muted">
              PDF imports:{" "}
              <strong className="font-mono text-twilight-gold">
                {quota ? `${quota.used} / ${quota.limit}` : "sign in to view"}
              </strong>
              {isPro ? " · Pro unlimited" : ""}
            </p>

            <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-twilight-line pt-5">
              <button
                type="button"
                onClick={() =>
                  user ? navigate("/upload-pdf") : openAuthModal("signup")
                }
                className="cbt-btn-secondary"
              >
                {user ? "Open PDF Generator" : "Sign in to Generate"}
              </button>
              {!user && (
                <span className="text-[10.5px] text-twilight-muted/70">
                  Free accounts include 3 imports
                </span>
              )}
            </div>
          </article>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <button
            type="button"
            onClick={() => navigate("/pyqs")}
            className="glass-card group flex items-center justify-between p-5 text-left transition-colors hover:border-twilight-gold/35"
          >
            <div>
              <p className="text-[9px] uppercase tracking-[0.28em] text-twilight-gold/70">
              Practice
              </p>
              <p className="mt-1 text-[13px] text-twilight-ink">PYQ Bank</p>
            </div>
            <span className="text-twilight-gold transition-transform group-hover:translate-x-1">
              →
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              navigate(
                latestAnyAttempt
                  ? `/analysis/${latestAnyAttempt.attemptId}`
                  : "/analytics",
              )
            }
            className="glass-card group flex items-center justify-between p-5 text-left transition-colors hover:border-twilight-gold/35"
          >
            <div>
              <p className="text-[9px] uppercase tracking-[0.28em] text-twilight-gold/70">
                Review
              </p>
              <p className="mt-1 text-[13px] text-twilight-ink">
                {latestAnyAttempt ? "View Analysis" : "Analytics & solutions"}
              </p>
            </div>
            <span className="text-twilight-gold transition-transform group-hover:translate-x-1">
              →
            </span>
          </button>
        </div>
      </main>
    </div>
  );
}
