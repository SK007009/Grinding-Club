import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { PanelSkeleton, Skeleton } from "../components/feedback/Skeleton";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { listAttemptRecords } from "../lib/attempts";
import { listTestAttempts, type TestAttempt } from "../lib/supabase";
import { estimateShiftPercentile } from "../lib/benchmarks";
import { formatDuration } from "../lib/format";

type HistoryItem = {
  id: string;
  title: string;
  date: number;
  score: number;
  maxScore: number;
  accuracy: number;
  time: number | null;
  correct: number | null;
  incorrect: number | null;
  unattempted: number | null;
  attempted: number | null;
  total: number | null;
};

type AttemptCounts = {
  correct: number;
  incorrect: number;
  unattempted: number;
  attempted: number;
  total: number;
};

function telemetryCounts(attempt: TestAttempt): AttemptCounts | null {
  const telemetry = attempt.responses_json;
  if (Array.isArray(telemetry)) return null;
  const metrics = telemetry.questionMetrics;
  if (!Array.isArray(metrics)) return null;
  let correct = 0;
  let incorrect = 0;
  let unattempted = 0;
  for (const row of metrics) {
    const status = (row as { status?: unknown } | null)?.status;
    if (status === "correct") correct += 1;
    else if (status === "incorrect") incorrect += 1;
    else if (status === "unattempted") unattempted += 1;
  }
  return {
    correct,
    incorrect,
    unattempted,
    attempted: correct + incorrect,
    total: metrics.length,
  };
}

function cloudItem(attempt: TestAttempt): HistoryItem {
  const telemetry = attempt.responses_json;
  const duration = !Array.isArray(telemetry) ? telemetry.durationSec : null;
  const counts = telemetryCounts(attempt);
  return {
    id: attempt.id, title: attempt.test_title, date: Date.parse(attempt.created_at),
    score: attempt.score, maxScore: attempt.max_score, accuracy: attempt.accuracy,
    time: typeof duration === "number" && Number.isFinite(duration) ? duration : null,
    correct: counts?.correct ?? null,
    incorrect: counts?.incorrect ?? null,
    unattempted: counts?.unattempted ?? null,
    attempted: counts?.attempted ?? null,
    total: counts?.total ?? null,
  };
}

function countOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function localItem(a: ReturnType<typeof listAttemptRecords>[number]): HistoryItem {
  const correct = countOrNull(a.correct);
  const incorrect = countOrNull(a.incorrect);
  const unattempted = countOrNull(a.unattempted);
  const attempted = countOrNull(a.attempted);
  const total =
    correct !== null && incorrect !== null && unattempted !== null
      ? correct + incorrect + unattempted
      : null;
  return {
    id: a.attemptId, title: a.testTitle, date: a.submittedAt, score: a.score,
    maxScore: a.maxScore, accuracy: a.accuracy, time: a.timeSeconds,
    correct, incorrect, unattempted, attempted, total,
  };
}

function shareOfPaper(value: number | null, total: number | null): string | null {
  if (value === null || total === null || total <= 0) return null;
  return `${Math.round((value / total) * 100)}% of paper`;
}

function wantsReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Same colour palette as the detailed analysis stat cards. */
const STAT_TONES = {
  emerald: {
    light: {
      card: "border-emerald-200 bg-emerald-50",
      icon: "bg-emerald-500/15 text-emerald-600",
      value: "text-emerald-700",
      pill: "bg-emerald-500/10 text-emerald-700",
    },
    dark: {
      card: "border-emerald-500/30 bg-emerald-500/10",
      icon: "bg-emerald-500/15 text-emerald-300",
      value: "text-emerald-300",
      pill: "bg-emerald-500/15 text-emerald-300",
    },
  },
  rose: {
    light: {
      card: "border-rose-200 bg-rose-50",
      icon: "bg-rose-500/15 text-rose-600",
      value: "text-rose-700",
      pill: "bg-rose-500/10 text-rose-700",
    },
    dark: {
      card: "border-rose-500/30 bg-rose-500/10",
      icon: "bg-rose-500/15 text-rose-300",
      value: "text-rose-300",
      pill: "bg-rose-500/15 text-rose-300",
    },
  },
  amber: {
    light: {
      card: "border-amber-200 bg-amber-50",
      icon: "bg-amber-500/15 text-amber-600",
      value: "text-amber-700",
      pill: "bg-amber-500/10 text-amber-700",
    },
    dark: {
      card: "border-amber-500/30 bg-amber-500/10",
      icon: "bg-amber-500/15 text-amber-300",
      value: "text-amber-300",
      pill: "bg-amber-500/15 text-amber-300",
    },
  },
  sky: {
    light: {
      card: "border-sky-200 bg-sky-50",
      icon: "bg-sky-500/15 text-sky-600",
      value: "text-sky-700",
      pill: "bg-sky-500/10 text-sky-700",
    },
    dark: {
      card: "border-sky-500/30 bg-sky-500/10",
      icon: "bg-sky-500/15 text-sky-300",
      value: "text-sky-300",
      pill: "bg-sky-500/15 text-sky-300",
    },
  },
  violet: {
    light: {
      card: "border-violet-200 bg-violet-50",
      icon: "bg-violet-500/15 text-violet-600",
      value: "text-violet-700",
      pill: "bg-violet-500/10 text-violet-700",
    },
    dark: {
      card: "border-violet-500/30 bg-violet-500/10",
      icon: "bg-violet-500/15 text-violet-300",
      value: "text-violet-300",
      pill: "bg-violet-500/15 text-violet-300",
    },
  },
} as const;

