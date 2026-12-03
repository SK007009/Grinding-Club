import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { MathText, InlineMathText } from "../lib/tex";
import { AccountQuotaCard } from "../components/account/AccountQuotaCard";
import { SiteHeader } from "../components/layout/SiteHeader";
import { useAuth } from "../context/AuthContext";
import { formatClock, formatDuration } from "../lib/format";
import { getPaperById, loadPaperById } from "../lib/papers";
import { getPaper as getStoredPaper } from "../lib/indexedDb";
import {
  getAttemptRecord,
  toNewTestAttempt,
  type AttemptRecord,
} from "../lib/attempts";
import { getTestAttempt, type TestAttempt } from "../lib/supabase";
import {
  buildAnalysis,
  type AnalysisQuestion,
  type AnalysisSnapshot,
  type DifficultyRow,
} from "../lib/analytics";
import {
  DIFFICULTIES,
  getDifficultyOverrides,
  isDifficultyTagged,
  setDifficultyOverride,
  type Difficulty,
} from "../lib/difficulty";
import { SUBJECTS } from "../lib/scoring";
import type { Paper, Subject } from "../types";
import { MistakeErrorTag } from "../lib/mistakesStore";

type DashboardView =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "cloud"; attempt: TestAttempt }
  | { status: "ready"; attempt: AttemptRecord; paper: Paper };

type TabId =
  | "overview"
  | "difficulty"
  | "pacing"
  | "reattempt"
  | "solutions";

const TABS: Array<{ id: TabId; label: string; badge?: (a: AnalysisSnapshot) => string | null }> = [
  { id: "overview", label: "Overview & Time Quality" },
  { id: "difficulty", label: "Difficulty & Painful Qs" },
  { id: "pacing", label: "Pacing & Stamina" },
  {
    id: "reattempt",
    label: "Clean Re-Attempt",
    badge: (a) => (a.targetCount > 0 ? String(a.targetCount) : null),
  },
  { id: "solutions", label: "Solutions & Mistakes" },
];

const VERDICT_META = {
  correct: {
    label: "Correct",
    className: "bg-state-answered/15 text-state-answered border-state-answered/35",
  },
  incorrect: {
    label: "Incorrect",
    className:
      "bg-state-not-answered/15 text-state-not-answered border-state-not-answered/35",
  },
  unattempted: {
    label: "Unattempted",
    className: "bg-twilight-sunken text-twilight-muted border-twilight-line",
  },
} as const;

export default function AnalysisDashboard() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const [view, setView] = useState<DashboardView>({ status: "loading" });
  const [overrides, setOverrides] = useState<Record<string, Difficulty>>({});
  const [overridesVersion, setOverridesVersion] = useState(0);

  const activeTab = (searchParams.get("tab") as TabId) || "overview";
  const setTab = (tab: TabId) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", tab);
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    let cancelled = false;
    setView({ status: "loading" });

    const resolve = async () => {
      if (!attemptId) {
        if (!cancelled) setView({ status: "error", message: "No attempt id was supplied." });
        return;
      }

      const localAttempt = getAttemptRecord(attemptId);
      if (localAttempt) {
        let paper = getPaperById(localAttempt.testId);
        if (!paper) {
          try {
            paper = await loadPaperById(localAttempt.testId);
          } catch {
            paper = null;
          }
        }
        if (!paper) {
          const stored = await getStoredPaper(localAttempt.testId).catch(() => undefined);
          if (stored) {
            paper = {
              paperId: stored.id,
              title: stored.title,
              durationMinutes: localAttempt.durationMinutes,
              marking: { correct: 4, incorrect: -1, unattempted: 0 },
              questions: stored.questions,
            };
          }
        }

        if (cancelled) return;
        setOverrides(getDifficultyOverrides(localAttempt.testId));
        if (!paper) {
          setView({
            status: "error",
            message:
              "This attempt was saved, but the paper questions are not available on this device anymore.",
          });
          return;
        }
        setView({ status: "ready", attempt: localAttempt, paper });
        return;
      }

      if (user?.id) {
        const cloud = await getTestAttempt(attemptId).catch(() => null);
        if (cancelled) return;
        if (cloud) {
          setView({ status: "cloud", attempt: cloud });
          return;
        }
      }

      if (!cancelled) {
        setView({
          status: "error",
          message:
            "We couldn't find this attempt. It may belong to another browser or local site data was cleared.",
        });
      }
    };

    void resolve();
    return () => {
      cancelled = true;
    };
  }, [attemptId, user?.id]);

  if (view.status === "loading") {
    return (
      <PageShell>
        <p className="text-[13px] text-twilight-muted">Loading attempt analysis…</p>
      </PageShell>
    );
  }
  if (view.status === "error") {
    return <AnalysisMessage title="Analysis unavailable" message={view.message} />;
  }
  if (view.status === "cloud") {
    return <CloudAttemptPanel attempt={view.attempt} />;
  }

  return (
    <ReadyDashboard
      key={view.attempt.attemptId}
      attempt={view.attempt}
      paper={view.paper}
      overrides={overrides}
      overridesVersion={overridesVersion}
      activeTab={activeTab}
      setTab={setTab}
      onTag={(questionId, difficulty) => {
        setDifficultyOverride(view.attempt.testId, questionId, difficulty);
        setOverrides(getDifficultyOverrides(view.attempt.testId));
        setOverridesVersion((value) => value + 1);
      }}
    />
  );
}

