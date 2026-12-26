import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { FEATURED_PAPER } from "../lib/papers";
import { HOSTED_BANK, type HostedBankEntry } from "../lib/hostedBank";
import { listAttemptRecords } from "../lib/attempts";
import { enterFullscreen } from "../lib/fullscreen";
import { listTestAttempts, type TestAttempt } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";

function cloudMatches(attempt: TestAttempt, entry: HostedBankEntry): boolean {
  const payload = attempt.responses_json;
  const id = payload && !Array.isArray(payload) && typeof payload === "object"
    ? (payload as { testId?: unknown }).testId : undefined;
  return id === entry.paperId || attempt.test_title === entry.title ||
    (entry.paperId === FEATURED_PAPER.paperId && attempt.test_title === FEATURED_PAPER.title);
}

function HostedCard({ entry, cloud, localAttemptId }: { entry: HostedBankEntry; cloud: TestAttempt[]; localAttemptId?: string }) {
  const navigate = useNavigate();
  const remote = cloud.find((attempt) => cloudMatches(attempt, entry));
  const analysisId = localAttemptId ?? remote?.id;
  return (
    <article className="glass-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="min-w-0">
      <h2 className="text-base font-semibold">{entry.title}</h2>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-twilight-muted">
        <span>{entry.questionCount} questions</span>
        <span>{entry.durationMinutes} min</span>
        <span>{entry.maxMarks} marks</span>
        {entry.sourceUrl && <a className="underline underline-offset-2" href={entry.sourceUrl}
          target="_blank" rel="noopener noreferrer">Original paper</a>}
      </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        {analysisId ? (
          <>
            <span className="text-sm text-twilight-muted">Attempted</span>
            <button type="button" className="cbt-btn-secondary"
              onClick={() => navigate(`/analysis/${analysisId}`)}>View Analysis</button>
          </>
        ) : (
          <button type="button" className="cbt-btn-primary" onClick={() => {
            void enterFullscreen();
            navigate(`/test/${entry.paperId}?fresh=1`);
          }}>Start Test →</button>
        )}
      </div>
    </article>
  );
}

const PAGE_SIZE = 24;
const SORTED_HOSTED_BANK = [...HOSTED_BANK].sort((a, b) => b.year - a.year || b.paperId.localeCompare(a.paperId));

export default function PyqBank() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [cloud, setCloud] = useState<TestAttempt[]>([]);
  const [year, setYear] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [cloudError, setCloudError] = useState(false);
  const [cloudRetry, setCloudRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setCloud([]);
    setCloudError(false);
    if (user?.id) {
      listTestAttempts(user.id).then((rows) => { if (active) setCloud(rows); }).catch(() => { if (active) setCloudError(true); });
    }
    return () => { active = false; };
  }, [user?.id, cloudRetry]);
  const years = useMemo(() => [...new Set([
    ...HOSTED_BANK.map((e) => e.year),
  ])].sort((a, b) => b - a), []);
  const hosted = useMemo(() => {
    const query = search.trim().toLowerCase();
    return SORTED_HOSTED_BANK.filter((entry) =>
      (year === "all" || String(entry.year) === year) &&
      entry.title.toLowerCase().includes(query),
    );
  }, [search, year]);
  const pages = Math.ceil(hosted.length / PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(0, pages - 1));
  const latestLocalAttempts = new Map<string, string>();
  for (const attempt of listAttemptRecords()) {
    if (!latestLocalAttempts.has(attempt.testId)) latestLocalAttempts.set(attempt.testId, attempt.attemptId);
  }
  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1200px] px-5 py-8">
        <p className="text-sm font-semibold text-twilight-gold">PYQ bank</p>
        <h1 className="mt-2 font-display text-2xl font-semibold sm:text-3xl">JEE Main previous year papers</h1>
        <p className="mt-2 text-sm text-twilight-muted">
          Practice available NTA-pattern computer-based tests.
        </p>
        {cloudError && <div role="alert" className="mt-4 rounded-lg border border-twilight-edge bg-twilight-surface p-4 text-sm">
          <p>Cloud attempt history could not be loaded. Some attempted papers may not be marked as attempted.</p>
          <button type="button" className="cbt-btn-secondary mt-3" onClick={() => setCloudRetry((value) => value + 1)}>Retry loading history</button>
        </div>}
        <div className="mt-5 flex flex-wrap gap-3">
          <input aria-label="Search papers" placeholder="Search by date or shift"
            value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            className="min-h-11 w-full rounded-lg border border-twilight-line bg-twilight-sunken px-3 py-2 text-sm sm:w-72" />
          <select aria-label="Filter by year" value={year}
            onChange={(e) => { setYear(e.target.value); setPage(0); }}
            className="rounded-lg border border-twilight-line bg-twilight-sunken px-3 py-2 text-sm">
            <option value="all">All years</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button type="button" className="cbt-btn-secondary" onClick={() => navigate("/upload-pdf")}>
            PDF to CBT
          </button>
        </div>
        <p className="mt-5 text-sm text-twilight-muted" aria-live="polite">{hosted.length} {hosted.length === 1 ? "paper" : "papers"}</p>
        {hosted.length > 0 && <section className="mt-4 space-y-2" aria-label="Runnable papers">
          {hosted.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
            .map((entry) => <HostedCard key={entry.paperId} entry={entry} cloud={cloud} localAttemptId={latestLocalAttempts.get(entry.paperId)} />)}
        </section>}
        <section className="mt-9" aria-label="Paper pages">
          {hosted.length === 0 && <div className="glass-card p-5"><p>No runnable papers match your search.</p><button type="button" className="cbt-btn-secondary mt-3" onClick={() => { setSearch(""); setYear("all"); setPage(0); }}>Clear filters</button></div>}
          {pages > 1 && <div className="mt-5 flex items-center gap-3">
            <button type="button" className="cbt-btn-secondary" disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}>Previous</button>
            <span className="text-sm">Page {currentPage + 1} of {pages}</span>
            <button type="button" className="cbt-btn-secondary" disabled={currentPage + 1 >= pages}
              onClick={() => setPage(currentPage + 1)}>Next</button>
          </div>}
        </section>
      </main>
    </div>
  );
}
