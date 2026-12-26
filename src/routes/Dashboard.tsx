import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import {
  listAttemptRecords,
  type AttemptRecord,
  type SubjectSplit,
  type SubjectSplitEntry,
} from "../lib/attempts";
import { canUseCloudSync, listTestAttempts, type TestAttempt } from "../lib/supabase";
import { estimateShiftPercentile } from "../lib/benchmarks";
import { formatDuration } from "../lib/format";
import { SUBJECTS } from "../lib/scoring";
import type { Subject } from "../types";

type PaperAttempt = {
  id: string;
  title: string;
  date: number;
  score: number;
  maxScore: number;
  accuracy: number | null;
  attempted: number | null;
  timeSeconds: number | null;
  source: "pyq" | "custom_pdf";
  subjectSplit: SubjectSplit | null;
};

type PercentilePoint = {
  id: string;
  title: string;
  date: number;
  percentile: number;
};

const QUICK_LINKS = [
  { to: "/mistakes", kicker: "Review", label: "Mistakes Hub", note: "Revisit your wrong answers." },
  { to: "/pyqs", kicker: "Practice", label: "PYQ Bank", note: "Solve previous year papers." },
  { to: "/upload-pdf", kicker: "Create", label: "PDF to CBT", note: "Turn any paper PDF into a mock." },
];

const SOURCE_LABEL: Record<PaperAttempt["source"], string> = {
  pyq: "PYQ",
  custom_pdf: "Custom PDF",
};

function countOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function validSplit(value: unknown): SubjectSplit | null {
  if (!value || typeof value !== "object") return null;
  const split = value as Partial<Record<Subject, unknown>>;
  const ok = SUBJECTS.every(
    (subject) => split[subject] && typeof split[subject] === "object",
  );
  return ok ? (value as SubjectSplit) : null;
}

function localAttempt(record: AttemptRecord): PaperAttempt {
  return {
    id: record.attemptId,
    title: record.testTitle,
    date: record.submittedAt,
    score: record.score,
    maxScore: record.maxScore,
    accuracy: countOrNull(record.accuracy),
    attempted: countOrNull(record.attempted),
    timeSeconds: countOrNull(record.timeSeconds),
    source: record.testSource === "custom_pdf" ? "custom_pdf" : "pyq",
    subjectSplit: validSplit(record.subjectSplit),
  };
}

function cloudAttempt(row: TestAttempt): PaperAttempt {
  const telemetry = Array.isArray(row.responses_json) ? null : row.responses_json;
  const split = validSplit(telemetry?.subjectSplit);
  const rawMetrics = telemetry?.questionMetrics;
  const metrics = Array.isArray(rawMetrics) ? rawMetrics : null;

  let attempted: number | null = null;
  if (split) {
    attempted = SUBJECTS.reduce(
      (sum, subject) => sum + (countOrNull(split[subject]?.attempted) ?? 0),
      0,
    );
  } else if (metrics) {
    attempted = metrics.filter((item) => {
      const status = (item as { status?: unknown } | null)?.status;
      return status === "correct" || status === "incorrect";
    }).length;
  }

  return {
    id: row.id,
    title: row.test_title,
    date: Date.parse(row.created_at),
    score: row.score,
    maxScore: row.max_score,
    accuracy: countOrNull(row.accuracy),
    attempted,
    timeSeconds: countOrNull(telemetry?.durationSec),
    source: row.test_source === "custom_pdf" ? "custom_pdf" : "pyq",
    subjectSplit: split,
  };
}

/**
 * Official shift table when the paper matches one; otherwise the score
 * percentage, same fallback the detailed analysis uses.
 */
function percentileOf(attempt: PaperAttempt): number {
  const official = estimateShiftPercentile(
    attempt.score,
    attempt.title,
    attempt.maxScore,
  );
  const raw =
    official ??
    (attempt.maxScore > 0 ? (attempt.score / attempt.maxScore) * 100 : 0);
  return Math.round(Math.min(100, Math.max(0, raw)) * 10) / 10;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function shortDate(value: number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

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
  pill: string;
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
      <span
        className={`mt-3 inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-semibold ${styles.pill}`}
      >
        {pill}
      </span>
    </div>
  );
}