function ReadyDashboard({
  attempt,
  paper,
  overrides,
  overridesVersion,
  activeTab,
  setTab,
  onTag,
}: {
  attempt: AttemptRecord;
  paper: Paper;
  overrides: Record<string, Difficulty>;
  overridesVersion: number;
  activeTab: TabId;
  setTab: (tab: TabId) => void;
  onTag: (questionId: string, difficulty: Difficulty) => void;
}) {
  const analysis = useMemo(
    () => buildAnalysis(paper, attempt, overrides),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [paper, attempt, overrides, overridesVersion],
  );

  const jumpToQuestion = (qId: string) => {
    setTab("solutions");
    requestAnimationFrame(() => {
      document.getElementById(`solution-${qId}`)?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  };

  const presentSubjects = useMemo(
    () => SUBJECTS.filter((subject) => paper.questions.some((q) => q.subject === subject)),
    [paper],
  );

  const subjectScores = useMemo(() => {
    const map: Record<Subject, number> = { Physics: 0, Chemistry: 0, Mathematics: 0 };
    for (const row of analysis.questions) map[row.subject] += row.marks;
    return map;
  }, [analysis]);

  const correctMarks = analysis.correct * 4;
  const negativeMarks = analysis.incorrect * 1;
  const percentile = Math.max(1, Math.min(99, Math.round((analysis.score / analysis.maxScore) * 100)));

  const [percentileOpen, setPercentileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main className="mx-auto w-full max-w-[1240px] space-y-4 px-5 pb-16 pt-5">
        {/* Top Summary Header */}
        <section className="glass-card overflow-hidden">
          <div className="flex flex-wrap items-start gap-4 p-5">
            <div className="min-w-0 flex-1 border-l-4 border-twilight-gold pl-4">
              <p className="text-[9.5px] font-medium uppercase tracking-[0.34em] text-twilight-gold/80">
                Analysis · Twilight Horizon
              </p>
              <h1 className="mt-1.5 truncate font-display text-[22px] font-light leading-tight tracking-[-0.02em] sm:text-[26px]">
                {paper.title}
              </h1>
              <p className="mt-1 text-[11.5px] text-twilight-muted">
                Submitted{" "}
                {attempt.submittedAt
                  ? new Date(attempt.submittedAt).toLocaleString()
                  : "at the deadline"}{" "}
                · {formatClock(attempt.timeSeconds)} on questions
              </p>

              <div className="mt-4 flex flex-wrap items-end gap-x-7 gap-y-3">
                <div>
                  <p className="text-[8.5px] font-semibold uppercase tracking-[0.24em] text-twilight-faint">
                    Overall Score
                  </p>
                  <p className="mt-0.5 font-mono text-[30px] font-bold leading-8 text-twilight-gold">
                    {analysis.score}
                    <span className="ml-1 text-[13px] font-normal text-twilight-muted">
                      / {analysis.maxScore}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {presentSubjects.includes("Physics") && (
                    <span className="font-mono text-[12px] font-semibold text-emerald-400">
                      Phy {subjectScores.Physics}
                    </span>
                  )}
                  {presentSubjects.includes("Chemistry") && (
                    <span className="font-mono text-[12px] font-semibold text-amber-400">
                      Chem {subjectScores.Chemistry}
                    </span>
                  )}
                  {presentSubjects.includes("Mathematics") && (
                    <span className="font-mono text-[12px] font-semibold text-blue-400">
                      Math {subjectScores.Mathematics}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
              <Link
                to={`/analysis/${attempt.attemptId}/reattempt`}
                className="cbt-btn-primary w-full justify-between px-4 py-2.5 text-[12.5px] sm:w-auto"
              >
                <span>Clean Re-Attempt</span>
                <span className="rounded-full bg-[#0B121B] px-2 py-0.5 font-mono text-[11px] font-bold text-twilight-gold">
                  {analysis.targetCount}
                </span>
              </Link>
              <p className="text-[10.5px] text-twilight-muted">
                {analysis.wrong} wrong · {analysis.skipped} unattempted
              </p>
            </div>
          </div>
        </section>

        {/* 2×3 KPI grid */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <KpiCard
            icon="📊"
            label="Est. Percentile"
            value={`${percentile}`}
            tooltip="Estimated from your score band. Not an official NTA percentile."
            action={
              <button
                type="button"
                onClick={() => setPercentileOpen(true)}
                className="rounded-full border border-twilight-gold/40 bg-twilight-gold/10 px-2 py-0.5 text-[9.5px] font-semibold text-twilight-gold"
              >
                View &gt;
              </button>
            }
          />
          <KpiCard
            icon="✅"
            label="Qs Attempted"
            value={`${analysis.attempted} / ${analysis.questions.length}`}
            tooltip="Questions you locked an answer for."
          />
          <KpiCard
            icon="🎯"
            label="Accuracy"
            value={
              analysis.attempted === 0
                ? "0.00%"
                : `${((analysis.correct / analysis.attempted) * 100).toFixed(2)}%`
            }
            tooltip="Correct divided by attempted."
          />
          <KpiCard
            icon="➕"
            label="Positive Score"
            value={`${correctMarks} / ${analysis.maxScore}`}
            tooltip="Marks earned on correct answers."
          />
          <KpiCard
            icon="➖"
            label="Marks Lost"
            value={`${negativeMarks} / ${analysis.maxScore}`}
            tooltip="Penalty on incorrect answers. Positive − Lost = Overall."
          />
          <KpiCard
            icon="⏱"
            label="Time Taken"
            value={formatClock(attempt.timeSeconds)}
            tooltip="Total time spent on questions."
          />
        </section>

        {percentileOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="glass-card w-full max-w-sm p-5">
              <h3 className="text-[13px] font-semibold text-twilight-ink">
                Estimated Percentile Band
              </h3>
              <p className="mt-2 text-[12px] leading-6 text-twilight-muted">
                Based on your score of {analysis.score}/{analysis.maxScore}, your
                estimated percentile band is{" "}
                <strong className="text-twilight-gold">
                  {Math.max(1, percentile - 5)} – {Math.min(99, percentile + 5)}
                </strong>
                . This is an approximation, not an official NTA result.
              </p>
              <button
                type="button"
                onClick={() => setPercentileOpen(false)}
                className="cbt-btn-primary mt-4 px-3 py-1.5 text-[12px]"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Tab bar */}
        <nav className="flex gap-2 overflow-x-auto border-b border-twilight-line pb-1">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTab(tab.id)}
                aria-pressed={active}
                className={`whitespace-nowrap rounded-t-md border-b-2 px-3 py-2 text-[11.5px] font-semibold transition-colors ${
                  active
                    ? "border-twilight-gold text-twilight-gold"
                    : "border-transparent text-twilight-muted hover:text-twilight-ink"
                }`}
              >
                {tab.label}
                {tab.badge?.(analysis) && (
                  <span className="ml-1.5 rounded-full bg-twilight-gold/20 px-1.5 py-0.5 font-mono text-[9.5px] text-twilight-gold">
                    {tab.badge(analysis)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Tab content */}
        {activeTab === "overview" && (
          <OverviewTab analysis={analysis} jumpToQuestion={jumpToQuestion} />
        )}
        {activeTab === "difficulty" && (
          <DifficultyTab
            analysis={analysis}
            taggable={!isDifficultyTagged(paper)}
            paper={paper}
            attempt={attempt}
            onTag={onTag}
            overridesVersion={overridesVersion}
          />
        )}
        {activeTab === "pacing" && <PacingTab analysis={analysis} />}
        {activeTab === "reattempt" && (
          <ReattemptTab attemptId={attempt.attemptId} analysis={analysis} />
        )}
        {activeTab === "solutions" && (
          <SolutionsTab analysis={analysis} attempt={attempt} />
        )}

        <AccountQuotaCard attempt={toNewTestAttempt(attempt)} />

        <p className="text-[10px] text-twilight-faint">
          Attempt {attempt.attemptId} · session {attempt.session.paperId}
        </p>
      </main>
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  tooltip,
  action,
}: {
  icon: string;
  label: string;
  value: string;
  tooltip: string;
  action?: ReactNode;
}) {
  return (
    <div
      title={tooltip}
      className="glass-card group relative p-4 transition-transform hover:-translate-y-0.5"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[16px]" aria-hidden>
          {icon}
        </span>
        {action}
      </div>
      <p className="mt-2 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-twilight-faint">
        {label}
      </p>
      <p className="mt-1 font-mono text-[18px] font-bold text-twilight-ink">
        {value}
      </p>
      <span
        aria-hidden
        className="absolute right-2 top-2 text-[10px] text-twilight-faint opacity-0 transition-opacity group-hover:opacity-100"
        title={tooltip}
      >
        (i)
      </span>
    </div>
  );
}

function OverviewTab({
  analysis,
  jumpToQuestion,
}: {
  analysis: AnalysisSnapshot;
  jumpToQuestion: (qId: string) => void;
}) {
  const { time } = analysis;
  const segments = [
    { key: "productive" as const, pct: time.productivePct, sec: time.productiveSec, label: "Correct %" },
    { key: "negative" as const, pct: time.negativePct, sec: time.negativeSec, label: "Incorrect %" },
    { key: "zero" as const, pct: time.zeroPct, sec: time.zeroSec, label: "Unattempted %" },
  ];
  const meta = {
    productive: { color: "#25a244", text: "text-state-answered" },
    negative: { color: "#d9534f", text: "text-state-not-answered" },
    zero: { color: "#9aa0a6", text: "text-twilight-muted" },
  };

  return (
    <div className="space-y-4">
      <section className="glass-card overflow-hidden">
        <SectionHeading index="01" title="Quality of Time Spent" />
        <div className="space-y-4 p-5">
          <div className="flex h-3.5 w-full overflow-hidden rounded-full border border-twilight-line bg-twilight-sunken">
            {segments.map((segment) =>
              segment.pct > 0 ? (
                <div
                  key={segment.key}
                  title={`${segment.label}: ${segment.pct}%`}
                  style={{ width: `${segment.pct}%`, backgroundColor: meta[segment.key].color }}
                  className="h-full"
                />
              ) : null,
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {segments.map((segment) => (
              <div
                key={segment.key}
                className="rounded-lg border border-twilight-line bg-twilight-sunken p-3.5"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: meta[segment.key].color }}
                  />
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-twilight-muted">
                    {segment.label}
                  </p>
                </div>
                <p className={`mt-1.5 font-mono text-[19px] font-bold ${meta[segment.key].text}`}>
                  {Math.round(segment.sec / 60)}m
                  <span className="ml-1.5 text-[11px] font-normal text-twilight-muted">
                    {segment.pct}%
                  </span>
                </p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-state-not-answered/30 bg-state-not-answered/5 px-4 py-2.5">
            <p className="text-[12px] text-twilight-body">
              <strong className="text-twilight-ink">Total Unproductive Time</strong>{" "}
              <span className="text-twilight-muted">
                (Incorrect {time.negativePct}% + Unattempted {time.zeroPct}%)
              </span>
            </p>
            <p className="font-mono text-[15px] font-bold text-state-not-answered">
              {Math.round(time.unproductiveSec / 60)}m · {time.unproductivePct}%
            </p>
          </div>
        </div>
      </section>

      <section className="glass-card overflow-hidden">
        <SectionHeading index="02" title="Top 5 Time Sinks" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-[12px]">
            <thead>
              <tr className="text-left text-[9.5px] uppercase tracking-wide text-twilight-faint">
                <th className="px-4 py-2 font-semibold">Question</th>
                <th className="px-3 py-2 font-semibold">Verdict</th>
                <th className="px-3 py-2 font-semibold">Difficulty</th>
                <th className="px-3 py-2 font-semibold">Chapter</th>
                <th className="px-4 py-2 text-right font-semibold">Time</th>
              </tr>
            </thead>
            <tbody>
              {analysis.sinks.map((row) => (
                <tr key={row.qId} className="border-t border-twilight-line/60">
                  <td className="px-4 py-2 font-mono text-twilight-body">
                    Q{row.number}
                  </td>
                  <td className="px-3 py-2">
                    <VerdictBadge status={row.status} />
                  </td>
                  <td className="px-3 py-2 text-twilight-muted">{row.difficulty}</td>
                  <td className="max-w-[220px] truncate px-3 py-2 text-twilight-muted">
                    {row.chapter}
                  </td>
                  <td className="px-4 py-2 text-right font-mono font-semibold text-twilight-ink">
                    {formatDuration(row.timeSec)}
                  </td>
                </tr>
              ))}
              {analysis.sinks.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-3 text-[11.5px] text-twilight-muted">
                    No time losses recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="glass-card overflow-hidden">
        <SectionHeading
          index="03"
          title="Time per Question"
          action={
            <span className="text-[10.5px] text-twilight-muted">
              Click any tile to open its solution
            </span>
          }
        />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(58px,1fr))] gap-2 p-4">
          {analysis.questions.map((row, index) => {
            const label = `Q${row.number ?? index + 1}`;
            const speed = row.timeSec <= 60 ? "Fast" : "Slow";
            const verdict =
              row.status === "correct" ? "Correct" : row.status === "incorrect" ? "Wrong" : "Skipped";
            const tone =
              row.status === "correct"
                ? "border-state-answered/40 bg-state-answered/10 text-state-answered"
                : row.status === "incorrect"
                  ? "border-state-not-answered/40 bg-state-not-answered/10 text-state-not-answered"
                  : "border-twilight-line bg-twilight-sunken text-twilight-muted";
            return (
              <button
                key={row.qId}
                type="button"
                title={`${label} (${row.subject}) • ${speed} & ${verdict} • ${formatDuration(row.timeSec)}`}
                onClick={() => jumpToQuestion(row.qId)}
                className={`flex min-h-[56px] flex-col items-center justify-center overflow-hidden rounded-md border px-1 py-1.5 text-center transition-transform hover:-translate-y-0.5 ${tone}`}
              >
                <span className="font-mono text-[11px] font-bold leading-none">{label}</span>
                <span className="mt-1 font-mono text-[9px] leading-none text-twilight-faint">
                  {formatDuration(row.timeSec)}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function DifficultyTab({
  analysis,
  taggable,
  paper,
  attempt,
  onTag,
}: {
  analysis: AnalysisSnapshot;
  taggable: boolean;
  paper: Paper;
  attempt: AttemptRecord;
  onTag: (questionId: string, difficulty: Difficulty) => void;
  overridesVersion: number;
}) {
  const [tagging, setTagging] = useState(false);

  return (
    <div className="space-y-4">
      <section className="glass-card overflow-hidden">
        <SectionHeading
          index="01"
          title="Difficulty Analysis"
          action={
            <span className="text-[10.5px] text-twilight-muted">
              Easy marks left on the table:{" "}
              <strong className="font-mono text-twilight-gold">
                +{analysis.easyMarksLeft}
              </strong>
            </span>
          }
        />
        <div className="space-y-4 p-5">
          {taggable && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-twilight-gold/25 bg-twilight-gold/5 px-4 py-2.5">
              <p className="min-w-0 flex-1 text-[11.5px] leading-5 text-twilight-body">
                This paper has no difficulty tags, so the Easy / Medium / Hard split
                is an estimate. Time-based Painful Questions are still accurate.
              </p>
              <button
                type="button"
                onClick={() => setTagging((value) => !value)}
                className="cbt-btn-secondary px-3 py-1.5 text-[11.5px]"
              >
                {tagging ? "Hide tagging" : "Tag difficulties"}
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-[12.5px]">
              <thead>
                <tr className="text-left text-[9.5px] uppercase tracking-wide text-twilight-faint">
                  <th className="px-3 py-2 font-semibold">Difficulty</th>
                  <th className="px-3 py-2 text-right font-semibold">Correct</th>
                  <th className="px-3 py-2 text-right font-semibold">Incorrect</th>
                  <th className="px-3 py-2 text-right font-semibold">Unattempted</th>
                  <th className="px-3 py-2 text-right font-semibold">Accuracy</th>
                  <th className="px-3 py-2 text-right font-semibold">Avg Time</th>
                </tr>
              </thead>
              <tbody>
                {analysis.difficulty.map((row: DifficultyRow) => (
                  <tr key={row.difficulty} className="border-t border-twilight-line/60">
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-2 font-medium text-twilight-ink">
                        <span
                          aria-hidden
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor:
                              row.difficulty === "Easy"
                                ? "#25a244"
                                : row.difficulty === "Hard"
                                  ? "#d9534f"
                                  : "#d09a2e",
                          }}
                        />
                        {row.difficulty}
                        <span className="font-mono text-[10px] text-twilight-faint">
                          {row.total}
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-state-answered">
                      {row.correct}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-state-not-answered">
                      {row.incorrect}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-twilight-muted">
                      {row.unattempted}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-twilight-body">
                      {row.accuracy}%
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-twilight-muted">
                      {formatDuration(row.avgTimeSec)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {tagging && (
            <div className="space-y-1.5 rounded-lg border border-twilight-line bg-twilight-sunken p-3">
              <p className="text-[10px] uppercase tracking-[0.18em] text-twilight-faint">
                One-click difficulty tagging · {paper.questions.length} questions
              </p>
              {paper.questions.map((question) => {
                const row = analysis.questions.find((entry) => entry.qId === question.id);
                const current = row?.difficulty ?? question.difficulty;
                return (
                  <div
                    key={question.id}
                    className="flex flex-wrap items-center gap-2 border-t border-twilight-line/50 pt-1.5 text-[11.5px]"
                  >
                    <span className="w-16 shrink-0 font-mono text-twilight-faint">
                      Q{row?.number ?? "—"}
                    </span>
                    <span className="w-20 shrink-0 text-twilight-muted">{question.subject}</span>
                    <div className="ml-auto flex gap-1">
                      {DIFFICULTIES.map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => onTag(question.id, level)}
                          aria-pressed={current === level}
                          className={`rounded border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                            current === level
                              ? "border-twilight-gold bg-twilight-gold text-twilight-bg"
                              : "border-twilight-line bg-twilight-surface text-twilight-muted hover:border-twilight-gold/50"
                          }`}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="rounded-lg border border-twilight-edge">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-twilight-line px-4 py-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-twilight-gold">
                Painful Questions
              </h3>
              <p className="text-[10.5px] text-twilight-muted">
                {analysis.painfulQuestions.length} flagged ·{" "}
                <strong className="font-mono text-twilight-gold">+{analysis.easyMarksLeft} easy marks</strong>{" "}
                left on the table
              </p>
            </div>
            <div className="grid gap-2.5 p-3 sm:grid-cols-3">
              {analysis.painful.map((group) => (
                <div
                  key={group.kind}
                  className={`rounded-lg border p-3 ${
                    group.questions.length > 0
                      ? "border-state-not-answered/35 bg-state-not-answered/5"
                      : "border-twilight-line bg-twilight-sunken"
                  }`}
                >
                  <p className="text-[11px] font-semibold text-twilight-ink">{group.label}</p>
                  <p className="mt-0.5 text-[9.5px] uppercase tracking-[0.14em] text-twilight-faint">
                    {group.questions.length} question{group.questions.length === 1 ? "" : "s"}
                  </p>
                  <p className="mt-1 text-[10px] leading-4 text-twilight-muted">{group.note}</p>
                  {group.questions.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {group.questions.slice(0, 6).map((row) => (
                        <li
                          key={row.qId}
                          className="flex items-center gap-2 text-[10.5px] text-twilight-body"
                        >
                          <span className="font-mono text-twilight-gold">Q{row.number}</span>
                          <span className="min-w-0 flex-1 truncate">{row.chapter}</span>
                          <span className="font-mono text-twilight-faint">
                            {formatDuration(row.timeSec)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-twilight-line px-4 py-3">
              <Link
                to={`/analysis/${attempt.attemptId}/reattempt?filter=painful`}
                className="cbt-btn-primary px-3.5 py-1.5 text-[11.5px]"
              >
                Re-Attempt Painful Only
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function PacingTab({ analysis }: { analysis: AnalysisSnapshot }) {
  const { pacing } = analysis;
  const maxBar = Math.max(
    1,
    ...pacing.intervals.map((row) => row.correct + row.incorrect),
    ...pacing.intervals.map((row) => row.timeSec),
  );

  return (
    <div className="space-y-4">
      <section className="glass-card overflow-hidden">
        <SectionHeading index="01" title="Subject Time Split (P / C / M)" />
        <div className="space-y-4 p-5">
          <div className="flex h-3 w-full overflow-hidden rounded-full border border-twilight-line bg-twilight-sunken">
            {pacing.subjects.map((row) =>
              row.pct > 0 ? (
                <div
                  key={row.subject}
                  title={`${row.subject}: ${row.pct}%`}
                  style={{ width: `${row.pct}%` }}
                  className={`h-full ${
                    row.subject === "Physics"
                      ? "bg-[#4b8fd6]"
                      : row.subject === "Chemistry"
                        ? "bg-[#25a244]"
                        : "bg-twilight-gold"
                  }`}
                />
              ) : null,
            )}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {pacing.subjects.map((row) => (
              <div
                key={row.subject}
                className="rounded-lg border border-twilight-line bg-twilight-sunken p-3"
              >
                <div className="flex items-baseline justify-between">
                  <p className="text-[11px] font-semibold text-twilight-ink">{row.subject}</p>
                  <p className="font-mono text-[11px] text-twilight-muted">
                    {Math.round(row.timeSec / 60)}m
                  </p>
                </div>
                <p className="mt-1 text-[10px] text-twilight-faint">
                  {row.pct}% of time · {row.attempted}/{row.total} attempted
                </p>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10.5px]">
                  <span className="text-twilight-body">
                    {row.score}
                    <span className="text-twilight-faint">/{row.maxScore}</span>
                  </span>
                  <span className="text-twilight-muted">{row.accuracy}% acc</span>
                  <span className="text-twilight-gold">{row.marksPerMinute} marks/min</span>
                </div>
              </div>
            ))}
          </div>
          {pacing.flags.length > 0 && (
            <ul className="space-y-1">
              {pacing.flags.map((flag) => (
                <li
                  key={flag}
                  className="rounded border border-twilight-gold/25 bg-twilight-gold/5 px-2.5 py-1 text-[10.5px] text-twilight-body"
                >
                  {flag}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="glass-card overflow-hidden">
        <SectionHeading index="02" title="30-Minute Interval Time Journey" />
        <div className="p-5">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {pacing.intervals.map((row) => (
              <div
                key={row.index}
                className="rounded-lg border border-twilight-line bg-twilight-sunken p-2"
              >
                <p className="text-center font-mono text-[10px] text-twilight-faint">
                  {row.label}
                </p>
                <div className="mt-1.5 flex h-20 items-end justify-center gap-1">
                  <Bar value={row.correct} max={maxBar} color="#25a244" title={`${row.correct} correct`} />
                  <Bar value={row.incorrect} max={maxBar} color="#d9534f" title={`${row.incorrect} incorrect`} />
                  <Bar value={row.attempted} max={maxBar} color="#4b8fd6" title={`${row.attempted} attempted`} />
                </div>
                <p className="mt-1.5 text-center font-mono text-[10.5px] font-semibold text-twilight-gold">
                  {row.netMarks > 0 ? "+" : ""}
                  {row.netMarks}
                </p>
                <p className="text-center text-[9px] text-twilight-faint">
                  {Math.round(row.timeSec / 60)}m
                </p>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-twilight-muted">
            <Legend color="#25a244" label="Correct" />
            <Legend color="#d9534f" label="Incorrect" />
            <Legend color="#4b8fd6" label="Attempted" />
            <Legend color="rgb(var(--tw-gold))" label="Net marks" />
          </div>
        </div>
      </section>
    </div>
  );
}

function ReattemptTab({
  attemptId,
  analysis,
}: {
  attemptId: string;
  analysis: AnalysisSnapshot;
}) {
  return (
    <section className="glass-card p-5">
      <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-twilight-gold">
        Clean Re-Attempt Mode
      </h2>
      <p className="mt-2 text-[12px] leading-6 text-twilight-muted">
        {analysis.targetCount} questions are waiting (wrong + unattempted). Launch
        the full blind-solving workspace to re-attempt them, tag errors, and add
        questions to your Revision Notebook.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          to={`/analysis/${attemptId}/reattempt`}
          className="cbt-btn-primary px-4 py-2 text-[12px]"
        >
          Launch Clean Re-Attempt Mode ({analysis.targetCount})
        </Link>
        <Link
          to={`/analysis/${attemptId}/reattempt?filter=painful`}
          className="cbt-btn-secondary px-4 py-2 text-[12px]"
        >
          Painful Only ({analysis.painfulQuestions.length})
        </Link>
      </div>
      {analysis.outcome.hasRun && (
        <p className="mt-3 text-[11px] text-twilight-muted">
          Last re-attempt unlocked{" "}
          <strong className="font-mono text-twilight-gold">
            +{analysis.outcome.marksGained}
          </strong>{" "}
          marks.
        </p>
      )}
    </section>
  );
}

function SolutionsTab({
  analysis,
  attempt,
}: {
  analysis: AnalysisSnapshot;
  attempt: AttemptRecord;
}) {
  const [filter, setFilter] = useState<"all" | "correct" | "incorrect" | "unattempted" | "bookmarked">(
    "all",
  );
  const [subject, setSubject] = useState<"all" | Subject>("all");
  const [page, setPage] = useState(0);
  const pageSize = 8;

  const filtered = useMemo(() => {
    let rows = analysis.questions;
    if (filter === "correct") rows = rows.filter((r) => r.status === "correct");
    else if (filter === "incorrect") rows = rows.filter((r) => r.status === "incorrect");
    else if (filter === "unattempted") rows = rows.filter((r) => r.status === "unattempted");
    else if (filter === "bookmarked") rows = rows.filter((r) => r.bookmarked);
    if (subject !== "all") rows = rows.filter((r) => r.subject === subject);
    return rows;
  }, [analysis.questions, filter, subject]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  return (
    <div className="space-y-4">
      <div className="glass-card flex flex-wrap items-center gap-2 p-3">
        {(["all", "correct", "incorrect", "unattempted", "bookmarked"] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => {
              setFilter(item);
              setPage(0);
            }}
            aria-pressed={filter === item}
            className={`rounded-full border px-3 py-1 text-[10.5px] font-semibold capitalize transition-colors ${
              filter === item
                ? "border-twilight-gold bg-twilight-gold text-twilight-bg"
                : "border-twilight-line text-twilight-muted hover:border-twilight-gold/40"
            }`}
          >
            {item}
          </button>
        ))}
        <select
          value={subject}
          onChange={(event) => {
            setSubject(event.target.value as "all" | Subject);
            setPage(0);
          }}
          className="ml-auto rounded border border-twilight-line bg-twilight-surface px-2 py-1 text-[10.5px] text-twilight-ink"
        >
          <option value="all">All subjects</option>
          {SUBJECTS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2.5">
        {pageRows.map((row) => (
          <SolutionCard key={row.qId} row={row} attempt={attempt} />
        ))}
        {pageRows.length === 0 && (
          <p className="glass-card p-4 text-[12px] text-twilight-muted">
            No questions match this filter.
          </p>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={currentPage === 0}
            className="cbt-btn-secondary px-3 py-1.5 text-[11.5px]"
          >
            ← Prev
          </button>
          <span className="font-mono text-[10.5px] text-twilight-muted">
            Page {currentPage + 1} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={currentPage >= totalPages - 1}
            className="cbt-btn-primary px-3 py-1.5 text-[11.5px]"
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}

function SolutionCard({
  row,
  attempt,
}: {
  row: AnalysisQuestion;
  attempt: AttemptRecord;
}) {
  const question = row.question;
  if (!question) {
    return (
      <p className="rounded-lg border border-twilight-line bg-twilight-sunken px-3 py-2 text-[11.5px] text-twilight-muted">
        Q{row.number}: question text is not available on this device.
      </p>
    );
  }

  return (
    <article
      id={`solution-${question.id}`}
      className="overflow-hidden rounded-lg border border-twilight-line bg-twilight-sunken"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-twilight-line px-4 py-2">
        <h3 className="text-[11.5px] font-bold text-twilight-gold">
          Question {row.number}
        </h3>
        <VerdictBadge status={row.status} />
        <span className="rounded border border-twilight-line px-1.5 py-0.5 font-mono text-[10px] text-twilight-muted">
          {row.marks > 0 ? `+${row.marks}` : row.marks}
        </span>
        <span className="text-[10px] text-twilight-faint">
          {question.subject} · {row.chapter} ·{" "}
          {question.type === "single" ? "Single Correct" : "Numerical"}
        </span>
        <span className="ml-auto font-mono text-[10px] text-twilight-faint">
          ⏱ {formatDuration(row.timeSec)}
        </span>
      </div>

      <div className="px-4 py-3">
        <MathText
          text={question.question}
          className="text-[13px] leading-[1.8] text-twilight-ink"
        />

        {question.diagram?.src && (
          <figure className="mt-2 inline-block rounded border border-twilight-line bg-twilight-surface p-2">
            <img
              src={question.diagram.src}
              alt={question.diagram.alt}
              loading="lazy"
              className="max-h-[240px] w-auto object-contain"
            />
          </figure>
        )}

        {question.type === "single" ? (
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {(question.options ?? []).map((option) => {
              const isCorrect = option.id === question.correctAnswer;
              const chosen = row.status !== "unattempted" && row.selectedAnswer === option.id;
              return (
                <li
                  key={option.id}
                  className={`flex items-start gap-2 rounded border px-2.5 py-1.5 text-[12.5px] ${
                    isCorrect
                      ? "border-state-answered/40 bg-state-answered/5"
                      : "border-twilight-line"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${
                      isCorrect
                        ? "border-state-answered bg-state-answered text-white"
                        : "border-twilight-edge text-twilight-muted"
                    }`}
                  >
                    {option.id}
                  </span>
                  <span className="min-w-0 flex-1 pt-0.5 text-twilight-body">
                    {option.diagramRef ? (
                      <span className="flex flex-col items-start gap-1.5">
                        <span className="flex items-center justify-center rounded border border-twilight-line bg-white p-2">
                          <img
                            src={option.diagramRef}
                            alt={`Diagram for option ${option.id}`}
                            loading="lazy"
                            className="max-h-[150px] w-auto object-contain"
                          />
                        </span>
                        {!/^\[diagram option [a-d]\]$/i.test(option.text.trim()) && (
                          <InlineMathText text={option.text} />
                        )}
                      </span>
                    ) : (
                      <InlineMathText text={option.text} />
                    )}
                  </span>
                  {chosen && (
                    <span className="ml-auto text-[9px] uppercase tracking-wide text-twilight-faint">
                      Your answer
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 flex flex-wrap gap-2 text-[12px]">
            <span className="rounded border border-twilight-line bg-twilight-surface px-2.5 py-1">
              Your answer:{" "}
              <strong className="font-mono">{row.selectedAnswer ?? "—"}</strong>
            </span>
            <span className="rounded border border-state-answered/35 bg-state-answered/5 px-2.5 py-1">
              Correct:{" "}
              <strong className="font-mono text-state-answered">
                {question.correctAnswer}
              </strong>
            </span>
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ErrorTagSelector questionId={question.id} attempt={attempt} />
          <Link
            to="/mistakes"
            className="cbt-btn-secondary px-3 py-1.5 text-[11.5px]"
          >
            Mistakes Hub →
          </Link>
        </div>

        {question.solution && (
          <details className="mt-2 rounded border border-twilight-line bg-twilight-surface">
            <summary className="cursor-pointer list-none px-3 py-2 text-[11px] font-semibold text-twilight-ink">
              Show solution
            </summary>
            <MathText
              text={question.solution}
              className="border-t border-twilight-line px-3 py-2 text-[12.5px] leading-[1.8] text-twilight-body"
            />
          </details>
        )}
      </div>
    </article>
  );
}

function ErrorTagSelector({
  questionId,
  attempt,
}: {
  questionId: string;
  attempt: AttemptRecord;
}) {
  const tags: MistakeErrorTag[] = [
    "Conceptual Gap",
    "Formula Forgotten",
    "Silly Mistake",
    "Time Pressure",
    "Misread Question",
  ];
  const [active, setActive] = useState<MistakeErrorTag | null>(null);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[9.5px] uppercase tracking-[0.16em] text-twilight-faint">
        Tag:
      </span>
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          onClick={() => setActive(tag)}
          aria-pressed={active === tag}
          className={`rounded-full border px-2 py-0.5 text-[9.5px] font-medium transition-colors ${
            active === tag
              ? "border-twilight-gold bg-twilight-gold text-twilight-bg"
              : "border-twilight-line text-twilight-muted hover:border-twilight-gold/40"
          }`}
        >
          {tag}
        </button>
      ))}
      <button
        type="button"
        onClick={async () => {
          const { addToRevisionNotebook, mistakeId } = await import("../lib/mistakesStore");
          await addToRevisionNotebook(mistakeId(attempt.testId, questionId)).catch(() => null);
        }}
        className="cbt-btn-secondary px-2.5 py-0.5 text-[9.5px]"
      >
        + Add to Revision Notebook
      </button>
    </div>
  );
}

function SectionHeading({
  index,
  title,
  action,
}: {
  index: string;
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-twilight-line px-5 py-3">
      <div className="flex items-center gap-2.5">
        <span className="font-mono text-[10px] text-twilight-gold/70">{index}</span>
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-twilight-gold">
          {title}
        </h2>
      </div>
      {action}
    </div>
  );
}

function Bar({
  value,
  max,
  color,
  title,
}: {
  value: number;
  max: number;
  color: string;
  title: string;
}) {
  return (
    <div
      title={title}
      className="w-2 rounded-t-[2px]"
      style={{
        height: `${Math.max(2, Math.round((value / max) * 80))}px`,
        backgroundColor: color,
        opacity: value === 0 ? 0.14 : 1,
      }}
    />
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

function VerdictBadge({ status }: { status: AnalysisQuestion["status"] }) {
  const meta = VERDICT_META[status];
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />
      <main className="mx-auto w-full max-w-[1240px] px-5 py-10">{children}</main>
    </div>
  );
}

function AnalysisMessage({ title, message }: { title: string; message: string }) {
  return (
    <PageShell>
      <div className="glass-card max-w-md p-6">
        <h1 className="text-[15px] font-semibold text-twilight-ink">{title}</h1>
        <p className="mt-2 text-[12.5px] leading-6 text-twilight-muted">{message}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link to="/dashboard" className="cbt-btn-primary px-3 py-1.5 text-[12px]">
            Back to dashboard
          </Link>
          <Link to="/pyqs" className="cbt-btn-secondary px-3 py-1.5 text-[12px]">
            Browse PYQ bank
          </Link>
        </div>
      </div>
    </PageShell>
  );
}

function CloudAttemptPanel({ attempt }: { attempt: TestAttempt }) {
  return (
    <PageShell>
      <p className="text-[9.5px] uppercase tracking-[0.3em] text-twilight-gold/70">
        Analysis · Cloud record
      </p>
      <h1 className="mt-1 truncate font-display text-[24px] font-light">
        {attempt.test_title}
      </h1>
      <p className="text-[11px] text-twilight-muted">
        Submitted {attempt.created_at ? new Date(attempt.created_at).toLocaleString() : "—"}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="glass-card p-3">
          <p className="text-[8.5px] uppercase tracking-[0.24em] text-twilight-faint">Score</p>
          <p className="mt-0.5 font-mono text-[18px] font-bold text-twilight-ink">
            {attempt.score} / {attempt.max_score}
          </p>
        </div>
        <div className="glass-card p-3">
          <p className="text-[8.5px] uppercase tracking-[0.24em] text-twilight-faint">Accuracy</p>
          <p className="mt-0.5 font-mono text-[18px] font-bold text-twilight-ink">
            {attempt.accuracy}%
          </p>
        </div>
      </div>
      <div className="mt-4 rounded-lg border border-twilight-line bg-twilight-surface px-4 py-3 text-[12px] leading-6 text-twilight-body">
        This attempt was loaded from the cloud. Full question-wise solutions and
        Clean Re-Attempt Mode need the paper on this device.
      </div>
      <Link to="/dashboard" className="cbt-btn-primary mt-4 inline-flex px-3 py-1.5 text-[12px]">
        Back to dashboard
      </Link>
    </PageShell>
  );
}
