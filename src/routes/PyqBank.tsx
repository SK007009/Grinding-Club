import { useNavigate } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { FEATURED_PAPER } from "../lib/papers";
import { latestAttemptForTest } from "../lib/attempts";

export default function PyqBank() {
  const navigate = useNavigate();
  const latestAttempt = latestAttemptForTest(FEATURED_PAPER.paperId);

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
          Chunked archives stream from the CDN, never from Supabase. Pick a paper
          and rehearse the full NTA interface as a guest or signed in.
        </p>

        <div className="mt-10 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <article className="glass-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[9px] font-medium uppercase tracking-[0.3em] text-twilight-gold/70">
                  JEE Main · 2026 · 2nd April Shift 1
                </p>
                <h2 className="mt-2 text-[17px] font-medium leading-6 text-twilight-ink">
                  {FEATURED_PAPER.title}
                </h2>
              </div>
              <span className="rounded-full border border-twilight-line px-2.5 py-1 text-[9px] uppercase tracking-[0.2em] text-twilight-muted">
                Actual paper · Free · Guest OK
              </span>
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
              <button
                type="button"
                onClick={() => navigate(`/test/${FEATURED_PAPER.paperId}?fresh=1`)}
                className="cbt-btn-primary"
              >
                Start Test →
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
              <button
                type="button"
                onClick={() => navigate("/upload-pdf")}
                className="cbt-btn-secondary"
              >
                Build from a PDF instead
              </button>
              <span className="text-[10.5px] text-twilight-muted/70">
                No sign-in required for PYQ mocks
              </span>
            </div>
          </article>

          <aside className="space-y-4">
            <div className="glass-card p-5">
              <h3 className="text-[9.5px] font-semibold uppercase tracking-[0.26em] text-twilight-gold/80">
                Archive pipeline
              </h3>
              <ul className="mt-3 space-y-2 text-[11.5px] leading-5 text-twilight-muted">
                <li>· Static JSON chunks on Cloudflare R2</li>
                <li>· Immutable edge caching, zero DB reads</li>
                <li>· One chunk per subject section</li>
                <li>· New sessions appear via manifest</li>
              </ul>
            </div>
            <div className="glass-card p-5">
              <h3 className="text-[9.5px] font-semibold uppercase tracking-[0.26em] text-twilight-gold/80">
                Want your own paper?
              </h3>
              <p className="mt-2 text-[11.5px] leading-5 text-twilight-muted">
                Convert a coaching PDF into a timed CBT with the vision extractor.
              </p>
              <button
                type="button"
                onClick={() => navigate("/upload-pdf")}
                className="cbt-btn-secondary mt-3 w-full"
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
