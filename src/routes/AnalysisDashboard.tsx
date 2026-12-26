import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { MathText, InlineMathText } from "../lib/tex";
import { AccountQuotaCard } from "../components/account/AccountQuotaCard";
import { SiteHeader } from "../components/layout/SiteHeader";
import { PanelSkeleton, Skeleton } from "../components/feedback/Skeleton";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { formatDuration } from "../lib/format";
import { getPaperById, loadPaperById } from "../lib/papers";
import { HOSTED_BANK, hostedBankEntry } from "../lib/hostedBank";
import { QuestionImage } from "../components/QuestionImage";
import { ReportIssueButton } from "../components/feedback/ReportIssueButton";
import { getPaper as getStoredPaper } from "../lib/indexedDb";
import {
  getAttemptRecord,
  toNewTestAttempt,
  type AttemptRecord,
} from "../lib/attempts";
import { getTestAttempt, type TestAttempt } from "../lib/supabase";
import { enterFullscreen } from "../lib/fullscreen";
import {
  analysisScoreIdentityHolds,
  buildAnalysis,
  parseTabId,
  percentOrZero,
  solutionBlocks,
  type AnalysisQuestion,
  type AnalysisSnapshot,
  type DashboardTabId,
  type DifficultyRow,
} from "../lib/analytics";
import {
  IntervalJourneyChart,
  QuestionHeatmap,
  RadialGaugeCard,
  SectionPerformanceChart,
  SubjectTimeChart,
  TimeQualityPanel,
  TimingClassificationChart,
  formatMinutes,
} from "../components/analysis/BentoCharts";
import { ScoreTrendChart } from "../components/analysis/ScoreTrendChart";
import {
  DIFFICULTIES,
  checkAuditSolutionCoverage,
  fetchPyqDifficultyAudit,
  getDifficultyOverrides,
  isDifficultyTagged,
  isOfficialPyqPaper,
  mergeDifficultyMaps,
  runPyqDifficultyAudit,
  setDifficultyOverride,
  type Difficulty,
  type PyqDifficultyAudit,
  type SolutionCoverage,
} from "../lib/difficulty";
import { SUBJECTS } from "../lib/scoring";
import type { Paper, Question, Subject } from "../types";
import {
  DEFAULT_REVISION_NOTEBOOK,
  addToRevisionNotebook,
  getMistake,
  mistakeId,
  updateMistake,
  type MistakeErrorTag,
} from "../lib/mistakesStore";
import {
  estimateShiftPercentile,
  getOfficialShiftBands,
  getOfficialShiftBenchmark,
} from "../lib/benchmarks";
import {
  loadPaperSolutions,
  resolveQuestionSolution,
  type QuestionSolution,
} from "../lib/hostedPapers";

type DashboardView =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "cloud"; attempt: TestAttempt }
  | { status: "ready"; attempt: AttemptRecord; paper: Paper };

type TabId = DashboardTabId;

