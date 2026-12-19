import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { FEATURED_PAPER } from "../lib/papers";
import { HOSTED_BANK, type HostedBankEntry } from "../lib/hostedBank";
import { latestAttemptForTest } from "../lib/attempts";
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

function HostedCard({ entry, cloud }: { entry: HostedBankEntry; cloud: TestAttempt[] }) {
  const navigate = useNavigate();
  const local = latestAttemptForTest(entry.paperId);
  const remote = cloud.find((attempt) => cloudMatches(attempt, entry));
  const analysisId = local?.attemptId ?? remote?.id;
  return (
    <article className="glass-card p-6">
      <p className="text-[10px] uppercase tracking-widest text-twilight-gold">CBT available</p>
      <h2 className="mt-2 text-[17px] font-medium">{entry.title}</h2>
      {entry.sourceAttribution && <p className="mt-2 text-xs text-twilight-muted">
        {entry.sourceAttribution} {entry.sourceUrl && <a className="underline" href={entry.sourceUrl}
          target="_blank" rel="noopener noreferrer">Original paper</a>}
      </p>}
      <div className="mt-4 flex flex-wrap gap-3 text-[13px] text-twilight-muted">
        <span>{entry.questionCount} questions</span>
        <span>{entry.durationMinutes} min</span>
        <span>{entry.maxMarks} marks</span>
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        {analysisId ? (
          <>
            <button type="button" disabled className="cbt-btn-secondary opacity-60">Attempted</button>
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

export default function PyqBank() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [cloud, setCloud] = useState<TestAttempt[]>([]);
  const [year, setYear] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    let active = true;
    setCloud([]);
    if (user?.id) {
      listTestAttempts(user.id).then((rows) => { if (active) setCloud(rows); }).catch(() => {});
    }
    return () => { active = false; };
  }, [user?.id]);
  const years = useMemo(() => [...new Set([
    ...HOSTED_BANK.map((e) => e.year),
  ])].sort((a, b) => b - a), []);
  const matches = (title: string, entryYear: number) =>
    (year === "all" || String(entryYear) === year) &&
    title.toLowerCase().includes(search.trim().toLowerCase());
  const hosted = HOSTED_BANK.filter((e) => matches(e.title, e.year))
    .sort((a, b) => b.year - a.year || b.paperId.localeCompare(a.paperId));
  const pages = Math.ceil(hosted.length / PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(0, pages - 1));
  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />
      <main className="mx-auto w-full max-w-[1200px] px-5 py-12">
        <p className="text-[10px] uppercase tracking-[0.4em] text-twilight-gold">PYQ Bank</p>
        <h1 className="mt-4 font-display text-[34px] font-light sm:text-[44px]">JEE Main previous year papers</h1>
        <p className="mt-3 text-[13px] text-twilight-muted">
          Practice available NTA-pattern computer-based tests.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <input aria-label="Search papers" placeholder="Search date, shift or subject"
            value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            className="rounded-lg border border-twilight-line bg-twilight-sunken px-3 py-2 text-sm" />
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
        {hosted.length > 0 && <section className="mt-8 space-y-3" aria-label="Runnable papers">
          {hosted.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
            .map((entry) => <HostedCard key={entry.paperId} entry={entry} cloud={cloud} />)}
        </section>}
        <section className="mt-9" aria-label="Paper pages">
          {hosted.length === 0 && <p>No runnable papers match your search.</p>}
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
