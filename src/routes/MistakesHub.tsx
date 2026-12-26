import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { CardRowSkeleton } from "../components/feedback/Skeleton";
import { useToast } from "../components/feedback/ToastProvider";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { solutionBlocks } from "../lib/analytics";
import {
  loadPaperSolutions,
  resolveQuestionSolution,
  type QuestionSolution,
} from "../lib/hostedPapers";
import { SUBJECT_SECTION_ORDER } from "../lib/sections";
import { isCorrectAnswer } from "../lib/scoring";
import { InlineMathText, MathText } from "../lib/tex";
import type { Question } from "../types";
import {
  DEFAULT_REVISION_NOTEBOOK,
  EMPTY_MISTAKE_FILTERS,
  ERROR_TAGS,
  createCustomNotebook,
  deleteCustomNotebook,
  deleteMistake,
  filterMistakes,
  hasActiveMistakeFilters,
  listMistakes,
  listNotebooks,
  mistakeSummary,
  notebookCounts,
  paginateMistakes,
  recordReattemptOutcome,
  syncMistakeEntries,
  toggleNotebookMembership,
  updateMistake,
  restoreDeletedMistake,
  type CustomNotebook,
  type MistakeEntry,
  type MistakeFilters,
} from "../lib/mistakesStore";

const fieldClass =
  "rounded-sm border border-twilight-line bg-twilight-surface px-2 py-1 text-[11.5px] text-twilight-ink";

interface RevisionState {
  queue: MistakeEntry[];
  index: number;
  selection: string;
  revealed: boolean;
  correct: boolean | null;
}

/** Minimal Question view so `isCorrectAnswer` can score a snapshot. */
function questionForEntry(entry: MistakeEntry): Question {
  const snapshot = entry.questionSnapshot;
  return {
    id: entry.questionId,
    subject: entry.subject,
    type: snapshot.options.length > 0 ? "single" : "numerical",
    chapter: entry.chapter,
    difficulty: entry.difficulty as Question["difficulty"],
    questionNumber: entry.questionNumber,
    question: snapshot.statement,
    ...(snapshot.diagramRef ? { diagram: { src: snapshot.diagramRef, alt: "Source question" } } : {}),
    ...(snapshot.imageStatementOnly ? { imageStatementOnly: true } : {}),
    options: snapshot.options,
    correctAnswer: snapshot.correctAnswer,
    solution: snapshot.solution ?? "",
  };
}

