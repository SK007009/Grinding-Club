import { Navigate, useNavigate } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { useAuth } from "../context/AuthContext";
import { SAMPLE_PAPER } from "../lib/pyq";
import { latestAttemptRecord } from "../lib/attempts";
import { enterFullscreen } from "../lib/fullscreen";

export default function Analytics() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const latestAttempt = latestAttemptRecord();

  // A completed attempt already has a full analysis dashboard.
  if (latestAttempt) {
    return <Navigate to={`/analysis/${latestAttempt.attemptId}`} replace />;
  }

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main className="mx-auto flex w-full max-w-[1000px] flex-col items-start px-5 py-16">
        <p className="text-[9.5px] font-medium uppercase tracking-[0.4em] text-twilight-gold/80">
          Analytics
        </p>
        <h1 className="mt-4 max-w-xl font-display text-[34px] font-light leading-[1.1] tracking-[-0.03em] sm:text-[44px]">
          Your attempts, mapped question by question.
        </h1>
        <p className="mt-4 max-w-lg text-[13px] leading-7 text-twilight-muted">
          Score, accuracy, subject breakdown, a time-per-question heatmap and full
          solutions. Finish a mock and this page opens its analysis automatically.
        </p>

        <div className="glass-card mt-10 w-full p-8 text-center">
          <span
            aria-hidden
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-twilight-line text-twilight-gold"
          >
            ◔
          </span>
          <h2 className="mt-4 text-[15px] font-medium text-twilight-ink">
            No submitted mock yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-[12px] leading-6 text-twilight-muted">
            Start the sample PYQ paper, submit it, and the full analysis dashboard
            appears here. Signed-in students keep their attempt history; guests can
            still review the result of the current session.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                void enterFullscreen();
                navigate(`/test/${SAMPLE_PAPER.paperId}?fresh=1`);
              }}
              className="cbt-btn-primary"
            >
              Take the sample test
            </button>
            <button
              type="button"
              onClick={() => navigate("/pyqs")}
              className="cbt-btn-secondary"
            >
              Browse PYQ bank
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => openAuthModal("signin")}
                className="cbt-btn-secondary"
              >
                Sign in to save attempts
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
