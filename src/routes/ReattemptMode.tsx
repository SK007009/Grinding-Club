import { useEffect, useMemo, useState, type ReactNode } from "react";
import { QuestionImage } from "../components/QuestionImage";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { InlineMathText, MathText } from "../lib/tex";
import { formatClock, formatDuration } from "../lib/format";
import { getPaperById, loadPaperById } from "../lib/papers";
import { getPaper as getStoredPaper } from "../lib/indexedDb";
import type { Paper, Subject } from "../types";
import {
  buildAnalysis,
  type AnalysisQuestion,
} from "../lib/analytics";
import { getDifficultyOverrides } from "../lib/difficulty";
import {
  loadPaperSolutions,
  resolveQuestionSolution,
  type QuestionSolution,
} from "../lib/hostedPapers";
import { isCorrectAnswer } from "../lib/scoring";
import { markingForQuestion } from "../lib/paperRules";
import {
  getAttemptRecord,
  updateAttemptRecord,
  type AttemptRecord,
  type ReattemptAnswer,
  type ReattemptSummary,
} from "../lib/attempts";
import {
  DEFAULT_REVISION_NOTEBOOK,
  addToRevisionNotebook,
  getMistake,
  mistakeId,
  recordReattemptOutcome,
  type MistakeErrorTag,
} from "../lib/mistakesStore";

type Filter = "all" | "wrong" | "unattempted" | "painful";
type SubjectFilter = "all" | Subject;

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All Wrong & Unattempted" },
  { id: "wrong", label: "Wrong Only" },
  { id: "unattempted", label: "Unattempted Only" },
  { id: "painful", label: "Painful Only" },
];

const ERROR_TAGS: MistakeErrorTag[] = [
  "Silly Mistake",
  "Conceptual Gap",
  "Formula Forgotten",
  "Time Pressure",
  "Misread Question",
];

const SUBJECT_FILTERS: SubjectFilter[] = [
  "all",
  "Physics",
  "Chemistry",
  "Mathematics",
];

interface FreshSolve {
  answer: string | null;
  status: "correct" | "incorrect" | "unattempted";
  errorTag: MistakeErrorTag | null;
  timeSec: number;
  revealed: boolean;
}