function SolutionView({ solution }: { solution: QuestionSolution }) {
  const blocks = solutionBlocks(solution.solution);
  const hasText = solution.solution.trim().length > 0;
  const hasDiagrams = solution.solutionDiagrams.length > 0;

  if (!hasText && !hasDiagrams) {
    return (
      <p className="mt-2 text-[11px] italic text-twilight-faint">
        No solution was saved for this question.
      </p>
    );
  }

  return (
    <div className="mt-2 rounded-sm border border-twilight-line bg-twilight-sunken px-3 py-2">
      {blocks.map((block, index) =>
        block.kind === "table" ? (
          <div key={`table-${index}`} className="my-2 overflow-x-auto">
            <table className="w-full border-collapse text-[11.5px] text-twilight-body">
              <thead>
                <tr>
                  {block.head.map((cell, cellIndex) => (
                    <th
                      key={`h-${cellIndex}`}
                      className="border border-twilight-line px-2 py-1 text-left font-semibold"
                    >
                      <MathText text={cell} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={`r-${rowIndex}`}>
                    {row.map((cell, cellIndex) => (
                      <td
                        key={`c-${rowIndex}-${cellIndex}`}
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
        ) : (
          <MathText
            key={`text-${index}`}
            text={block.text}
            className="block text-[12px] leading-6 text-twilight-body"
          />
        ),
      )}

      {solution.solutionDiagrams.map((src, index) => (
        <figure
          key={`${src}-${index}`}
          className="mt-2 inline-block rounded border border-twilight-line bg-white p-2"
        >
          <img
            src={src}
            alt={`Solution diagram ${index + 1}`}
            loading="lazy"
            className="max-h-[220px] w-auto object-contain"
          />
        </figure>
      ))}
    </div>
  );
}

const TILE_TONES = {
  sky: {
    light: { card: "border-sky-200 bg-sky-50", text: "text-sky-700" },
    dark: { card: "border-sky-500/30 bg-sky-500/10", text: "text-sky-300" },
  },
  emerald: {
    light: { card: "border-emerald-200 bg-emerald-50", text: "text-emerald-700" },
    dark: { card: "border-emerald-500/30 bg-emerald-500/10", text: "text-emerald-300" },
  },
  rose: {
    light: { card: "border-rose-200 bg-rose-50", text: "text-rose-700" },
    dark: { card: "border-rose-500/30 bg-rose-500/10", text: "text-rose-300" },
  },
  violet: {
    light: { card: "border-violet-200 bg-violet-50", text: "text-violet-700" },
    dark: { card: "border-violet-500/30 bg-violet-500/10", text: "text-violet-300" },
  },
  amber: {
    light: { card: "border-amber-200 bg-amber-50", text: "text-amber-700" },
    dark: { card: "border-amber-500/30 bg-amber-500/10", text: "text-amber-300" },
  },
} as const;

function SummaryTile({
  label,
  value,
  testId,
  tone,
}: {
  label: string;
  value: string | number;
  testId: string;
  tone: keyof typeof TILE_TONES;
}) {
  const { theme } = useTheme();
  const styles = TILE_TONES[tone][theme === "light" ? "light" : "dark"];
  return (
    <div
      className={`rounded-xl border px-4 py-3 shadow-sm transition-transform hover:-translate-y-0.5 ${styles.card}`}
    >
      <p
        className={`text-[9.5px] font-semibold uppercase tracking-[0.16em] ${styles.text} opacity-90`}
      >
        {label}
      </p>
      <p
        data-testid={testId}
        className={`mt-1 truncate font-mono text-[18px] font-bold ${styles.text}`}
      >
        {value}
      </p>
    </div>
  );
}

function EmptyState() {
  return (
    <section className="mt-4 rounded-sm border border-twilight-line bg-twilight-surface p-6 text-center shadow-cbt">
      <h2 className="text-[14px] font-semibold text-twilight-ink">
        No mistakes yet
      </h2>
      <p className="mx-auto mt-1.5 max-w-lg text-[12.5px] leading-6 text-twilight-muted">
        Wrong, skipped and bookmarked questions land here automatically after a
        submitted mock. Take a PYQ paper or convert your own PDF to start
        building this workspace.
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Link to="/pyqs" className="cbt-btn-primary px-4 py-2 text-[12px]">
          Browse PYQ papers
        </Link>
        <Link
          to="/upload-pdf"
          className="cbt-btn-secondary px-4 py-2 text-[12px]"
        >
          Upload a PDF
        </Link>
      </div>
    </section>
  );
}

export default function MistakesHub() {
  const [entries, setEntries] = useState<MistakeEntry[] | null>(null);
  const [filters, setFilters] = useState<MistakeFilters>(EMPTY_MISTAKE_FILTERS);
  const [customNotebooks, setCustomNotebooks] = useState<CustomNotebook[]>([]);
  const [newNotebook, setNewNotebook] = useState("");
  const [notebookMessage, setNotebookMessage] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [warning, setWarning] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadRetry, setLoadRetry] = useState(0);
  const [removedEntry, setRemovedEntry] = useState<MistakeEntry | null>(null);
  const [undoing, setUndoing] = useState(false);
  const deletingIds = useRef(new Set<string>());
  const [deleting, setDeleting] = useState<Set<string>>(new Set());
  const [expandedSolutions, setExpandedSolutions] = useState<
    Record<string, boolean>
  >({});
  const [solutions, setSolutions] = useState<
    Record<string, Record<string, QuestionSolution> | null>
  >({});
  const solutionRequests = useRef(new Set<string>());
  const [revision, setRevision] = useState<RevisionState | null>(null);
  const [page, setPage] = useState(1);
  const { profile } = useAuth();
  const { notify } = useToast();
  // In-flight deletes, so Undo never restores while the delete still runs.
  const pendingDeletes = useRef(new Map<string, Promise<boolean>>());

  useEffect(() => {
    let active = true;
    setLoadError(false);
    Promise.resolve()
      .then(() => listMistakes({ throwOnError: true }))
      .then((rows) => {
        if (active) setEntries(rows);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    setCustomNotebooks(listNotebooks());
    return () => {
      active = false;
    };
  }, [loadRetry]);

  const summary = useMemo(() => mistakeSummary(entries ?? []), [entries]);
  const filtered = useMemo(
    () => filterMistakes(entries ?? [], filters),
    [entries, filters],
  );
  const counts = useMemo(
    () =>
      notebookCounts(entries ?? [], [
        DEFAULT_REVISION_NOTEBOOK,
        ...customNotebooks.map((notebook) => notebook.id),
      ]),
    [entries, customNotebooks],
  );
  const pageData = useMemo(
    () => paginateMistakes(filtered, page),
    [filtered, page],
  );

  useEffect(() => {
    setPage(1);
  }, [filters]);

  useEffect(() => {
    if (pageData.page !== page) setPage(pageData.page);
  }, [pageData.page, page]);

  const hasFilters = hasActiveMistakeFilters(filters);
  const untaggedCount = (entries ?? []).filter(
    (entry) => entry.notebookIds.length === 0,
  ).length;

  const setFilter = <K extends keyof MistakeFilters>(
    key: K,
    value: MistakeFilters[K],
  ) => setFilters((prev) => ({ ...prev, [key]: value }));

  const resetFilters = () => setFilters(EMPTY_MISTAKE_FILTERS);

  const handleCreateNotebook = () => {
    const created = createCustomNotebook(newNotebook);
    if (!created) {
      setNotebookMessage(
        "Use a unique, non-empty name — storage may also be unavailable.",
      );
      return;
    }
    setCustomNotebooks((prev) => [...prev, created]);
    setNewNotebook("");
    setNotebookMessage(null);
    notify({ message: `Notebook "${created.name}" created.`, tone: "success" });
  };

  const handleDeleteNotebook = async (id: string) => {
    try {
      const ok = await deleteCustomNotebook(id);
      if (!ok) {
        setNotebookMessage("That notebook could not be deleted.");
        return;
      }
      setCustomNotebooks((prev) =>
        prev.filter((notebook) => notebook.id !== id),
      );
      setEntries((prev) =>
        prev
          ? prev.map((entry) =>
              entry.notebookIds.includes(id)
                ? {
                    ...entry,
                    notebookIds: entry.notebookIds.filter(
                      (notebookId) => notebookId !== id,
                    ),
                  }
                : entry,
            )
          : prev,
      );
      setFilters((prev) =>
        prev.notebook === id ? { ...prev, notebook: "all" } : prev,
      );
      setNotebookMessage(null);
      notify({ message: "Notebook deleted.", tone: "info" });
    } catch {
      setNotebookMessage("That notebook could not be deleted.");
    }
  };

  const patchEntry = async (
    id: string,
    patch: Parameters<typeof updateMistake>[1],
  ) => {
    try {
      const updated = await updateMistake(id, patch);
      if (!updated) throw new Error("entry unavailable");
      setEntries((prev) =>
        prev ? prev.map((entry) => (entry.id === id ? updated : entry)) : prev,
      );
      setWarning(null);
      if (profile) {
        void syncMistakeEntries([updated], profile).catch(() => {});
      }
    } catch {
      setWarning("Could not save that change on this device.");
    }
  };

  const toggleNotebook = (entry: MistakeEntry) => {
    const next = toggleNotebookMembership(entry);
    void patchEntry(entry.id, { notebookIds: next.notebookIds });
  };

  const assignNotebook = (entry: MistakeEntry, notebookId: string) => {
    const revisionOnly = entry.notebookIds.filter(
      (id) => !customNotebooks.some((notebook) => notebook.id === id),
    );
    const notebookIds =
      notebookId === "none" ? revisionOnly : [...revisionOnly, notebookId];
    void patchEntry(entry.id, { notebookIds });
  };

  const ensureSolutions = (testId: string) => {
    if (solutionRequests.current.has(testId)) return;
    solutionRequests.current.add(testId);
    void loadPaperSolutions(testId)
      .then((map) =>
        setSolutions((prev) => ({ ...prev, [testId]: map ?? null })),
      )
      .catch(() => setSolutions((prev) => ({ ...prev, [testId]: null })));
  };

  const toggleSolution = (entry: MistakeEntry) => {
    const next = !expandedSolutions[entry.id];
    setExpandedSolutions((prev) => ({ ...prev, [entry.id]: next }));
    if (next) ensureSolutions(entry.testId);
  };

  const cardSolution = (entry: MistakeEntry) =>
    resolveQuestionSolution(solutions[entry.testId] ?? null, {
      id: entry.questionId,
      questionNumber: entry.questionNumber,
      solution: entry.questionSnapshot.solution ?? "",
    });

  const saveNote = (entry: MistakeEntry) => {
    const value = notes[entry.id] ?? entry.personalNote;
    void patchEntry(entry.id, { personalNote: value });
  };

  const openRevision = (queue: MistakeEntry[]) => {
    if (queue.length === 0) return;
    setRevision({ queue, index: 0, selection: "", revealed: false, correct: null });
    setWarning(null);
  };

  const revealRevision = (entry: MistakeEntry, selection: string) => {
    const correct = isCorrectAnswer(questionForEntry(entry), selection);
    setRevision((prev) =>
      prev ? { ...prev, revealed: true, correct, selection } : prev,
    );
    ensureSolutions(entry.testId);
    void recordReattemptOutcome(entry.id, correct)
      .then((updated) => {
        if (!updated) return;
        setEntries((prev) =>
          prev
            ? prev.map((row) => (row.id === updated.id ? updated : row))
            : prev,
        );
        setRevision((prev) =>
          prev
            ? {
                ...prev,
                queue: prev.queue.map((row, index) =>
                  index === prev.index ? updated : row,
                ),
              }
            : prev,
        );
        if (profile) {
          void syncMistakeEntries([updated], profile).catch(() => {});
        }
      })
      .catch(() => {});
  };

  const nextRevision = () =>
    setRevision((prev) => {
      if (!prev) return prev;
      const index = prev.index + 1;
      return index >= prev.queue.length
        ? { ...prev, index }
        : { queue: prev.queue, index, selection: "", revealed: false, correct: null };
    });

  const removeEntry = async (entry: MistakeEntry) => {
    if (deletingIds.current.has(entry.id)) return;
    deletingIds.current.add(entry.id);
    setDeleting(new Set(deletingIds.current));

    // Optimistic UI: hide the row and offer Undo before storage replies.
    setEntries((prev) =>
      prev ? prev.filter((row) => row.id !== entry.id) : prev,
    );
    setRemovedEntry(entry);
    setWarning(null);

    const request = deleteMistake(entry.id)
      .then((deleted) => {
        if (!deleted) throw new Error("delete failed");
        return true;
      })
      .catch(() => {
        // Roll back: put the entry back and clear the Undo bar.
        setEntries((prev) =>
          prev
            ? prev.some((row) => row.id === entry.id)
              ? prev
              : [entry, ...prev]
            : prev,
        );
        setRemovedEntry((current) =>
          current?.id === entry.id ? null : current,
        );
        setWarning("Could not delete that mistake from this device.");
        return false;
      })
      .finally(() => {
        pendingDeletes.current.delete(entry.id);
        deletingIds.current.delete(entry.id);
        setDeleting(new Set(deletingIds.current));
      });
    pendingDeletes.current.set(entry.id, request);
    await request;
  };

  const undoRemove = async () => {
    if (!removedEntry || undoing) return;
    setUndoing(true);
    try {
      // Wait for the optimistic delete to settle before restoring.
      const pending = pendingDeletes.current.get(removedEntry.id);
      if (pending) await pending;
      const restored = await restoreDeletedMistake(removedEntry);
      setEntries((prev) => prev ? [restored, ...prev.filter((row) => row.id !== restored.id)] : [restored]);
      setRemovedEntry(null);
      setWarning(null);
      notify({ message: "Mistake restored, including its saved notes.", tone: "success" });
    } catch {
      setWarning("Could not restore that mistake. Please try again.");
      notify({ message: "Could not restore that mistake. Please try again.", tone: "error" });
    } finally {
      setUndoing(false);
    }
  };

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1240px] px-5 pb-16 pt-5">
        <header className="flex flex-wrap items-end gap-3">
          <div className="min-w-0">
            <p className="text-[9.5px] font-medium uppercase tracking-[0.32em] text-twilight-gold/80">
              Mastery workspace
            </p>
            <h1 className="mt-1 font-display text-[22px] font-light tracking-[-0.02em]">
              Mistakes Hub
            </h1>
            <p className="mt-1 text-[11.5px] text-twilight-muted">
              Every wrong, skipped and bookmarked question across your mocks,
              with tags, notes and Revision Notebook drills.
            </p>
          </div>
        </header>

        <section
          aria-label="Mistake summary"
          aria-busy={entries === null && !loadError}
          className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5"
        >
          {entries === null ? <div aria-hidden="true" className="col-span-full grid gap-2 sm:grid-cols-2 lg:grid-cols-5">{Array.from({ length: 5 }, (_, index) => <div key={index} className="rounded-sm border border-twilight-line bg-twilight-surface px-3 py-2 shadow-cbt"><div className="h-2.5 w-16 animate-pulse rounded bg-twilight-sunken" /><div className="mt-2 h-5 w-12 animate-pulse rounded bg-twilight-sunken" /></div>)}</div> : <>
          <SummaryTile label="Total" value={summary.total} testId="summary-total" tone="sky" />
          <SummaryTile
            label="Mastered"
            value={summary.mastered}
            testId="summary-mastered"
            tone="emerald"
          />
          <SummaryTile
            label="Needs review"
            value={summary.pending}
            testId="summary-pending"
            tone="rose"
          />
          <SummaryTile
            label="In revision notebook"
            value={summary.inNotebook}
            testId="summary-notebook"
            tone="violet"
          />
          <SummaryTile
            label="Top error tag"
            value={summary.topTag ?? "—"}
            testId="summary-top-tag"
            tone="amber"
          />
          </>}
        </section>

        {removedEntry && <div role="status" className="mt-3 flex flex-wrap items-center gap-3 rounded-sm border border-twilight-edge bg-twilight-surface p-3 text-sm text-twilight-ink">
          <span>Mistake removed from this device.</span>
          <button type="button" className="cbt-btn-secondary" disabled={undoing} onClick={() => void undoRemove()}>{undoing ? "Restoring…" : "Undo"}</button>
          <button type="button" className="underline" onClick={() => setRemovedEntry(null)}>Dismiss</button>
        </div>}
        {warning && <p role="alert" className="mt-3 rounded-sm border border-state-wrong/40 bg-state-wrong/10 px-3 py-2 text-[11.5px] text-state-wrong">{warning}</p>}

        {entries && entries.length > 0 && !revision && (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() => openRevision(filtered)}
              disabled={filtered.length === 0}
              className="cbt-btn-primary px-3 py-1.5 text-[11.5px] disabled:opacity-40"
            >
              Revise filtered set
            </button>
          </div>
        )}

        {revision &&
          (revision.index >= revision.queue.length ? (
            <section
              aria-label="Blind revision"
              className="mt-3 rounded-sm border border-twilight-line bg-twilight-surface p-6 text-center shadow-cbt"
            >
              <h2 className="text-[14px] font-semibold text-twilight-ink">
                Revision complete
              </h2>
              <p className="mt-1 text-[11.5px] text-twilight-muted">
                Every queued mistake has been revealed and scored.
              </p>
              <button
                type="button"
                onClick={() => setRevision(null)}
                className="cbt-btn-primary mt-3 px-3 py-1.5 text-[11.5px]"
              >
                Exit Revision
              </button>
            </section>
          ) : (
            (() => {
              const entry = revision.queue[revision.index];
              const number = entry.questionNumber ?? 1;
              const snapshot = entry.questionSnapshot;
              return (
                <section
                  aria-label="Blind revision"
                  className="mt-3 rounded-sm border border-twilight-line bg-twilight-surface p-4 shadow-cbt"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[9.5px] uppercase tracking-[0.2em] text-twilight-gold">
                      Blind revision
                    </span>
                    <span className="font-mono text-[11px] text-twilight-muted">
                      Q{number} · {revision.index + 1}/{revision.queue.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRevision(null)}
                      className="ml-auto text-[10.5px] text-twilight-faint underline-offset-2 hover:underline"
                    >
                      Exit Revision
                    </button>
                  </div>

                  {!snapshot.imageStatementOnly && <MathText
                    text={snapshot.statement}
                    className="mt-2 block text-[13px] text-twilight-ink"
                  />}
                  {snapshot.diagramRef && <img src={snapshot.diagramRef} alt="Source question"
                    className="mt-2 h-auto max-w-full bg-white" />}

                  {!revision.revealed ? (
                    <>
                      {snapshot.options.length > 0 ? (
                        <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                          {snapshot.options.map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              aria-label={`Option ${option.id}`}
                              aria-pressed={revision.selection === option.id}
                              onClick={() =>
                                setRevision((prev) =>
                                  prev
                                    ? { ...prev, selection: option.id }
                                    : prev,
                                )
                              }
                              className={`rounded-sm border px-2.5 py-1.5 text-left text-[12px] ${
                                revision.selection === option.id
                                  ? "border-twilight-gold bg-twilight-gold/10 text-twilight-ink"
                                  : "border-twilight-line text-twilight-body"
                              }`}
                            >
                              <span className="mr-1.5 font-mono text-[10px] text-twilight-faint">
                                {option.id}
                              </span>
                              {snapshot.imageStatementOnly ? null : option.diagramRef ? (
                                <span className="block">
                                  <img src={option.diagramRef} alt={`Option ${option.id}`}
                                    className="max-h-36 max-w-full bg-white object-contain" />
                                  {!option.imageOnly && <InlineMathText text={option.text} />}
                                </span>
                              ) : <InlineMathText text={option.text} />}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <input
                          aria-label="Your answer"
                          value={revision.selection}
                          onChange={(event) =>
                            setRevision((prev) =>
                              prev
                                ? { ...prev, selection: event.target.value }
                                : prev,
                            )
                          }
                          className={`${fieldClass} mt-3 w-40`}
                        />
                      )}

                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => revealRevision(entry, revision.selection)}
                          disabled={!revision.selection.trim()}
                          className="cbt-btn-primary px-3 py-1.5 text-[11px] disabled:opacity-40"
                        >
                          Check Answer
                        </button>
                        <button
                          type="button"
                          onClick={() => revealRevision(entry, "")}
                          className="cbt-btn-secondary px-3 py-1.5 text-[11px]"
                        >
                          Reveal Solution
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p
                        data-testid="revision-feedback"
                        className={`mt-3 text-[12px] font-semibold ${
                          revision.correct
                            ? "text-state-answered"
                            : "text-state-wrong"
                        }`}
                      >
                        {revision.correct ? "Correct" : "Incorrect"}
                      </p>
                      <p className="mt-1 text-[11px] text-twilight-muted">
                        Previous attempt: {entry.lastStatus}
                      </p>
                      <p
                        data-testid="official-answer"
                        className="mt-1 text-[11.5px] text-twilight-body"
                      >
                        Correct answer:{" "}
                        <strong className="font-mono text-state-answered">
                          {snapshot.correctAnswer}
                        </strong>
                      </p>

                      <SolutionView solution={cardSolution(entry)} />

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-twilight-line pt-2">
                        {ERROR_TAGS.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            aria-label={`Tag ${tag} for Q${number}`}
                            aria-pressed={entry.errorTag === tag}
                            onClick={() =>
                              void patchEntry(entry.id, { errorTag: tag })
                            }
                            className={`rounded-full border px-2 py-0.5 text-[9.5px] ${
                              entry.errorTag === tag
                                ? "border-twilight-gold bg-twilight-gold text-twilight-bg"
                                : "border-twilight-line text-twilight-muted"
                            }`}
                          >
                            {tag}
                          </button>
                        ))}
                        <button
                          type="button"
                          aria-label={`Revision notebook Q${number}`}
                          aria-pressed={entry.notebookIds.includes(
                            DEFAULT_REVISION_NOTEBOOK,
                          )}
                          onClick={() => void toggleNotebook(entry)}
                          className={`rounded-full border px-2 py-0.5 text-[9.5px] ${
                            entry.notebookIds.includes(
                              DEFAULT_REVISION_NOTEBOOK,
                            )
                              ? "border-state-answered/50 bg-state-answered/10 text-state-answered"
                              : "border-twilight-line text-twilight-muted"
                          }`}
                        >
                          Revision Notebook
                        </button>
                        <button
                          type="button"
                          onClick={nextRevision}
                          className="cbt-btn-primary ml-auto px-3 py-1.5 text-[11px]"
                        >
                          Next
                        </button>
                      </div>
                    </>
                  )}
                </section>
              );
            })()
          ))}

        {loadError ? (
          <section role="alert" className="glass-card mt-4 p-5"><p>Could not load mistakes from this device.</p><button type="button" className="cbt-btn-secondary mt-3" onClick={() => setLoadRetry((value) => value + 1)}>Retry loading mistakes</button></section>
        ) : entries === null ? (
          <div role="status" aria-live="polite" aria-busy="true" className="mt-4">
            <span className="sr-only">Loading mistakes…</span>
            <div aria-hidden="true" className="space-y-3">
              <div className="glass-card p-4">
                <div className="flex flex-wrap gap-3">
                  <span className="block h-8 w-28 animate-pulse rounded bg-twilight-sunken" />
                  <span className="block h-8 w-32 animate-pulse rounded bg-twilight-sunken" />
                  <span className="block h-8 w-28 animate-pulse rounded bg-twilight-sunken" />
                  <span className="block h-8 min-w-[180px] flex-1 animate-pulse rounded bg-twilight-sunken" />
                </div>
              </div>
              <div className="space-y-2">
                <CardRowSkeleton />
                <CardRowSkeleton />
                <CardRowSkeleton />
              </div>
            </div>
          </div>
        ) : entries.length === 0 ? (
          <EmptyState />
        ) : revision ? null : (
          <>
            <section
              aria-label="Mistake filters"
              className="mt-4 rounded-sm border border-twilight-line bg-twilight-surface p-3 shadow-cbt"
            >
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[9.5px] uppercase tracking-[0.16em] text-twilight-faint">
                    Subject
                  </span>
                  <select
                    aria-label="Subject"
                    className={fieldClass}
                    value={filters.subject}
                    onChange={(event) =>
                      setFilter(
                        "subject",
                        event.target.value as MistakeFilters["subject"],
                      )
                    }
                  >
                    <option value="all">All</option>
                    {SUBJECT_SECTION_ORDER.map((subject) => (
                      <option key={subject} value={subject}>
                        {subject}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[9.5px] uppercase tracking-[0.16em] text-twilight-faint">
                    Error Tag
                  </span>
                  <select
                    aria-label="Error Tag"
                    className={fieldClass}
                    value={filters.errorTag}
                    onChange={(event) =>
                      setFilter(
                        "errorTag",
                        event.target.value as MistakeFilters["errorTag"],
                      )
                    }
                  >
                    <option value="all">All</option>
                    <option value="untagged">Untagged</option>
                    {ERROR_TAGS.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[9.5px] uppercase tracking-[0.16em] text-twilight-faint">
                    Mastery
                  </span>
                  <select
                    aria-label="Mastery"
                    className={fieldClass}
                    value={filters.mastery}
                    onChange={(event) =>
                      setFilter(
                        "mastery",
                        event.target.value as MistakeFilters["mastery"],
                      )
                    }
                  >
                    <option value="all">All</option>
                    <option value="pending">Pending / Needs Review</option>
                    <option value="mastered">Mastered</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[9.5px] uppercase tracking-[0.16em] text-twilight-faint">
                    Notebook
                  </span>
                  <select
                    aria-label="Notebook"
                    className={fieldClass}
                    value={filters.notebook}
                    onChange={(event) =>
                      setFilter("notebook", event.target.value)
                    }
                  >
                    <option value="all">All</option>
                    <option value={DEFAULT_REVISION_NOTEBOOK}>
                      Revision Notebook ({counts[DEFAULT_REVISION_NOTEBOOK] ?? 0})
                    </option>
                    <option value="untagged">
                      Not in Notebook ({untaggedCount})
                    </option>
                    {customNotebooks.map((notebook) => (
                      <option key={notebook.id} value={notebook.id}>
                        {notebook.name} ({counts[notebook.id] ?? 0})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex min-w-[180px] flex-1 flex-col gap-1">
                  <span className="text-[9.5px] uppercase tracking-[0.16em] text-twilight-faint">
                    Search
                  </span>
                  <input
                    aria-label="Search mistakes"
                    type="search"
                    placeholder="Prompt, chapter, paper or note…"
                    className={fieldClass}
                    value={filters.search}
                    onChange={(event) => setFilter("search", event.target.value)}
                  />
                </label>

                {hasFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="cbt-btn-secondary px-3 py-1.5 text-[11px]"
                  >
                    Clear filters
                  </button>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-twilight-line pt-2.5">
                <span className="text-[9.5px] uppercase tracking-[0.16em] text-twilight-faint">
                  Notebooks:
                </span>
                <input
                  aria-label="New notebook name"
                  value={newNotebook}
                  onChange={(event) => setNewNotebook(event.target.value)}
                  placeholder="New notebook"
                  className={`${fieldClass} w-[150px]`}
                />
                <button
                  type="button"
                  onClick={handleCreateNotebook}
                  disabled={!newNotebook.trim()}
                  className="cbt-btn-secondary px-2.5 py-1 text-[10.5px] disabled:opacity-40"
                >
                  Create notebook
                </button>
                {customNotebooks.map((notebook) => (
                  <span
                    key={notebook.id}
                    className="inline-flex items-center gap-1 rounded-full border border-twilight-line px-2 py-0.5 text-[10px] text-twilight-muted"
                  >
                    {notebook.name}
                    <button
                      type="button"
                      aria-label={`Delete notebook ${notebook.name}`}
                      onClick={() => void handleDeleteNotebook(notebook.id)}
                      className="text-twilight-faint hover:text-state-wrong"
                    >
                      ×
                    </button>
                  </span>
                ))}
                {notebookMessage && (
                  <p role="status" className="text-[10.5px] text-state-wrong">
                    {notebookMessage}
                  </p>
                )}
              </div>
            </section>

            {filtered.length === 0 ? (
              <section className="mt-3 rounded-sm border border-twilight-line bg-twilight-surface p-6 text-center">
                <h2 className="text-[13px] font-semibold text-twilight-ink">
                  No mistakes match these filters
                </h2>
                <p className="mt-1 text-[11.5px] text-twilight-muted">
                  Widen one axis or reset every filter to see all stored
                  mistakes again.
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="cbt-btn-primary mt-3 px-3 py-1.5 text-[11.5px]"
                >
                  Reset Filters
                </button>
              </section>
            ) : (
              <ul className="mt-3 grid gap-2">
                {pageData.items.map((entry) => {
                  const number = entry.questionNumber ?? 1;
                  const mastered = entry.masteryStatus === "mastered";
                  const customId =
                    entry.notebookIds.find((id) =>
                      customNotebooks.some((notebook) => notebook.id === id),
                    ) ?? "none";
                  return (
                    <li
                      key={entry.id}
                      data-testid="mistake-row"
                      className="rounded-sm border border-twilight-line bg-twilight-surface px-4 py-3 shadow-cbt"
                    >
                      <div className="flex flex-wrap items-start gap-2">
                        <span className="font-mono text-[12px] font-bold text-twilight-gold">
                          Q{number}
                        </span>
                        <span className="rounded border border-twilight-line px-1.5 py-0.5 text-[10px] text-twilight-muted">
                          {entry.subject} · {entry.chapter}
                        </span>
                        <span className="text-[10.5px] text-twilight-faint">
                          {entry.testTitle}
                        </span>
                        <span
                          data-testid="card-tag"
                          className="rounded-full border border-twilight-gold/40 px-2 py-0.5 text-[9.5px] text-twilight-gold"
                        >
                          {entry.errorTag ?? "Untagged"}
                        </span>
                        <span
                          className={`text-[9.5px] uppercase tracking-[0.14em] ${
                            mastered
                              ? "text-state-answered"
                              : "text-twilight-faint"
                          }`}
                        >
                          {mastered ? "Mastered" : "Needs review"}
                        </span>
                      </div>

                      {!entry.questionSnapshot.imageStatementOnly && <MathText
                        text={entry.questionSnapshot.statement}
                        className="mt-1.5 block text-[12.5px] text-twilight-ink"
                      />}

                      {entry.questionSnapshot.diagramRef && (
                        <figure className="mt-2 inline-block rounded border border-twilight-line bg-white p-2">
                          <img
                            src={entry.questionSnapshot.diagramRef}
                            alt={`Question ${number} diagram`}
                            loading="lazy"
                            className={entry.questionSnapshot.imageStatementOnly
                              ? "h-auto w-full object-contain" : "max-h-[240px] w-auto object-contain"}
                          />
                        </figure>
                      )}

                      {entry.questionSnapshot.options.length > 0 && (
                        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                          {entry.questionSnapshot.options.map((option) => (
                            <li
                              key={option.id}
                              className="flex items-start gap-2 rounded border border-twilight-line px-2.5 py-1.5 text-[12px] text-twilight-body"
                            >
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-twilight-edge text-[10px] font-bold text-twilight-muted">
                                {option.id}
                              </span>
                              <span className="min-w-0 flex-1 pt-0.5">
                                {entry.questionSnapshot.imageStatementOnly ? option.id : option.diagramRef ? (
                                  <span className="flex flex-col items-start gap-1.5">
                                    <figure className="rounded border border-twilight-line bg-white p-2">
                                      <img
                                        src={option.diagramRef}
                                        alt={`Option ${option.id} diagram`}
                                        loading="lazy"
                                        className="max-h-[140px] w-auto object-contain"
                                      />
                                    </figure>
                                    {!option.imageOnly && !/^\[diagram option [a-d]\]$/i.test(
                                      option.text.trim(),
                                    ) && <InlineMathText text={option.text} />}
                                  </span>
                                ) : (
                                  <InlineMathText text={option.text} />
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="mt-1 font-mono text-[10px] text-twilight-faint">
                        {entry.wrongCount}× wrong · streak{" "}
                        {entry.correctStreak ?? 0} ·{" "}
                        {entry.notebookIds.includes(DEFAULT_REVISION_NOTEBOOK)
                          ? "In revision notebook"
                          : "Not in notebook"}
                        {customId !== "none" &&
                          ` · ${customNotebooks.find((n) => n.id === customId)?.name ?? "Custom notebook"}`}
                      </p>
                      <p
                        data-testid="card-note"
                        className="mt-1.5 text-[11.5px] italic text-twilight-muted"
                      >
                        {entry.personalNote || "No note yet."}
                      </p>

                      <button
                        type="button"
                        aria-label={`${
                          expandedSolutions[entry.id] ? "Hide" : "Show"
                        } solution Q${number}`}
                        aria-expanded={Boolean(expandedSolutions[entry.id])}
                        onClick={() => toggleSolution(entry)}
                        className="cbt-btn-secondary mt-2 px-2.5 py-1 text-[10.5px]"
                      >
                        {expandedSolutions[entry.id]
                          ? "Hide Solution"
                          : "Show Solution"}
                      </button>

                      {expandedSolutions[entry.id] && (
                        <SolutionView solution={cardSolution(entry)} />
                      )}

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <textarea
                          aria-label={`Note for Q${number}`}
                          rows={2}
                          value={notes[entry.id] ?? entry.personalNote}
                          onChange={(event) =>
                            setNotes((prev) => ({
                              ...prev,
                              [entry.id]: event.target.value,
                            }))
                          }
                          placeholder="Personal note or takeaway"
                          className="min-h-[34px] w-full max-w-md rounded-sm border border-twilight-line bg-twilight-bg px-2 py-1 text-[11.5px] text-twilight-ink"
                        />
                        <button
                          type="button"
                          aria-label={`Save note for Q${number}`}
                          onClick={() => void saveNote(entry)}
                          className="cbt-btn-secondary px-2 py-1 text-[10px]"
                        >
                          Save note
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-twilight-line pt-2">
                        {ERROR_TAGS.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            aria-label={`Tag ${tag} for Q${number}`}
                            aria-pressed={entry.errorTag === tag}
                            onClick={() =>
                              void patchEntry(entry.id, { errorTag: tag })
                            }
                            className={`rounded-full border px-2 py-0.5 text-[9.5px] transition-colors ${
                              entry.errorTag === tag
                                ? "border-twilight-gold bg-twilight-gold text-twilight-bg"
                                : "border-twilight-line text-twilight-muted hover:border-twilight-gold/40"
                            }`}
                          >
                            {tag}
                          </button>
                        ))}
                        {entry.errorTag && (
                          <button
                            type="button"
                            aria-label={`Clear tag for Q${number}`}
                            onClick={() =>
                              void patchEntry(entry.id, { errorTag: null })
                            }
                            className="text-[9.5px] text-twilight-faint underline-offset-2 hover:underline"
                          >
                            Clear tag
                          </button>
                        )}

                        <button
                          type="button"
                          aria-label={`Revision notebook Q${number}`}
                          aria-pressed={entry.notebookIds.includes(
                            DEFAULT_REVISION_NOTEBOOK,
                          )}
                          onClick={() => void toggleNotebook(entry)}
                          className={`rounded-full border px-2 py-0.5 text-[9.5px] ${
                            entry.notebookIds.includes(
                              DEFAULT_REVISION_NOTEBOOK,
                            )
                              ? "border-state-answered/50 bg-state-answered/10 text-state-answered"
                              : "border-twilight-line text-twilight-muted"
                          }`}
                        >
                          Revision Notebook
                        </button>

                        {customNotebooks.length > 0 && (
                          <select
                            aria-label={`Assign notebook to Q${number}`}
                            value={customId}
                            onChange={(event) =>
                              void assignNotebook(entry, event.target.value)
                            }
                            className={fieldClass}
                          >
                            <option value="none">No custom notebook</option>
                            {customNotebooks.map((notebook) => (
                              <option key={notebook.id} value={notebook.id}>
                                {notebook.name}
                              </option>
                            ))}
                          </select>
                        )}

                        <button
                          type="button"
                          aria-label={
                            mastered
                              ? `Reopen Q${number}`
                              : `Mark mastered Q${number}`
                          }
                          onClick={() =>
                            void patchEntry(entry.id, {
                              masteryStatus: mastered ? "active" : "mastered",
                            })
                          }
                          className="cbt-btn-secondary px-2 py-1 text-[10px]"
                        >
                          {mastered ? "Reopen" : "Mark mastered"}
                        </button>

                        <button
                          type="button"
                          aria-label={`Revise Q${number}`}
                          onClick={() => openRevision([entry])}
                          className="cbt-btn-primary px-2 py-1 text-[10px]"
                        >
                          Revise
                        </button>

                        <button
                          type="button"
                          aria-label={`Delete Q${number}`}
                          disabled={deleting.has(entry.id)}
                          onClick={() => void removeEntry(entry)}
                          className="rounded-sm border border-state-wrong/40 px-2 py-1 text-[10px] text-state-wrong hover:bg-state-wrong/10 disabled:opacity-50"
                        >
                          {deleting.has(entry.id) ? "Deleting…" : "Delete"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {pageData.pageCount > 1 && (
              <div className="mt-3 flex items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={pageData.page <= 1}
                  onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                  className="cbt-btn-secondary px-2.5 py-1 text-[10.5px] disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="font-mono text-[10.5px] text-twilight-muted">
                  Page {pageData.page} of {pageData.pageCount}
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={pageData.page >= pageData.pageCount}
                  onClick={() => setPage((prev) => prev + 1)}
                  className="cbt-btn-secondary px-2.5 py-1 text-[10.5px] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