const TABS: Array<{ id: TabId; label: string; badge?: (a: AnalysisSnapshot) => string | null }> = [
  { id: "overview", label: "Overview" },
  { id: "difficulty", label: "Section & Difficulty" },
  { id: "pacing", label: "Time Analysis" },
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

  const activeTab = parseTabId(searchParams.get("tab"));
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
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">Loading attempt analysis…</span>
          <div aria-hidden="true" className="space-y-3">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-2/3 max-w-md" />
            <div className="grid gap-3 sm:grid-cols-3">
              <PanelSkeleton />
              <PanelSkeleton />
              <PanelSkeleton />
            </div>
          </div>
        </div>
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
  const officialPyq = isOfficialPyqPaper(paper);
  const [aiAudit, setAiAudit] = useState<PyqDifficultyAudit | null>(null);
  const [externalSolutions, setExternalSolutions] = useState<Record<
    string,
    QuestionSolution
  > | null>(null);
  const [solutionsLoading, setSolutionsLoading] = useState(false);

  // One-time frozen audit: official PYQs load their locked tags on mount so the
  // Easy / Medium / Hard split and Painful Questions reflect the real audit.
  useEffect(() => {
    if (!officialPyq) {
      setAiAudit(null);
      return;
    }

    let cancelled = false;
    void fetchPyqDifficultyAudit(paper.paperId)
      .then((audit) => {
        if (!cancelled && audit?.locked) setAiAudit(audit);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [officialPyq, paper.paperId]);

  // An audit locks permanently, so the sidecar is loaded before tagging can be
  // offered; `loadPaperSolutions` keeps it in memory for tab switches.
  useEffect(() => {
    if (!officialPyq || aiAudit?.locked) {
      setSolutionsLoading(false);
      return;
    }
    if (activeTab !== "difficulty" && activeTab !== "solutions") return;

    let cancelled = false;
    setSolutionsLoading(true);

    void loadPaperSolutions(paper.paperId)
      .then((map) => {
        if (cancelled) return;
        setExternalSolutions(map);
        setSolutionsLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setExternalSolutions(null);
        setSolutionsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [officialPyq, aiAudit?.locked, activeTab, paper.paperId]);

  const solutionCoverage = useMemo(
    () => checkAuditSolutionCoverage(paper.questions, externalSolutions),
    [paper.questions, externalSolutions],
  );

  const mergedOverrides = useMemo(
    () => mergeDifficultyMaps(aiAudit?.tags, overrides),
    [aiAudit, overrides],
  );

  const analysis = useMemo(
    () => buildAnalysis(paper, attempt, mergedOverrides),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [paper, attempt, mergedOverrides, overridesVersion],
  );
  const { theme } = useTheme();
  const isLight = theme === "light";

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

  // One shared split (REQ-2.2): earned marks, not `marking.correct × count`,
  // so a custom PDF whose marking is not literally +4/-1 cannot drift.
  const correctMarks = analysis.scoreSplit.positiveScore;
  const negativeMarks = analysis.scoreSplit.marksLost;
  // Verified JEE Main 2026 shift matrix first; every other paper keeps the
  // generic score/maxScore curve (Task 2.19).
  const shiftPercentile = estimateShiftPercentile(
    analysis.score,
    paper.title,
    analysis.maxScore,
  );
  const officialBands = getOfficialShiftBands(paper.title, analysis.maxScore);
  const averageBenchmark = getOfficialShiftBenchmark(paper.title, analysis.maxScore)?.isEstimated === true;
  const percentile = Math.max(
    1,
    Math.min(
      99.9,
      Math.round(
        (shiftPercentile ??
          (analysis.score / Math.max(1, analysis.maxScore)) * 100) * 10,
      ) / 10,
    ),
  );
  const pool = 1200000;
  const percentileHigh = Math.min(99.9, percentile + 5);
  const percentileLow = Math.max(1, percentile - 5);
  const bestRank = Math.max(
    1,
    Math.round(((100 - percentileHigh) / 100) * pool),
  );
  const worstRank = Math.max(
    bestRank + 1,
    Math.round(((100 - percentileLow) / 100) * pool),
  );

  const [percentileOpen, setPercentileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1240px] space-y-4 px-5 pb-16 pt-5">
        {/* Top Summary Header */}
        <section
          className={`rounded-2xl border p-5 backdrop-blur ${
            isLight
              ? "border-[#0E74B8]/15 bg-white/75"
              : "border-white/8 bg-[#121C29]/75"
          }`}
        >
          <div className="flex flex-wrap items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.34em] text-twilight-gold/80">
                Analysis · Executive Report
              </p>
              <h1 className="mt-1.5 truncate font-display text-[22px] font-light leading-tight tracking-[-0.02em] sm:text-[26px]">
                {paper.title}
              </h1>
              <p className="mt-1 text-[11.5px] text-twilight-muted">
                Submitted{" "}
                {attempt.submittedAt
                  ? new Date(attempt.submittedAt).toLocaleString()
                  : "at the deadline"}
              </p>
                {paper.answerKeyUrl && <a href={paper.answerKeyUrl} target="_blank" rel="noopener noreferrer"
                  className="mt-1 inline-block text-xs text-twilight-muted underline">NTA answer key</a>}
            </div>

            <Link
              to={`/analysis/${attempt.attemptId}/reattempt`}
              className="cbt-btn-primary w-full px-4 py-2.5 text-[12.5px] sm:w-auto"
            >
              Clean Re-Attempt ({analysis.targetCount})
            </Link>
          </div>
        </section>

        {/* Tier 1 — Hero score and percentile */}
        <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <article className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 p-6 text-white shadow-[0_24px_60px_-24px_rgba(37,99,235,0.55)] md:p-7">
            <p className="text-sm font-semibold uppercase tracking-wider text-white/80">
              Total Score
            </p>
            <p className="mt-4 flex items-baseline gap-2">
              <span className="text-5xl font-extrabold tracking-tight sm:text-6xl">
                {analysis.score}
              </span>
              <span className="text-xl font-semibold text-white/70 sm:text-2xl">
                / {analysis.maxScore}
              </span>
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {presentSubjects.includes("Physics") && (
                <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold text-white/90 backdrop-blur">
                  Phy {subjectScores.Physics}
                </span>
              )}
              {presentSubjects.includes("Chemistry") && (
                <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold text-white/90 backdrop-blur">
                  Chem {subjectScores.Chemistry}
                </span>
              )}
              {presentSubjects.includes("Mathematics") && (
                <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold text-white/90 backdrop-blur">
                  Math {subjectScores.Mathematics}
                </span>
              )}
              <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold text-white/90 backdrop-blur">
                Positive: +{correctMarks} | Lost: -{negativeMarks}
              </span>
              {!analysisScoreIdentityHolds(analysis) && (
                <span className="rounded-full bg-amber-300/25 px-3 py-1 text-sm font-semibold text-amber-50 backdrop-blur">
                  Score check mismatch
                </span>
              )}
            </div>
          </article>

          <article className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 p-6 text-white shadow-[0_24px_60px_-24px_rgba(79,70,229,0.55)] md:p-7">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-semibold uppercase tracking-wider text-white/80">
                Est. Percentile
              </p>
              <button
                type="button"
                onClick={() => setPercentileOpen(true)}
                className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white/90 backdrop-blur transition-colors hover:bg-white/25"
              >
                View &gt;
              </button>
            </div>
            <p className="mt-4 flex items-baseline gap-1.5">
              <span className="text-5xl font-extrabold tracking-tight sm:text-6xl">
                {percentile.toFixed(1)}
              </span>
              <span className="text-xl font-semibold text-white/70 sm:text-2xl">%ile</span>
            </p>
            <div className="mt-6 rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold text-white/90 backdrop-blur">
              Rank ~#{bestRank.toLocaleString()}–#{worstRank.toLocaleString()} · Attempted{" "}
              {analysis.attempted}/{analysis.questions.length}
            </div>
          </article>
        </section>

        {/* Tier 2 — color-coded stat cards */}
        <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <StatCard
            tone="emerald"
            icon="✓"
            label="CORRECT"
            value={String(analysis.correct)}
            pill={`+${correctMarks} marks`}
          />
          <StatCard
            tone="rose"
            icon="✗"
            label="WRONG"
            value={String(analysis.incorrect)}
            pill={`-${negativeMarks} marks lost`}
          />
          <StatCard
            tone="amber"
            icon="—"
            label="SKIPPED"
            value={String(analysis.unattempted)}
            pill={`${percentOrZero(
              analysis.unattempted,
              analysis.questions.length,
            )}% of paper`}
          />
          <StatCard
            tone="sky"
            icon="◎"
            label="ACCURACY"
            value={`${percentOrZero(
              analysis.correct,
              analysis.attempted,
            ).toFixed(2)}%`}
            pill={`${analysis.correct} / ${analysis.attempted} attempted`}
          />
          <StatCard
            tone="violet"
            icon="◷"
            label="TIME TAKEN"
            value={formatMinutes(attempt.timeSeconds)}
            pill={`Avg ${Math.round(
              attempt.timeSeconds / Math.max(1, analysis.questions.length),
            )}s / Q`}
          />
        </section>

        {percentileOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div
              className={`w-full max-w-sm rounded-2xl border p-5 ${
                isLight
                  ? "border-[#0E74B8]/20 bg-white text-[#0E2238]"
                  : "border-white/10 bg-[#121C29] text-twilight-ink"
              }`}
            >
              <h3 className="text-[14px] font-bold">Estimated Percentile Band</h3>
              {officialBands ? (
                <>
                  <p className="mt-2 text-[12px] leading-6 text-twilight-muted">
                    Your score of {analysis.score}/{analysis.maxScore} maps to{" "}
                    <strong className="text-twilight-gold">
                      {percentile.toFixed(1)}%ile
                    </strong>{" "}
                    {averageBenchmark
                      ? " using the average marks from earlier shifts in the same session."
                      : " using the available marks table for this shift."}
                  </p>
                  <table className="mt-3 w-full text-[11px]">
                    <thead>
                      <tr className="text-twilight-muted">
                        <th className="py-1 text-left font-semibold">%ile</th>
                        <th className="py-1 text-right font-semibold">Marks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {officialBands
                        .filter((band) =>
                          [99.9, 99.5, 99, 98, 95, 92, 90].includes(band.percentile),
                        )
                        .map((band) => (
                          <tr
                            key={band.percentile}
                            className="border-t border-twilight-line"
                          >
                            <td className="py-1">{band.percentile}%ile</td>
                            <td className="py-1 text-right font-mono">
                              {band.marks}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-[10px] text-twilight-faint">
                    This is an estimate, not an official NTA percentile.
                  </p>
                </>
              ) : (
                <p className="mt-2 text-[12px] leading-6 text-twilight-muted">
                  Based on your score of {analysis.score}/{analysis.maxScore}, your
                  estimated percentile band is{" "}
                  <strong className="text-twilight-gold">
                    {percentileLow.toFixed(1)} – {percentileHigh.toFixed(1)}
                  </strong>
                  . This is an approximation, not an official NTA result.
                </p>
              )}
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

        {/* Floating pill tab bar */}
        <nav
          className={`overflow-x-auto rounded-full border p-1.5 shadow-lg ${
            isLight
              ? "border-[#0E74B8]/20 bg-white/70 shadow-[#0E74B8]/5 backdrop-blur-xl"
              : "border-white/8 bg-[#121C29] shadow-black/30"
          }`}
        >
          <div className="flex min-w-max gap-1">
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              const badge = tab.badge?.(analysis);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTab(tab.id)}
                  aria-pressed={active}
                  className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[11.5px] transition-colors ${
                    active
                      ? isLight
                        ? "bg-[#0E2238] font-semibold text-white"
                        : "bg-[#D8B586] font-semibold text-[#0B121B]"
                      : "text-twilight-muted hover:text-twilight-ink"
                  }`}
                >
                  {tab.label}
                  {badge && (
                    <span
                      className={`ml-1.5 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] ${
                        active
                          ? isLight
                            ? "bg-white/20 text-white"
                            : "bg-black/10 text-[#0B121B]"
                          : "bg-twilight-gold/15 text-twilight-gold"
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Tab content */}
        {activeTab === "overview" && (
          <OverviewBentoTab
            analysis={analysis}
            jumpToQuestion={jumpToQuestion}
            activeAttemptId={attempt.attemptId}
          />
        )}
        {activeTab === "difficulty" && (
          <DifficultyTab
            analysis={analysis}
            taggable={!isDifficultyTagged(paper)}
            paper={paper}
            attempt={attempt}
            onTag={onTag}
            overridesVersion={overridesVersion}
            officialPyq={officialPyq}
            aiAudit={aiAudit}
            solutionsLoading={solutionsLoading}
            solutionCoverage={solutionCoverage}
            externalSolutions={externalSolutions}
            onAudit={(audit) => setAiAudit(audit)}
          />
        )}
        {activeTab === "pacing" && (
          <TimeAnalysisTab analysis={analysis} jumpToQuestion={jumpToQuestion} />
        )}
        {activeTab === "reattempt" && (
          <ReattemptTab attemptId={attempt.attemptId} analysis={analysis} />
        )}
        {activeTab === "solutions" && (
          <SolutionsTab
            analysis={analysis}
            attempt={attempt}
            paperId={paper.paperId}
          />
        )}

        <AccountQuotaCard attempt={toNewTestAttempt(attempt)} />

        <p className="text-[10px] text-twilight-faint">
          Attempt {attempt.attemptId} · session {attempt.session.paperId}
        </p>
      </main>
    </div>
  );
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
  pill: string;
}) {
  const { theme } = useTheme();
  const styles = STAT_TONES[tone][theme === "light" ? "light" : "dark"];

  return (
    <div
      className={`rounded-2xl border p-4 shadow-sm transition-transform hover:-translate-y-0.5 ${styles.card}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p
          className={`pt-1 text-[9px] font-bold uppercase tracking-[0.16em] ${styles.value}`}
        >
          {label}
        </p>
        <span
          aria-hidden
          className={`flex h-8 w-8 items-center justify-center rounded-lg text-[14px] ${styles.icon}`}
        >
          {icon}
        </span>
      </div>
      <p className={`mt-2 text-3xl font-bold tracking-tight ${styles.value}`}>
        {value}
      </p>
      <span
        className={`mt-3 inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-semibold ${styles.pill}`}
      >
        {pill}
      </span>
    </div>
  );
}

function OverviewBentoTab({
  analysis,
  jumpToQuestion,
  activeAttemptId,
}: {
  analysis: AnalysisSnapshot;
  jumpToQuestion: (qId: string) => void;
  activeAttemptId?: string;
}) {
  return (
    <div className="space-y-5">
      <ScoreTrendChart activeAttemptId={activeAttemptId} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <SectionPerformanceChart analysis={analysis} />
        </div>
        <div className="lg:col-span-4">
          <RadialGaugeCard analysis={analysis} />
        </div>
      </div>
      <QuestionHeatmap analysis={analysis} jumpToQuestion={jumpToQuestion} />
    </div>
  );
}

function TimeAnalysisTab({
  analysis,
  jumpToQuestion,
}: {
  analysis: AnalysisSnapshot;
  jumpToQuestion: (qId: string) => void;
}) {
  return (
    <div className="space-y-5">
      <TimingClassificationChart
        analysis={analysis}
        jumpToQuestion={jumpToQuestion}
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <TimeQualityPanel analysis={analysis} />
        <SubjectTimeChart analysis={analysis} />
      </div>
      <IntervalJourneyChart analysis={analysis} />
    </div>
  );
}

function DifficultyTab({
  analysis,
  taggable,
  paper,
  attempt,
  onTag,
  officialPyq,
  aiAudit,
  solutionsLoading,
  solutionCoverage,
  externalSolutions,
  onAudit,
}: {
  analysis: AnalysisSnapshot;
  taggable: boolean;
  paper: Paper;
  attempt: AttemptRecord;
  onTag: (questionId: string, difficulty: Difficulty) => void;
  overridesVersion: number;
  officialPyq: boolean;
  aiAudit: PyqDifficultyAudit | null;
  solutionsLoading: boolean;
  solutionCoverage: SolutionCoverage;
  externalSolutions: Record<string, QuestionSolution> | null;
  onAudit: (audit: PyqDifficultyAudit) => void;
}) {
  const [tagging, setTagging] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const locked = aiAudit?.locked === true;
  const coverageNote = `Upload solutions first (${solutionCoverage.coveredCount}/${solutionCoverage.totalCount} available)`;

  const startAudit = async () => {
    if (locked || auditing || solutionsLoading || !solutionCoverage.ready) return;
    setAuditing(true);
    setAuditError(null);
    try {
      // Solutions give Gemini the full 4-factor rubric (concepts, length,
      // depth, calculation); the sidecar is optional.
      const audit = await runPyqDifficultyAudit(paper, externalSolutions);
      onAudit(audit);
    } catch (error) {
      setAuditError(
        error instanceof Error
          ? error.message
          : "Difficulty audit failed. Please try again.",
      );
    } finally {
      setAuditing(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="glass-card overflow-hidden">
        <SectionHeading
          index="01"
          title="Difficulty Analysis"
          action={
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[10.5px] text-twilight-muted">
                Easy marks left on the table:{" "}
                <strong className="font-mono text-twilight-gold">
                  +{analysis.easyMarksLeft}
                </strong>
              </span>
              {officialPyq && (
                <>
                  {!locked && <span className="text-[10px] text-twilight-faint">New difficulty audits are temporarily unavailable.</span>}
                  <button
                    type="button"
                    onClick={() => void startAudit()}
                    disabled={
                      locked || auditing || solutionsLoading || !solutionCoverage.ready
                    }
                    aria-disabled={
                      locked || auditing || solutionsLoading || !solutionCoverage.ready
                    }
                    title={
                      !locked && !solutionsLoading && !solutionCoverage.ready
                        ? coverageNote
                        : undefined
                    }
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10.5px] font-semibold transition-colors ${
                      locked
                        ? "cursor-default border-twilight-line bg-twilight-sunken text-twilight-muted"
                        : "border-twilight-gold/40 bg-twilight-gold/10 text-twilight-gold hover:bg-twilight-gold/20 disabled:cursor-not-allowed disabled:opacity-70"
                    }`}
                  >
                    {locked && (
                      <span
                        aria-hidden
                        className="h-1.5 w-1.5 rounded-full bg-current opacity-70"
                      />
                    )}
                    {locked
                      ? "Tags Locked"
                      : solutionsLoading
                        ? "Checking solutions..."
                        : auditing
                          ? "Auditing..."
                          : solutionCoverage.ready
                            ? "Tag Questions"
                            : "Solutions Required to Tag"}
                  </button>
                  {!locked && !solutionsLoading && !solutionCoverage.ready && (
                    <span className="text-[10px] text-twilight-faint">
                      {coverageNote}
                    </span>
                  )}
                </>
              )}
            </div>
          }
        />
        {auditError && (
          <p className="border-b border-twilight-line bg-state-not-answered/10 px-5 py-2 text-[11px] text-state-not-answered">
            {auditError}
          </p>
        )}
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
                <strong className="font-mono text-twilight-gold">
                  +{analysis.swing.total} recoverable marks
                </strong>{" "}
                · +{analysis.easyMarksLeft} easy marks left on the table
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
                onClick={() => void enterFullscreen()}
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
          onClick={() => void enterFullscreen()}
          className="cbt-btn-primary px-4 py-2 text-[12px]"
        >
          Launch Clean Re-Attempt Mode ({analysis.targetCount})
        </Link>
        <Link
          to={`/analysis/${attemptId}/reattempt?filter=painful`}
          onClick={() => void enterFullscreen()}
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
  paperId,
}: {
  analysis: AnalysisSnapshot;
  attempt: AttemptRecord;
  paperId: string;
}) {
  const [filter, setFilter] = useState<"all" | "correct" | "incorrect" | "unattempted" | "bookmarked">(
    "all",
  );
  const [subject, setSubject] = useState<"all" | Subject>("all");
  const [page, setPage] = useState(0);
  const [solutions, setSolutions] = useState<Record<
    string,
    QuestionSolution
  > | null>(null);
  const [solutionsLoading, setSolutionsLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const pageSize = 8;

  // Lazy: the sidecar is only requested once this tab is actually open.
  useEffect(() => {
    let cancelled = false;
    setSolutionsLoading(true);
    setSolutions(null);

    void loadPaperSolutions(paperId)
      .then((map) => {
        if (cancelled) return;
        setSolutions(map);
        setSolutionsLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setSolutions(null);
          setSolutionsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [paperId, retry]);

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

      {solutionsLoading && (
        <p className="text-[10.5px] text-twilight-faint">
          Loading worked solutions…
        </p>
      )}
      {!solutionsLoading && !solutions && hostedBankEntry(paperId)?.solutionPath && (
        <p role="status">Worked solutions could not be loaded.{" "}
          <button className="underline" onClick={() => setRetry(value => value + 1)}>Retry solutions</button>
        </p>
      )}

      <div className="space-y-2.5">
        {pageRows.map((row) => (
          <SolutionCard
            key={row.qId}
            row={row}
            attempt={attempt}
            paperId={paperId}
            solutions={solutions}
          />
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
  paperId,
  solutions,
}: {
  row: Pick<AnalysisQuestion, "question" | "number" | "chapter"> & Partial<AnalysisQuestion>;
  attempt?: AttemptRecord;
  paperId: string;
  solutions: Record<string, QuestionSolution> | null;
}) {
  const question = row.question;
  if (!question) {
    return (
      <p className="rounded-lg border border-twilight-line bg-twilight-sunken px-3 py-2 text-[11.5px] text-twilight-muted">
        Q{row.number}: question text is not available on this device.
      </p>
    );
  }

  const resolved = resolveQuestionSolution(solutions, question);

  return (
    <article
      id={`solution-${question.id}`}
      className="overflow-hidden rounded-lg border border-twilight-line bg-twilight-sunken"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-twilight-line px-4 py-2">
        <h3 className="text-[11.5px] font-bold text-twilight-gold">
          Question {row.number}
        </h3>
        <ReportIssueButton category="question_error" context={{ paperId, questionNumber: row.number, source: attempt?.testSource === "custom_pdf" ? "custom_pdf" : "pyq" }} label={`Report question ${row.number}`} />
        {row.status && <VerdictBadge status={row.status} />}
        {row.marks !== undefined && <span className="rounded border border-twilight-line px-1.5 py-0.5 font-mono text-[10px] text-twilight-muted">
          {row.marks > 0 ? `+${row.marks}` : row.marks}
        </span>}
        <span className="text-[10px] text-twilight-faint">
          {question.subject} · {row.chapter} ·{" "}
          {question.type === "single" ? "Single Correct" : "Numerical"}
        </span>
        {row.timeSec !== undefined && <span className="ml-auto font-mono text-[10px] text-twilight-faint">
          ◷ {formatDuration(row.timeSec)}
        </span>}
      </div>

      <div className="px-4 py-3">
        {!question.imageStatementOnly && <MathText
          text={question.question}
          className="text-[13px] leading-[1.8] text-twilight-ink"
        />}

        {question.diagram?.src && (
          <figure className="mt-2 inline-block rounded border border-twilight-line bg-twilight-surface p-2">
            <QuestionImage
              src={question.diagram.src}
              alt={question.diagram.alt}
              loading="lazy"
              className={question.imageStatementOnly ? "h-auto w-full object-contain" : "max-h-[240px] w-auto object-contain"}
            />
          </figure>
        )}

        {question.type === "single" ? (
          <>
          <p className="mt-2 text-[12px] font-semibold">Correct answer: {question.bonus ? "Dropped — full credit" : [...new Set([question.correctAnswer, ...(question.acceptedAnswers ?? [])])].join(" or ")}</p>
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {(question.options ?? []).map((option) => {
              const isCorrect = Boolean(question.bonus) || option.id === question.correctAnswer ||
                Boolean(question.acceptedAnswers?.includes(option.id));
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
                    {question.imageStatementOnly ? option.id : option.diagramRef ? (
                      <span className="flex flex-col items-start gap-1.5">
                        <span className="flex items-center justify-center rounded border border-twilight-line bg-white p-2">
                          <img
                            src={option.diagramRef}
                            alt={`Diagram for option ${option.id}`}
                            loading="lazy"
                            className="max-h-[150px] w-auto object-contain"
                          />
                        </span>
                        {!option.imageOnly && !/^\[diagram option [a-d]\]$/i.test(option.text.trim()) && (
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
          </>
        ) : (
          <p className="mt-2 flex flex-wrap gap-2 text-[12px]">
            <span className="rounded border border-twilight-line bg-twilight-surface px-2.5 py-1">
              Your answer:{" "}
              <strong className="font-mono">{row.selectedAnswer ?? "—"}</strong>
            </span>
            <span className="rounded border border-state-answered/35 bg-state-answered/5 px-2.5 py-1">
              Correct:{" "}
              <strong className="font-mono text-state-answered">
                {question.bonus ? "Dropped — full credit" : [question.correctAnswer, ...(question.acceptedAnswers ?? [])].join(" or ")}
              </strong>
            </span>
          </p>
        )}

        {attempt && <div className="mt-3 flex flex-wrap items-center gap-2">
          <ErrorTagSelector
            question={question}
            attempt={attempt}
            questionNumber={row.number}
            solution={resolved.solution}
          />
          <Link
            to="/mistakes"
            className="cbt-btn-secondary px-3 py-1.5 text-[11.5px]"
          >
            Mistakes Hub →
          </Link>
        </div>}

        {(resolved.solution || resolved.solutionDiagrams.length > 0) && (
          <details className="mt-2 rounded border border-twilight-line bg-twilight-surface">
            <summary className="cursor-pointer list-none px-3 py-2 text-[11px] font-semibold text-twilight-ink">
              Show solution
            </summary>
            <div className="border-t border-twilight-line px-3 py-2 text-[12.5px] leading-[1.8] text-twilight-body">
              {resolved.keyConcept && (
                <p className="mb-2 inline-flex rounded-full border border-twilight-gold/35 bg-twilight-gold/10 px-2 py-0.5 text-[9.5px] font-semibold text-twilight-gold">
                  Key idea · {resolved.keyConcept}
                </p>
              )}
              {solutionBlocks(resolved.solution).map((block, index) =>
                block.kind === "text" ? (
                  <MathText key={`text-${index}`} text={block.text} />
                ) : (
                  <div key={`table-${index}`} className="my-2 overflow-x-auto">
                    <table className="w-full border-collapse text-[12px]">
                      <thead>
                        <tr>
                          {block.head.map((cell, cellIndex) => (
                            <th
                              key={`head-${cellIndex}`}
                              className="border border-twilight-line px-2 py-1 text-left font-semibold"
                            >
                              <MathText text={cell} />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {block.rows.map((row, rowIndex) => (
                          <tr key={`row-${rowIndex}`}>
                            {row.map((cell, cellIndex) => (
                              <td
                                key={`cell-${cellIndex}`}
                                className="border border-twilight-line px-2 py-1 align-top"
                              >
                                <MathText text={cell} />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ),
              )}
              {resolved.solutionDiagrams.length > 0 && (
                <div className="mt-2 space-y-2">
                  {resolved.solutionDiagrams.map((src, index) => (
                    <figure
                      key={`${src}-${index}`}
                      className="rounded-lg border border-twilight-line bg-white p-2"
                    >
                      <img
                        src={src}
                        alt={`Solution diagram ${index + 1} for Q${row.number}`}
                        loading="lazy"
                        className="max-h-[420px] w-auto max-w-full object-contain"
                      />
                    </figure>
                  ))}
                </div>
              )}
            </div>
          </details>
        )}
      </div>
    </article>
  );
}

function ErrorTagSelector({
  question,
  attempt,
  questionNumber,
  solution,
}: {
  question: Question;
  attempt: AttemptRecord;
  questionNumber: number;
  solution: string;
}) {
  const tags: MistakeErrorTag[] = [
    "Conceptual Gap",
    "Formula Forgotten",
    "Silly Mistake",
    "Time Pressure",
    "Misread Question",
  ];
  const [active, setActive] = useState<MistakeErrorTag | null>(null);
  const [inNotebook, setInNotebook] = useState(false);
  const id = mistakeId(attempt.testId, question.id);

  // Hydrate the saved tag and notebook flag on mount; a click always wins if
  // it lands first.
  useEffect(() => {
    let cancelled = false;
    void getMistake(id)
      .then((entry) => {
        if (cancelled) return;
        setActive((prev) => (prev === null ? (entry?.errorTag ?? null) : prev));
        setInNotebook(
          Boolean(
            entry?.notebookIds?.includes(DEFAULT_REVISION_NOTEBOOK),
          ),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id]);

  const select = (tag: MistakeErrorTag) => {
    setActive(tag);
    void updateMistake(id, { errorTag: tag }).catch(() => null);
  };

  // Works for correct answers too: the seed lets the store create the entry.
  const addToNotebook = () => {
    setInNotebook(true);
    void addToRevisionNotebook(id, {
      questionId: question.id,
      testId: attempt.testId,
      testTitle: attempt.testTitle,
      subject: question.subject,
      chapter: question.chapter,
      difficulty: question.difficulty,
      questionSnapshot: {
        statement: question.question,
        options: Array.isArray(question.options) ? question.options : [],
        correctAnswer: question.correctAnswer,
        diagramRef: question.diagram?.src ?? null,
        questionNumber,
        solution,
      },
    })
      .then((entry) => setInNotebook(Boolean(entry)))
      .catch(() => setInNotebook(false));
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[9.5px] uppercase tracking-[0.16em] text-twilight-faint">
        Tag:
      </span>
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          onClick={() => select(tag)}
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
        onClick={addToNotebook}
        disabled={inNotebook}
        aria-pressed={inNotebook}
        className="cbt-btn-secondary px-2.5 py-0.5 text-[9.5px] disabled:cursor-default disabled:opacity-70"
      >
        {inNotebook ? "Added to Revision Notebook" : "+ Add to Revision Notebook"}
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
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1240px] px-5 py-10">{children}</main>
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
          <Link to="/analytics" className="cbt-btn-secondary px-3 py-1.5 text-[12px]">
            Open analytics
          </Link>
        </div>
      </div>
    </PageShell>
  );
}

function CloudAttemptPanel({ attempt }: { attempt: TestAttempt }) {
  const payload = attempt.responses_json;
  const id = payload && !Array.isArray(payload) ? payload.testId : undefined;
  const entry = typeof id === "string" ? hostedBankEntry(id)
    : attempt.test_source === "pyq" ? HOSTED_BANK.find(item => item.title === attempt.test_title) : undefined;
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
      {entry ? <CloudPaperSolutions key={entry.paperId} paperId={entry.paperId} /> : <div className="mt-4 rounded-lg border border-twilight-line bg-twilight-surface px-4 py-3 text-[12px] leading-6 text-twilight-body">
        This attempt was loaded from the cloud. Full question-wise solutions and
        Clean Re-Attempt Mode need the paper on this device.
      </div>}
      <Link to="/dashboard" className="cbt-btn-primary mt-4 inline-flex px-3 py-1.5 text-[12px]">
        Back to dashboard
      </Link>
    </PageShell>
  );
}

function CloudPaperSolutions({ paperId }: { paperId: string }) {
  const [paper, setPaper] = useState<Paper | null>(null);
  const [solutions, setSolutions] = useState<Record<string, QuestionSolution> | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([loadPaperById(paperId), loadPaperSolutions(paperId)])
      .then(([loaded, worked]) => {
        if (active) { setPaper(loaded); setSolutions(worked); }
      })
      .catch(() => { if (active) setSolutions(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [paperId, retry]);
  const question = paper?.questions[index];
  return <section aria-label="Paper solutions" className="mt-4 space-y-3">
    {loading ? <p>Loading paper solutions…</p> : (!paper || !solutions) &&
      <button className="cbt-btn-secondary" onClick={() => setRetry(value => value + 1)}>Retry loading worked solutions</button>}
    {paper && question && <>
      <label>Review question{" "}<select value={index} onChange={event => setIndex(Number(event.target.value))}>
        {paper.questions.map((q, i) => <option key={q.id} value={i}>Q{q.questionNumber ?? i + 1} · {q.subject}</option>)}
      </select></label>
      <SolutionCard paperId={paperId} row={{ question, number: question.questionNumber ?? index + 1, chapter: question.chapter }} solutions={solutions} />
    </>}
  </section>;
}