export default function ReattemptMode() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const [searchParams] = useSearchParams();
  const initialFilter = searchParams.get("filter");

  const [attempt, setAttempt] = useState<AttemptRecord | null>(null);
  const [paper, setPaper] = useState<Paper | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>(
    initialFilter === "painful" || initialFilter === "wrong" || initialFilter === "unattempted"
      ? initialFilter
      : "all",
  );
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>("all");
  const [solves, setSolves] = useState<Record<string, FreshSolve>>({});
  const [index, setIndex] = useState(0);
  const [selection, setSelection] = useState("");
  const [elapsed, setElapsed] = useState<Record<string, number>>({});
  const [notebook, setNotebook] = useState<Record<string, boolean>>({});
  const [solutions, setSolutions] = useState<Record<
    string,
    QuestionSolution
  > | null>(null);

  useEffect(() => {
    let cancelled = false;

    const resolve = async () => {
      if (!attemptId) {
        setError("No attempt id was supplied.");
        return;
      }

      // One read path (REQ-1.1): never parse `cbt_attempts_history` here.
      const record = getAttemptRecord(attemptId);

      if (!record) {
        setError(
          "Clean Re-Attempt Mode needs an attempt saved on this device. Open the attempt analysis first.",
        );
        return;
      }

      let resolved = getPaperById(record.testId);
      if (!resolved) resolved = await loadPaperById(record.testId).catch(() => null);
      if (!resolved) {
        const stored = await getStoredPaper(record.testId).catch(() => undefined);
        if (stored) {
          resolved = {
            paperId: stored.id,
            title: stored.title,
            durationMinutes: record.durationMinutes,
            marking: { correct: 4, incorrect: -1, unattempted: 0 },
            questions: stored.questions,
          };
        }
      }

      if (cancelled) return;
      if (!resolved) {
        setError(
          "The paper behind this attempt is not available on this device anymore.",
        );
        return;
      }

      const summary = record.reattemptResults?.[record.attemptId];
      if (summary?.answers) {
        const restored: Record<string, FreshSolve> = {};
        for (const [qId, entry] of Object.entries(summary.answers)) {
          restored[qId] = {
            answer: entry.answer,
            status: entry.status,
            errorTag: (entry.errorTag as MistakeErrorTag | null) ?? null,
            timeSec: entry.timeSec,
            revealed: true,
          };
        }
        setSolves(restored);
      }

      setAttempt(record);
      setPaper(resolved);

      // External solutions are lazy and never required for the blind gate.
      void loadPaperSolutions(resolved.paperId).then((map) => {
        if (!cancelled) setSolutions(map);
      });
    };

    void resolve();
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  const analysis = useMemo(
    () =>
      attempt && paper
        ? buildAnalysis(paper, attempt, getDifficultyOverrides(attempt.testId))
        : null,
    [attempt, paper],
  );

  const queue = useMemo<AnalysisQuestion[]>(() => {
    if (!analysis) return [];
    const base =
      filter === "painful"
        ? analysis.painfulQuestions
        : analysis.questions.filter((row) => row.status !== "correct");

    const byVerdict =
      filter === "wrong"
        ? base.filter((row) => row.status === "incorrect")
        : filter === "unattempted"
          ? base.filter((row) => row.status === "unattempted")
          : base;

    return subjectFilter === "all"
      ? byVerdict
      : byVerdict.filter((row) => row.subject === subjectFilter);
  }, [analysis, filter, subjectFilter]);

  // Reopening a re-attempt must show questions already saved to the revision
  // notebook as such, not offer to add them again (REQ-8.2).
  useEffect(() => {
    if (!attempt || queue.length === 0) return;
    let cancelled = false;

    void Promise.all(
      queue.map(async (row) => {
        const entry = await getMistake(
          mistakeId(attempt.testId, row.qId),
        ).catch(() => undefined);
        return [
          row.qId,
          entry?.notebookIds?.includes(DEFAULT_REVISION_NOTEBOOK) ?? false,
        ] as const;
      }),
    ).then((entries) => {
      if (cancelled) return;
      // A click made while loading wins over the stored flag.
      setNotebook((prev) => ({ ...Object.fromEntries(entries), ...prev }));
    });

    return () => {
      cancelled = true;
    };
  }, [queue, attempt]);

  const current = queue[Math.min(index, Math.max(queue.length - 1, 0))];
  const resolvedSolution = current
    ? resolveQuestionSolution(solutions, {
        id: current.qId,
        questionNumber: current.number,
        solution: current.question?.solution ?? "",
      })
    : null;

  // Per-question stopwatch: fresh eyes only until the answer is revealed.
  useEffect(() => {
    if (!current) return;
    const solved = solves[current.qId];
    if (solved?.revealed) return;

    const timer = window.setInterval(() => {
      setElapsed((prev) => ({
        ...prev,
        [current.qId]: (prev[current.qId] ?? solved?.timeSec ?? 0) + 1,
      }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [current?.qId, solves[current?.qId ?? ""]?.revealed]);

  useEffect(() => {
    setSelection(solves[current?.qId ?? ""]?.answer ?? "");
  }, [current?.qId, solves]);

  if (error) {
    return (
      <PageShell>
        <div className="glass-card max-w-md p-6">
          <h1 className="text-[15px] font-semibold text-twilight-ink">
            Re-attempt unavailable
          </h1>
          <p className="mt-2 text-[12.5px] leading-6 text-twilight-muted">
            {error}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              to={attemptId ? `/analysis/${attemptId}` : "/dashboard"}
              className="cbt-btn-primary px-3 py-1.5 text-[12px]"
            >
              Back to analysis
            </Link>
            <Link
              to="/pyqs"
              className="cbt-btn-secondary px-3 py-1.5 text-[12px]"
            >
              Browse PYQ bank
            </Link>
          </div>
        </div>
      </PageShell>
    );
  }

  if (!attempt || !paper || !analysis) {
    return (
      <PageShell>
        <p className="text-[13px] text-twilight-muted">
          Opening Clean Re-Attempt Mode…
        </p>
      </PageShell>
    );
  }

  const answeredCount = Object.values(solves).filter(
    (solve) => solve.revealed,
  ).length;
  const freshMarksFor = (qId: string, status: FreshSolve["status"]) => {
    const question = paper.questions.find((q) => q.id === qId);
    if (!question) return 0;
    const marking = markingForQuestion(paper, question);
    return status === "correct" ? marking.correct :
      status === "incorrect" ? marking.incorrect : marking.unattempted;
  };
  const gained = Object.entries(solves).reduce((total, [qId, solve]) => {
    const original = analysis.questions.find((row) => row.qId === qId);
    const fresh = freshMarksFor(qId, solve.status);
    return total + Math.max(0, fresh - (original?.marks ?? 0));
  }, 0);

  const persist = (nextSolves: Record<string, FreshSolve>) => {
    setSolves(nextSolves);

    const answers: Record<string, ReattemptAnswer> = {};
    let score = 0;
    let correct = 0;
    let incorrect = 0;
    let unattempted = 0;
    let timeSeconds = 0;
    let marksGained = 0;

    for (const [qId, solve] of Object.entries(nextSolves)) {
      if (!solve.revealed) continue;
      const original = analysis.questions.find((row) => row.qId === qId);
      const freshMarks = freshMarksFor(qId, solve.status);

      score += freshMarks;
      if (solve.status === "correct") correct += 1;
      else if (solve.status === "incorrect") incorrect += 1;
      else unattempted += 1;
      timeSeconds += solve.timeSec;
      marksGained += Math.max(0, freshMarks - (original?.marks ?? 0));

      answers[qId] = {
        answer: solve.answer,
        status: solve.status,
        timeSec: solve.timeSec,
        errorTag: solve.errorTag,
      };
    }

    const summary: ReattemptSummary = {
      attemptId: attempt.attemptId,
      submittedAt: Date.now(),
      score,
      maxScore: analysis.maxScore,
      correct,
      incorrect,
      unattempted,
      timeSeconds,
      marksGained,
      answers,
    };

    updateAttemptRecord(attempt.attemptId, (record) => ({
      ...record,
      reattemptResults: {
        ...record.reattemptResults,
        [record.attemptId]: summary,
      },
    }));
  };

  const reveal = (mode: "check" | "skip") => {
    if (!current) return;

    const timeSec = elapsed[current.qId] ?? 0;
    const status: FreshSolve["status"] =
      mode === "skip"
        ? "unattempted"
        : current.question && isCorrectAnswer(current.question, selection)
          ? "correct"
          : "incorrect";

    const next: Record<string, FreshSolve> = {
      ...solves,
      [current.qId]: {
        answer: mode === "skip" ? null : selection || null,
        status,
        errorTag: solves[current.qId]?.errorTag ?? null,
        timeSec,
        revealed: true,
      },
    };

    persist(next);
    void recordReattemptOutcome(
      mistakeId(attempt.testId, current.qId),
      status === "correct",
    ).catch(() => {});
  };

  const setTag = (tag: MistakeErrorTag) => {
    if (!current) return;
    const existing = solves[current.qId];
    if (!existing) return;
    const next: Record<string, FreshSolve> = {
      ...solves,
      [current.qId]: { ...existing, errorTag: tag },
    };
    persist(next);
    void recordReattemptOutcome(
      mistakeId(attempt.testId, current.qId),
      existing.status === "correct",
      tag,
    ).catch(() => {});
  };

  const addNotebook = async () => {
    if (!current) return;
    const updated = await addToRevisionNotebook(
      mistakeId(attempt.testId, current.qId),
    ).catch(() => null);
    if (updated) setNotebook((prev) => ({ ...prev, [current.qId]: true }));
  };

  const solved = current ? solves[current.qId] : undefined;

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1240px] space-y-4 px-5 pb-16 pt-5">
        <section className="glass-card p-5">
          <div className="flex flex-wrap items-start gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[9.5px] font-medium uppercase tracking-[0.32em] text-twilight-gold/80">
                Clean Re-Attempt · Twilight Horizon
              </p>
              <h1 className="mt-1.5 truncate font-display text-[22px] font-light tracking-[-0.02em]">
                {paper.title}
              </h1>
              <p className="mt-1 text-[11.5px] text-twilight-muted">
                Strict blind solving · your previous answer, the correct answer
                and the solution stay hidden until you lock a fresh answer.
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <p className="font-mono text-[18px] font-bold text-twilight-gold">
                +{gained} marks unlocked
              </p>
              <p className="text-[10.5px] text-twilight-muted">
                {answeredCount} / {queue.length || analysis.targetCount} resolved
                in this queue · {formatClock(
                  Object.values(solves).reduce(
                    (total, solve) => total + solve.timeSec,
                    0,
                  ),
                )}
              </p>
              <Link
                to={`/analysis/${attempt.attemptId}`}
                className="cbt-btn-secondary px-3 py-1 text-[11px]"
              >
                Back to analysis
              </Link>
            </div>
          </div>

          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-twilight-sunken">
            <div
              className="h-full rounded-full bg-twilight-gold transition-[width]"
              style={{
                width: `${
                  queue.length === 0
                    ? 0
                    : Math.round((answeredCount / queue.length) * 100)
                }%`,
              }}
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setFilter(item.id);
                  setIndex(0);
                }}
                aria-pressed={filter === item.id}
                className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                  filter === item.id
                    ? "border-twilight-gold bg-twilight-gold text-twilight-bg"
                    : "border-twilight-line bg-twilight-surface text-twilight-muted hover:border-twilight-gold/40"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {SUBJECT_FILTERS.map((subject) => (
              <button
                key={subject}
                type="button"
                onClick={() => {
                  setSubjectFilter(subject);
                  setIndex(0);
                }}
                aria-pressed={subjectFilter === subject}
                className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                  subjectFilter === subject
                    ? "border-twilight-edge bg-twilight-sunken text-twilight-ink"
                    : "border-twilight-line text-twilight-muted hover:border-twilight-gold/40"
                }`}
              >
                {subject === "all" ? "All subjects" : subject}
              </button>
            ))}
          </div>
        </section>

        {!current ? (
          <section className="glass-card p-6">
            <p className="text-[13px] text-twilight-ink">
              Nothing left in this filter.
            </p>
            <p className="mt-1 text-[11.5px] text-twilight-muted">
              Try another filter — every wrong, unattempted and painful question
              is queued somewhere.
            </p>
          </section>
        ) : (
          <section className="glass-card overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-twilight-line px-5 py-3 text-[11.5px]">
              <span className="rounded-full bg-twilight-gold/15 px-2.5 py-0.5 font-mono font-semibold text-twilight-gold">
                Q{current.number}
              </span>
              <span className="text-twilight-muted">
                {current.subject} · {current.chapter} · {current.difficulty}
              </span>
              <span className="ml-auto flex items-center gap-3 font-mono text-twilight-body">
                <span title="Fresh stopwatch for this question">
                  ◷ {formatDuration(elapsed[current.qId] ?? 0)}
                </span>
                <span className="text-twilight-faint">
                  {index + 1} / {queue.length}
                </span>
              </span>
            </div>

            <div className="space-y-4 p-5">
              {!current.question?.imageStatementOnly && <MathText
                text={current.question?.question ?? ""}
                className="text-[13.5px] leading-[1.9] text-twilight-ink"
              />}

              {current.question?.diagram && (
                <figure className="inline-block rounded border border-twilight-line bg-twilight-surface p-2">
                  <QuestionImage
                    src={current.question.diagram.src}
                    alt={current.question.diagram.alt}
                    loading="lazy"
                    className={current.question.imageStatementOnly ? "h-auto w-full object-contain" : "max-h-[280px] w-auto object-contain"}
                  />
                </figure>
              )}

              {current.question?.type === "single" ? (
                <fieldset className="space-y-2" aria-label="Fresh answer options">
                  <legend className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-twilight-faint">
                    Lock a fresh answer
                  </legend>
                  {(current.question.options ?? []).map((option) => {
                    const checked = selection === option.id;
                    return (
                      <label
                        key={option.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 transition-colors ${
                          checked
                            ? "border-twilight-gold bg-twilight-gold/10"
                            : "border-twilight-line hover:border-twilight-gold/40 hover:bg-twilight-sunken"
                        } ${solved?.revealed ? "pointer-events-none opacity-90" : ""}`}
                      >
                        <input
                          type="radio"
                          name={current.qId}
                          value={option.id}
                          checked={checked}
                          onChange={() => setSelection(option.id)}
                          disabled={solved?.revealed}
                          className="sr-only"
                        />
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${
                            checked
                              ? "border-twilight-gold bg-twilight-gold text-twilight-bg"
                              : "border-twilight-edge text-twilight-muted"
                          }`}
                        >
                          {option.id}
                        </span>
                        <span className="min-w-0 flex-1 pt-0.5 text-[13px] text-twilight-body">
                          {current.question?.imageStatementOnly ? option.id : option.diagramRef ? (
                            <span className="flex flex-col items-start gap-1.5">
                              <span className="flex items-center justify-center rounded border border-twilight-line bg-twilight-surface p-2">
                                <img
                                  src={option.diagramRef}
                                  alt={`Diagram for option ${option.id}`}
                                  loading="lazy"
                                  className="max-h-[150px] w-auto object-contain"
                                />
                              </span>
                              {!option.imageOnly && !/^\[diagram option [a-d]\]$/i.test(
                                option.text.trim(),
                              ) && <InlineMathText text={option.text} />}
                            </span>
                          ) : (
                            <InlineMathText text={option.text} />
                          )}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              ) : (
                <div>
                  <label className="twilight-label" htmlFor={`numeric-${current.qId}`}>
                    Lock a fresh numerical answer
                  </label>
                  <input
                    id={`numeric-${current.qId}`}
                    type="text"
                    inputMode="decimal"
                    value={selection}
                    readOnly={solved?.revealed}
                    onChange={(event) => setSelection(event.target.value)}
                    placeholder="e.g. 12.5"
                    className="twilight-input mt-1 max-w-[220px] font-mono"
                  />
                </div>
              )}

              {!solved?.revealed ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => reveal("check")}
                    disabled={selection.trim() === ""}
                    className="cbt-btn-primary px-4 py-1.5 text-[12px]"
                  >
                    Check Answer
                  </button>
                  <button
                    type="button"
                    onClick={() => reveal("skip")}
                    className="cbt-btn-secondary px-4 py-1.5 text-[12px]"
                  >
                    Skip / Reveal
                  </button>
                </div>
              ) : (
                <div className="space-y-3 rounded-lg border border-twilight-edge bg-twilight-sunken p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <VerdictPill status={solved.status} />
                    <p className="text-[11.5px] text-twilight-muted">
                      Correct answer:{" "}
                      <strong className="font-mono text-state-answered">
                        {current.question?.correctAnswer ?? "—"}
                      </strong>
                    </p>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded border border-twilight-line bg-twilight-surface px-3 py-2">
                      <p className="text-[9px] uppercase tracking-[0.18em] text-twilight-faint">
                        Original attempt
                      </p>
                      <p className="mt-0.5 font-mono text-[12.5px] text-twilight-muted">
                        {originalLabel(current)}
                      </p>
                    </div>
                    <div className="rounded border border-twilight-gold/30 bg-twilight-gold/5 px-3 py-2">
                      <p className="text-[9px] uppercase tracking-[0.18em] text-twilight-gold">
                        Clean re-attempt
                      </p>
                      <p className="mt-0.5 font-mono text-[12.5px] text-twilight-ink">
                        {solved.answer ?? "skipped"} ·{" "}
                        {formatDuration(solved.timeSec)}
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="text-[9.5px] font-semibold uppercase tracking-[0.18em] text-twilight-faint">
                      Error tag
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {ERROR_TAGS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setTag(tag)}
                          aria-pressed={solved.errorTag === tag}
                          className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                            solved.errorTag === tag
                              ? "border-twilight-gold bg-twilight-gold text-twilight-bg"
                              : "border-twilight-line text-twilight-muted hover:border-twilight-gold/40"
                          }`}
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void addNotebook()}
                      disabled={notebook[current.qId] === true}
                      className="cbt-btn-secondary px-3 py-1.5 text-[11.5px]"
                    >
                      {notebook[current.qId]
                        ? "Added to Revision Notebook"
                        : "+ Add to Revision Notebook"}
                    </button>
                    <span className="text-[10px] text-twilight-faint">
                      Progress is saved to this attempt automatically.
                    </span>
                  </div>
                </div>
              )}

              {solved?.revealed &&
                resolvedSolution &&
                (resolvedSolution.solution ||
                  resolvedSolution.solutionDiagrams.length > 0) && (
                  <details className="rounded border border-twilight-line bg-twilight-surface">
                    <summary className="cursor-pointer list-none px-3 py-2 text-[11px] font-semibold text-twilight-ink">
                      Show solution
                    </summary>
                    <div className="border-t border-twilight-line px-3 py-2">
                      {resolvedSolution.keyConcept && (
                        <p className="mb-2 inline-flex rounded-full border border-twilight-gold/35 bg-twilight-gold/10 px-2 py-0.5 text-[9.5px] font-semibold text-twilight-gold">
                          Key idea · {resolvedSolution.keyConcept}
                        </p>
                      )}
                      <MathText
                        text={resolvedSolution.solution}
                        className="text-[12.5px] leading-[1.8] text-twilight-body"
                      />
                      {resolvedSolution.solutionDiagrams.length > 0 && (
                        <div className="mt-2 space-y-2">
                          {resolvedSolution.solutionDiagrams.map(
                            (src, diagramIndex) => (
                              <figure
                                key={`${src}-${diagramIndex}`}
                                className="rounded-lg border border-twilight-line bg-white p-2"
                              >
                                <img
                                  src={src}
                                  alt={`Solution diagram ${diagramIndex + 1} for Q${current.number}`}
                                  loading="lazy"
                                  className="max-h-[420px] w-auto max-w-full object-contain"
                                />
                              </figure>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                  </details>
                )}

              <div className="flex flex-wrap items-center gap-2 border-t border-twilight-line pt-3">
                <button
                  type="button"
                  onClick={() => setIndex((value) => Math.max(0, value - 1))}
                  disabled={index === 0}
                  className="cbt-btn-secondary px-3 py-1.5 text-[11.5px]"
                >
                  ← Previous
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setIndex((value) => Math.min(queue.length - 1, value + 1))
                  }
                  disabled={index >= queue.length - 1}
                  className="cbt-btn-primary px-3 py-1.5 text-[11.5px]"
                >
                  Next question →
                </button>
                <span className="text-[10.5px] text-twilight-faint">
                  {queue.length} question{queue.length === 1 ? "" : "s"} in this
                  filter
                </span>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function originalLabel(row: AnalysisQuestion): string {
  if (row.status === "unattempted") return "unattempted";
  return `${row.selectedAnswer ?? "—"} · ${
    row.marks > 0 ? `+${row.marks}` : row.marks
  }`;
}

function VerdictPill({ status }: { status: FreshSolve["status"] }) {
  const meta =
    status === "correct"
      ? "border-state-answered/40 bg-state-answered/15 text-state-answered"
      : status === "incorrect"
        ? "border-state-not-answered/40 bg-state-not-answered/15 text-state-not-answered"
        : "border-twilight-line bg-twilight-surface text-twilight-muted";
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide ${meta}`}
    >
      {status}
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