function PercentileTrendChart({ points }: { points: PercentilePoint[] }) {
  const { theme } = useTheme();
  const isLight = theme === "light";

  if (points.length === 0) {
    return (
      <div className="rounded-xl border border-twilight-line bg-twilight-sunken px-4 py-8 text-center">
        <p className="text-[12px] font-semibold text-twilight-ink">
          No PYQ bank attempts yet
        </p>
        <p className="mt-1 text-[11px] text-twilight-muted">
          Attempt a test from the PYQ Bank to start your percentile graph.
        </p>
      </div>
    );
  }

  const chartW = 760;
  const chartH = 260;
  const padL = 40;
  const padR = 18;
  const top = 18;
  const base = chartH - 34;
  const plotW = chartW - padL - padR;
  const plotH = base - top;

  const xFor = (index: number) =>
    points.length === 1
      ? padL + plotW / 2
      : padL + (index / (points.length - 1)) * plotW;
  const yFor = (value: number) =>
    base - (Math.max(0, Math.min(100, value)) / 100) * plotH;

  const linePath = points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${xFor(index)} ${yFor(point.percentile)}`)
    .join(" ");
  const areaPath = `${linePath} L ${xFor(points.length - 1)} ${base} L ${xFor(0)} ${base} Z`;

  const ticks = [0, 25, 50, 75, 100];
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  const lineColor = "#3B82F6";

  return (
    <svg
      viewBox={`0 0 ${chartW} ${chartH}`}
      className="h-auto w-full"
      role="img"
      aria-label={`Percentile trend for ${points.length} PYQ bank ${points.length === 1 ? "test" : "tests"}`}
    >
      <defs>
        <linearGradient id="percentile-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={lineColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={lineColor} stopOpacity="0" />
        </linearGradient>
      </defs>

      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={padL}
            x2={chartW - padR}
            y1={yFor(tick)}
            y2={yFor(tick)}
            stroke={isLight ? "#0E74B8" : "#FFFFFF"}
            strokeOpacity={isLight ? 0.12 : 0.08}
          />
          <text
            x={padL - 8}
            y={yFor(tick) + 3}
            textAnchor="end"
            fontSize="10"
            fill="currentColor"
            opacity="0.55"
          >
            {tick}
          </text>
        </g>
      ))}

      {points.length > 1 && (
        <>
          <path d={areaPath} fill="url(#percentile-fill)" />
          <path
            d={linePath}
            fill="none"
            stroke={lineColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}

      {points.map((point, index) => {
        const x = xFor(index);
        const y = yFor(point.percentile);
        return (
          <g key={point.id}>
            <circle cx={x} cy={y} r="12" fill="transparent" />
            <circle
              cx={x}
              cy={y}
              r="5"
              fill={lineColor}
              stroke={isLight ? "#FFFFFF" : "#0F1A26"}
              strokeWidth="2"
            />
            <title>
              {`${point.title}: ${point.percentile.toFixed(1)}%ile`}
            </title>
          </g>
        );
      })}

      {points.map((point, index) => {
        if (index % labelEvery !== 0 && index !== points.length - 1) return null;
        return (
          <text
            key={`label-${point.id}`}
            x={xFor(index)}
            y={base + 20}
            textAnchor="middle"
            fontSize="10"
            fill="currentColor"
            opacity="0.55"
          >
            {shortDate(point.date)}
          </text>
        );
      })}

      {points.length === 1 && (
        <text
          x={xFor(0)}
          y={yFor(points[0].percentile) - 12}
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fill={lineColor}
        >
          {points[0].percentile.toFixed(1)}%ile
        </text>
      )}
    </svg>
  );
}

export default function Dashboard() {
  const { user, profile, loading, openAuthModal, signOut } = useAuth();
  const [local] = useState<PaperAttempt[]>(() =>
    listAttemptRecords().map(localAttempt),
  );
  const [cloud, setCloud] = useState<PaperAttempt[]>([]);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const handleSignOut = async () => {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "Sign-out failed.");
    } finally {
      setSigningOut(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setCloud([]);
      return;
    }
    void listTestAttempts(user.id)
      .then((rows) => {
        if (active) setCloud(rows.map(cloudAttempt));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id]);

  const displayName =
    profile?.full_name?.trim() || user?.email?.split("@")[0] || "Guest Aspirant";
  const isPro = canUseCloudSync(profile);

  const attempts = useMemo(() => {
    const merged = new Map(cloud.map((item) => [item.id, item]));
    for (const item of local) merged.set(item.id, item);
    return [...merged.values()].sort((a, b) => b.date - a.date);
  }, [local, cloud]);

  const overview = useMemo(() => {
    const accuracies = attempts
      .filter(
        (item) =>
          item.accuracy !== null &&
          Number.isFinite(item.accuracy) &&
          (item.attempted === null || item.attempted > 0),
      )
      .map((item) => Math.max(0, Math.min(100, item.accuracy as number)));
    const percentiles = attempts.map(percentileOf);
    const times = attempts
      .map((item) => item.timeSeconds)
      .filter((value): value is number => value !== null && Number.isFinite(value));

    return {
      accuracy: mean(accuracies),
      accuracyPapers: accuracies.length,
      highestPercentile: percentiles.length > 0 ? Math.max(...percentiles) : null,
      averagePercentile: mean(percentiles),
      percentilePapers: percentiles.length,
      averageTime: mean(times),
      timePapers: times.length,
    };
  }, [attempts]);

  const subjectStats = useMemo(
    () =>
      SUBJECTS.map((subject) => {
        let correct = 0;
        let attempted = 0;
        let timeSum = 0;
        let papers = 0;
        for (const item of attempts) {
          const entry: SubjectSplitEntry | undefined = item.subjectSplit?.[subject];
          if (!entry) continue;
          correct += countOrNull(entry.correct) ?? 0;
          attempted += countOrNull(entry.attempted) ?? 0;
          timeSum += countOrNull(entry.timeSec) ?? 0;
          papers += 1;
        }
        return {
          subject,
          accuracy: attempted > 0 ? (correct / attempted) * 100 : null,
          averageTime: papers > 0 ? timeSum / papers : null,
        };
      }),
    [attempts],
  );

  const percentilePoints = useMemo<PercentilePoint[]>(
    () =>
      attempts
        .filter((item) => item.source === "pyq")
        .slice()
        .sort((a, b) => a.date - b.date)
        .map((item) => ({
          id: item.id,
          title: item.title,
          date: item.date,
          percentile: percentileOf(item),
        })),
    [attempts],
  );

  const lastPyq = percentilePoints[percentilePoints.length - 1];

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1200px] space-y-4 px-5 py-8">
        <section className="glass-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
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
                Your progress
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-twilight-muted">
                Accuracy, percentile and time across{" "}
                {attempts.length === 0
                  ? "your attempted papers"
                  : `${attempts.length} attempted ${attempts.length === 1 ? "paper" : "papers"}`}
                .
              </p>
            </div>
            {user && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                className="cbt-btn-secondary min-h-11 shrink-0"
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            )}
          </div>
          {signOutError && (
            <p
              role="alert"
              className="mt-3 rounded-sm border border-state-wrong/40 bg-state-wrong/10 px-3 py-2 text-[11.5px] text-state-wrong"
            >
              {signOutError}
            </p>
          )}

          {!user && !loading && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-twilight-line bg-twilight-sunken px-4 py-3">
              <p className="min-w-0 flex-1 text-[11.5px] leading-5 text-twilight-muted">
                <strong className="text-twilight-ink">
                  Practising as Guest Aspirant.
                </strong>{" "}
                Sign in to save attempts and sync them across devices.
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

        <div className="grid gap-4 lg:grid-cols-[minmax(0,4fr)_minmax(0,1fr)] lg:items-start">
          <div className="min-w-0 space-y-4">
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard
                tone="emerald"
                icon="◎"
                label="Overall accuracy"
                value={overview.accuracy === null ? "—" : `${overview.accuracy.toFixed(1)}%`}
                pill={`Average of ${overview.accuracyPapers} ${overview.accuracyPapers === 1 ? "paper" : "papers"}`}
              />
              <StatCard
                tone="violet"
                icon="★"
                label="Highest percentile"
                value={
                  overview.highestPercentile === null
                    ? "—"
                    : `${overview.highestPercentile.toFixed(1)}%ile`
                }
                pill="Best attempt"
              />
              <StatCard
                tone="sky"
                icon="◇"
                label="Average percentile"
                value={
                  overview.averagePercentile === null
                    ? "—"
                    : `${overview.averagePercentile.toFixed(1)}%ile`
                }
                pill={`Across ${overview.percentilePapers} ${overview.percentilePapers === 1 ? "test" : "tests"}`}
              />
              <StatCard
                tone="amber"
                icon="◷"
                label="Average time"
                value={
                  overview.averageTime === null
                    ? "—"
                    : formatDuration(Math.round(overview.averageTime))
                }
                pill={`Per test · ${overview.timePapers} ${overview.timePapers === 1 ? "test" : "tests"}`}
              />
            </section>

            <section className="glass-card p-5">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-twilight-gold">
                Subject-wise accuracy &amp; average time
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {subjectStats.map((stat) => (
                  <div
                    key={stat.subject}
                    className="rounded-xl border border-twilight-line bg-twilight-sunken p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-twilight-ink">
                        {stat.subject}
                      </p>
                      <span className="font-mono text-[10px] text-twilight-faint">
                        {stat.averageTime === null
                          ? "—"
                          : `avg ${formatDuration(Math.round(stat.averageTime))}`}
                      </span>
                    </div>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-twilight-ink">
                      {stat.accuracy === null ? "—" : `${stat.accuracy.toFixed(1)}%`}
                    </p>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-twilight-line/60">
                      <div
                        className="h-full rounded-full bg-twilight-gold"
                        style={{
                          width: `${Math.max(0, Math.min(100, stat.accuracy ?? 0))}%`,
                        }}
                      />
                    </div>
                    <p className="mt-2 text-[9.5px] uppercase tracking-[0.16em] text-twilight-muted">
                      Accuracy · average time per test
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <section className="glass-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-twilight-gold">
                    Percentile trend
                  </h2>
                  <p className="mt-1 text-[11px] text-twilight-muted">
                    PYQ bank tests only · oldest to newest
                  </p>
                </div>
                <span className="rounded-full border border-twilight-line px-2.5 py-0.5 text-[10px] font-semibold text-twilight-muted">
                  {percentilePoints.length}{" "}
                  {percentilePoints.length === 1 ? "test" : "tests"}
                  {lastPyq && (
                    <> · latest {lastPyq.percentile.toFixed(1)}%ile</>
                  )}
                </span>
              </div>
              <div className="mt-3">
                <PercentileTrendChart points={percentilePoints} />
              </div>
              <p className="mt-2 text-[10px] text-twilight-faint">
                Uses available JEE Main shift tables. Two 2022 papers use averages from earlier shifts in the same session;
                other papers without data use score percentage as an estimate.
              </p>
            </section>
          </div>

          <aside className="space-y-3 lg:sticky lg:top-20">
            <p className="text-[10px] uppercase tracking-[0.28em] text-twilight-gold/80">
              Quick links
            </p>
            {QUICK_LINKS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="glass-card group flex items-center justify-between gap-3 p-4 transition-colors hover:border-twilight-gold/35"
              >
                <div className="min-w-0">
                  <p className="text-[9px] uppercase tracking-[0.28em] text-twilight-gold/70">
                    {item.kicker}
                  </p>
                  <p className="mt-1 text-[13px] font-medium text-twilight-ink">
                    {item.label}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-5 text-twilight-muted">
                    {item.note}
                  </p>
                </div>
                <span className="text-twilight-gold transition-transform group-hover:translate-x-1">
                  →
                </span>
              </Link>
            ))}
            {attempts.length > 0 && (
              <p className="pt-1 text-[10px] leading-5 text-twilight-faint">
                Papers included:{" "}
                {attempts.slice(0, 3).map((item, index) => (
                  <span key={item.id}>
                    {index > 0 ? ", " : ""}
                    {SOURCE_LABEL[item.source]} · {new Date(item.date).toLocaleDateString()}
                  </span>
                ))}
                {attempts.length > 3 ? ` +${attempts.length - 3} more` : ""}
              </p>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
