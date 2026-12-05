import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { FEATURED_PAPER } from "../lib/papers";
import { latestAttemptForTest } from "../lib/attempts";
import { enterFullscreen } from "../lib/fullscreen";
import { listTestAttempts, type TestAttempt } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";

/** Cloud attempts carry the local test id inside responses_json. */
function cloudAttemptTestId(attempt: TestAttempt): string | undefined {
  const payload = attempt.responses_json as
    | { testId?: unknown }
    | unknown[]
    | null;
  if (payload && !Array.isArray(payload) && typeof payload === "object") {
    return typeof payload.testId === "string" ? payload.testId : undefined;
  }
  return undefined;
}

function cloudAttemptMatches(attempt: TestAttempt, testId: string): boolean {
  return (
    cloudAttemptTestId(attempt) === testId ||
    attempt.test_title === FEATURED_PAPER.title
  );
}

export default function PyqBank() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const latestAttempt = latestAttemptForTest(FEATURED_PAPER.paperId);
  const [cloudAttemptId, setCloudAttemptId] = useState<string | null>(null);

  // Cloud-synced attempts are another source of truth for Pro users.
  useEffect(() => {
    if (!user?.id) {
      setCloudAttemptId(null);
      return;
    }

    let active = true;
    listTestAttempts(user.id)
      .then((attempts) => {
        if (!active) return;
        const match = attempts.find((attempt) =>
          cloudAttemptMatches(attempt, FEATURED_PAPER.paperId),
        );
        setCloudAttemptId(match?.id ?? null);
      })
      .catch(() => {
        // Offline/RLS: the local attempt history still drives the freeze.
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  const attempted = Boolean(latestAttempt) || Boolean(cloudAttemptId);
  const analysisAttemptId = latestAttempt?.attemptId ?? cloudAttemptId;

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main className="mx-auto w-full max-w-[1200px] px-5 py-12">
        <p className="text-[9.5px] font-medium uppercase tracking-[0.4em] text-twilight-gold/80">
          PYQ Bank
        </p>
        <h1 className="mt-4 max-w-2xl font-display text-[34px] font-light leading-[1.1] tracking-[-0.03em] sm:text-[44px]">
          Previous year papers, inside the real exam shell.
        </h1>
        <p className="mt-4 max-w-xl text-[13px] leading-7 text-twilight-muted">
          Pick a previous year paper and practice under real JEE Main exam
          conditions.
        </p>

        <div className="mt-10 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <article className="glass-card p-6">
            <div>
              <h2 className="text-[17px] font-medium leading-6 text-twilight-ink">
                {FEATURED_PAPER.title}
              </h2>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Questions", value: FEATURED_PAPER.questionCount },
                {
                  label: "Duration",
                  value: `${FEATURED_PAPER.durationMinutes} min`,
                },
                { label: "Sections", value: FEATURED_PAPER.sections.length },
                { label: "Maximum marks", value: FEATURED_PAPER.maxMarks },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg border border-twilight-line bg-twilight-sunken px-3 py-2.5"
                >
                  <p className="text-[8.5px] uppercase tracking-[0.22em] text-twilight-muted/70">
                    {item.label}
                  </p>
                  <p className="mt-1 font-mono text-[13px] text-twilight-ink">
                    {item.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap gap-1.5">
              {FEATURED_PAPER.sections.map((section) => (
                <span
                  key={section}
                  className="rounded-full border border-twilight-line px-2.5 py-1 text-[9.5px] uppercase tracking-[0.12em] text-twilight-muted"
                >
                  {section}
                </span>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-twilight-line pt-5">
              {attempted ? (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="cbt-btn-secondary cursor-not-allowed opacity-60"
                >
                  <span aria-hidden className="mr-1.5">
                    ✓
                  </span>
                  Attempted
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void enterFullscreen();
                    navigate(`/test/${FEATURED_PAPER.paperId}?fresh=1`);
                  }}
                  className="cbt-btn-primary"
                >
                  Start Test →
                </button>
              )}
              {analysisAttemptId && (
                <button
                  type="button"
                  onClick={() => navigate(`/analysis/${analysisAttemptId}`)}
                  className="cbt-btn-secondary"
                >
                  View Analysis
                </button>
              )}
            </div>
          </article>

          <aside>
            <div className="glass-card p-7">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.26em] text-twilight-gold/80">
                Want your own paper?
              </h3>
              <p className="mt-3 text-[13px] leading-6 text-twilight-muted">
                Upload any coaching test PDF and turn it into a timed JEE Main
                mock test.
              </p>
              <button
                type="button"
                onClick={() => navigate("/upload-pdf")}
                className="cbt-btn-primary mt-5 w-full"
              >
                PDF to CBT
              </button>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