function StatCard({
  tone,
  icon,
  label,
  value,
  pill,
}: {
  tone: keyof typeof STAT_TONES;
  icon: string;
  label: string;
  value: string;
  pill?: string | null;
}) {
  const { theme } = useTheme();
  const styles = STAT_TONES[tone][theme === "light" ? "light" : "dark"];

  return (
    <div
      className={`rounded-2xl border p-4 shadow-sm transition-transform hover:-translate-y-0.5 ${styles.card}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={`pt-1 text-[9px] font-bold uppercase tracking-[0.16em] ${styles.value}`}>
          {label}
        </p>
        <span
          aria-hidden
          className={`flex h-8 w-8 items-center justify-center rounded-lg text-[14px] ${styles.icon}`}
        >
          {icon}
        </span>
      </div>
      <p className={`mt-2 text-2xl font-bold tracking-tight ${styles.value}`}>{value}</p>
      {pill && (
        <span className={`mt-3 inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-semibold ${styles.pill}`}>
          {pill}
        </span>
      )}
    </div>
  );
}

export default function Analytics() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const [local] = useState<HistoryItem[]>(() => listAttemptRecords().map(localItem));
  const [cloud, setCloud] = useState<HistoryItem[]>([]);
  const [error, setError] = useState(false);
  const [loadingCloud, setLoadingCloud] = useState(Boolean(user?.id));
  const [retry, setRetry] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelRef = useRef<HTMLElement | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setCloud([]);
    setError(false);
    setLoadingCloud(Boolean(user?.id));
    if (user?.id) {
      void listTestAttempts(user.id).then(rows => {
        if (active) setCloud(rows.map(cloudItem));
      }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoadingCloud(false); });
    }
    return () => { active = false; };
  }, [user?.id, retry]);
  const attempts = useMemo(() => {
    const merged = new Map(cloud.map(a => [a.id, a]));
    for (const a of local) merged.set(a.id, a);
    return [...merged.values()].sort((a, b) => b.date - a.date);
  }, [local, cloud]);
  const current = attempts.find(a => a.id === selected) ?? attempts[0];
  const percentile = current ? estimateShiftPercentile(current.score, current.title, current.maxScore) : null;

  const revealPanel = () => {
    requestAnimationFrame(() => {
      const node = panelRef.current;
      if (!node || typeof node.scrollIntoView !== "function") return;
      node.scrollIntoView({
        behavior: wantsReducedMotion() ? "auto" : "smooth",
        block: "nearest",
      });
    });
  };

  const toggleReport = (id: string) => {
    setSelected(id);
    if (openId === id) {
      setOpenId(null);
      return;
    }
    setOpenId(id);
    revealPanel();
  };

  const timePill =
    current && current.time !== null && current.total !== null && current.total > 0
      ? `Avg ${Math.round(current.time / current.total)}s / Q`
      : null;

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1000px] px-5 py-12">
        <p className="text-[10px] uppercase tracking-[0.3em] text-twilight-gold">Analytics</p>
        <h1 className="mt-2 font-display text-2xl font-semibold sm:text-3xl">Attempt history</h1>
        {error && <div role="alert" className="glass-card mt-3 p-4 text-sm"><p>Cloud history could not be loaded. Local attempts are still available.</p><button type="button" className="cbt-btn-secondary mt-3" onClick={() => setRetry((value) => value + 1)}>Retry cloud history</button></div>}
        {!current && loadingCloud ? (
          <div role="status" aria-live="polite" aria-busy="true" className="mt-8">
            <span className="sr-only">Loading attempt history…</span>
            <div aria-hidden="true" className="space-y-3">
              <div className="grid gap-2">
                <Skeleton className="h-9 w-full rounded-md" />
                <Skeleton className="h-9 w-full rounded-md" />
                <Skeleton className="h-9 w-2/3 rounded-md" />
              </div>
              <PanelSkeleton className="h-48" />
            </div>
          </div>
        ) : !current && error ? null : !current ? (
          <div className="glass-card mt-8 p-8">
            <h2>No submitted tests yet</h2>
            <p className="mt-2 text-sm text-twilight-muted">Complete a test to see your score, accuracy, time and estimated percentile here.</p>
            <button className="cbt-btn-secondary mt-4" onClick={() => navigate("/pyqs")}>Browse PYQ bank</button>
            {!user && <button className="cbt-btn-secondary ml-2" onClick={() => openAuthModal("signin")}>Sign in</button>}
          </div>
        ) : (
          <div className="mt-8 space-y-4">
            <div role="tablist" aria-orientation="vertical" aria-label="Attempted tests" className="flex flex-col gap-2">
              {attempts.map((a, index) => {
                const active = a.id === current.id;
                const reportOpen = openId === a.id && active;
                const panelId = `attempt-panel-${a.id}`;
                return (
                  <div key={a.id} className="space-y-2">
                    <div className="flex items-stretch gap-2">
                      <button id={`attempt-tab-${index}`} ref={(node) => { tabRefs.current[index] = node; }} role="tab" aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        onKeyDown={(event) => {
                          let next = index;
                          if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % attempts.length;
                          else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index - 1 + attempts.length) % attempts.length;
                          else if (event.key === "Home") next = 0;
                          else if (event.key === "End") next = attempts.length - 1;
                          else return;
                          event.preventDefault();
                          setSelected(attempts[next].id);
                          setOpenId(attempts[next].id);
                          tabRefs.current[next]?.focus();
                        }}
                        aria-controls={panelId} onClick={() => setSelected(a.id)}
                        className={`${active ? "cbt-btn-primary" : "cbt-btn-secondary"} min-w-0 flex-1 justify-start whitespace-normal text-left text-[12.5px] leading-snug`}>
                        <span className="min-w-0 flex-1">{a.title}</span>
                        <span className="shrink-0 font-mono text-[10.5px] opacity-80">{new Date(a.date).toLocaleDateString()}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`${reportOpen ? "Hide" : "Show"} report for ${a.title}`}
                        aria-expanded={reportOpen}
                        aria-controls={panelId}
                        onClick={() => toggleReport(a.id)}
                        className="cbt-btn-secondary shrink-0 px-3"
                      >
                        <span aria-hidden className={`inline-block text-[12px] transition-transform ${reportOpen ? "rotate-90" : ""}`}>▸</span>
                      </button>
                    </div>
                    {reportOpen && (
            <section id={panelId} ref={panelRef} role="tabpanel" aria-labelledby={`attempt-tab-${index}`} className="report-slide glass-card scroll-mt-4 p-6">
              <h2 className="text-xl font-medium">{current.title}</h2>
              <p className="mt-1 text-xs text-twilight-muted">Submitted {new Date(current.date).toLocaleDateString()}</p>
              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <article className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 p-5 text-white shadow-[0_24px_60px_-24px_rgba(37,99,235,0.55)]">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-white/80">Score</p>
                  <p className="mt-2 flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold tracking-tight sm:text-4xl">{current.score}</span>
                    <span className="text-lg font-semibold text-white/70">/ {current.maxScore}</span>
                  </p>
                </article>
                <article className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 p-5 text-white shadow-[0_24px_60px_-24px_rgba(79,70,229,0.55)]">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-white/80">Estimated percentile</p>
                  <p className="mt-2 flex items-baseline gap-1.5">
                    {percentile === null ? (
                      <span className="text-2xl font-extrabold tracking-tight">Unavailable</span>
                    ) : (
                      <>
                        <span className="text-3xl font-extrabold tracking-tight sm:text-4xl">{percentile.toFixed(2)}</span>
                        <span className="text-lg font-semibold text-white/70">%ile</span>
                      </>
                    )}
                  </p>
                </article>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                {current.correct !== null && (
                  <StatCard tone="emerald" icon="✓" label="Correct" value={String(current.correct)} pill={shareOfPaper(current.correct, current.total)} />
                )}
                {current.incorrect !== null && (
                  <StatCard tone="rose" icon="✗" label="Wrong" value={String(current.incorrect)} pill={shareOfPaper(current.incorrect, current.total)} />
                )}
                {current.unattempted !== null && (
                  <StatCard tone="amber" icon="—" label="Skipped" value={String(current.unattempted)} pill={shareOfPaper(current.unattempted, current.total)} />
                )}
                <StatCard
                  tone="sky"
                  icon="◎"
                  label="Accuracy"
                  value={current.accuracy.toFixed(1) + "%"}
                  pill={current.correct !== null && current.attempted !== null ? `${current.correct} / ${current.attempted} attempted` : null}
                />
                <StatCard
                  tone="violet"
                  icon="◷"
                  label="Time taken"
                  value={current.time === null ? "Unavailable" : formatDuration(current.time)}
                  pill={timePill}
                />
              </div>
              <Link className="cbt-btn-secondary mt-5 inline-block" to={"/analysis/" + current.id}>Open detailed analysis</Link>
            </section>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
