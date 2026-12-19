import type { Paper, Question, Subject } from "../types";
import type {
  AttemptRecord,
  IntervalMarks,
  QuestionMetric,
} from "./attempts";
import { QUESTION_MARKING, SUBJECTS, type ScoreSplit } from "./scoring";
import {
  DIFFICULTIES,
  resolveDifficulty,
  type Difficulty,
} from "./difficulty";

/**
 * Pure analysis of one submitted attempt: time quality, difficulty rows,
 * painful questions, pacing diagnostics and Clean Re-Attempt targets.
 * No React and no storage here, so both analysis screens share it.
 */
export type Verdict = "correct" | "incorrect" | "unattempted";

export interface AnalysisQuestion {
  qId: string;
  number: number;
  question?: Question;
  subject: Subject;
  chapter: string;
  difficulty: Difficulty;
  status: Verdict;
  selectedAnswer: string | null;
  timeSec: number;
  marks: number;
  answeredBucket: number | null;
  bookmarked: boolean;
}

export interface TimeQuality {
  totalSec: number;
  productiveSec: number;
  negativeSec: number;
  zeroSec: number;
  productivePct: number;
  negativePct: number;
  zeroPct: number;
  unproductiveSec: number;
  unproductivePct: number;
}

export interface DifficultyRow {
  difficulty: Difficulty;
  total: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  accuracy: number;
  avgTimeSec: number;
}

export type PainfulKind = "easyIncorrect" | "easyUnattempted" | "highEffort";

export interface PainfulGroup {
  kind: PainfulKind;
  label: string;
  note: string;
  questions: AnalysisQuestion[];
}

/** Recoverable marks per painful group, using `correctMark - question.marks`. */
export interface PainfulSwing {
  easyIncorrect: number;
  easyUnattempted: number;
  highEffort: number;
  total: number;
}

export interface IntervalRow {
  index: number;
  label: string;
  /** Real seconds spent in this window (`session.intervalStats`, summed). */
  timeSec: number;
  attempted: number;
  correct: number;
  incorrect: number;
  positiveScore: number;
  marksLost: number;
  netScore: number;
}

export interface SubjectRow {
  subject: Subject;
  short: string;
  total: number;
  attempted: number;
  timeSec: number;
  pct: number;
  score: number;
  maxScore: number;
  accuracy: number;
  marksPerMinute: number;
}

export interface PacingDiagnostics {
  intervals: IntervalRow[];
  strongestWindow: string | null;
  badges: string[];
  subjects: SubjectRow[];
  flags: string[];
  summaryLine: string;
}

export interface ReattemptOutcome {
  marksGained: number;
  hasRun: boolean;
}

export interface AnalysisSnapshot {
  questions: AnalysisQuestion[];
  /** One shared split, so `positiveScore - marksLost === netScore`. */
  scoreSplit: ScoreSplit;
  /** Six timing categories, counts summing to `questions.length`. */
  timing: TimingRow[];
  time: TimeQuality;
  sinks: AnalysisQuestion[];
  difficulty: DifficultyRow[];
  painful: PainfulGroup[];
  /** Full recoverable swing across the three disjoint painful groups. */
  swing: PainfulSwing;
  painfulQuestions: AnalysisQuestion[];
  easyMarksLeft: number;
  pacing: PacingDiagnostics;
  score: number;
  maxScore: number;
  accuracy: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  attempted: number;
  wrong: number;
  skipped: number;
  targetCount: number;
  potentialMarks: number;
  tagged: boolean;
  outcome: ReattemptOutcome;
}

export const INTERVAL_LABELS = [
  "0–30m",
  "30–60m",
  "60–90m",
  "90–120m",
  "120–150m",
  "150–180m",
];

export const SUBJECT_SHORT: Record<Subject, string> = {
  Physics: "P",
  Chemistry: "C",
  Mathematics: "M",
};

const PAINFUL_LABELS: Record<PainfulKind, { label: string; note: string }> = {
  easyIncorrect: {
    label: "Easy questions marked incorrect",
    note: "+5 mark swing: the −1 penalty plus the +4 you could have earned.",
  },
  easyUnattempted: {
    label: "Easy questions left unattempted",
    note: "+4 marks left on the table on every one of these.",
  },
  highEffort: {
    label: "High-effort failures",
    note: "More than 2 minutes burned on a non-easy question you missed or skipped.",
  },
};

/** Zero-safe percentage rounded to 1 decimal: `0`, never `NaN`/`Infinity`. */
export function percentOrZero(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

/**
 * Exact per-question duration for a heatmap tile. Sub-minute times keep their
 * seconds (`42s`) instead of flooring to `0m`; whole minutes drop the `0s`.
 */
export function formatTileDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0s";

  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;

  const minutes = Math.floor(total / 60);
  const remainder = total % 60;
  return remainder === 0 ? `${minutes}m` : `${minutes}m ${remainder}s`;
}

/**
 * The hero's positive / lost marks come from the earned marks themselves, not
 * from `paper.marking.correct × correctCount`, so a custom PDF whose marking
 * is not literally +4/-1 can never drift from the score (REQ-2.2). `ScoreSplit`
 * is reused from `scoring.ts` — this is not a second formula.
 */
export function scoreSplit(
  rows: Array<Pick<AnalysisQuestion, "marks">>,
): ScoreSplit {
  let positiveScore = 0;
  let marksLost = 0;

  for (const row of rows) {
    if (row.marks > 0) positiveScore += row.marks;
    else if (row.marks < 0) marksLost -= row.marks;
  }

  return { positiveScore, marksLost, netScore: positiveScore - marksLost };
}

/** `positiveScore - marksLost === overall score` holds for the snapshot. */
export function analysisScoreIdentityHolds(
  analysis: AnalysisSnapshot,
): boolean {
  return analysis.scoreSplit.netScore === analysis.score;
}

/* Timing classification — moved out of `BentoCharts.tsx` (REQ-6.1). */
export type TimingKey =
  | "perfect"
  | "overtimeCorrect"
  | "overtimeMiss"
  | "rushedWrong"
  | "smartSkip"
  | "onPace";

/** Ideal seconds per subject; anything else (custom papers) uses 120s. */
export const IDEAL_SECONDS: Record<Subject, number> = {
  Chemistry: 90,
  Physics: 120,
  Mathematics: 150,
};

export const TIMING_CATEGORIES: readonly {
  key: TimingKey;
  label: string;
  note: string;
}[] = [
  {
    key: "perfect",
    label: "Perfectly Timed",
    note: "Correct within the subject's ideal time",
  },
  {
    key: "overtimeCorrect",
    label: "Overtimed — Correct",
    note: "Correct, but past the ideal threshold",
  },
  {
    key: "overtimeMiss",
    label: "Overtimed — Wrong/Skipped",
    note: "More than 120s with 0 or -1 marks",
  },
  {
    key: "rushedWrong",
    label: "Rushed Wrong",
    note: "Incorrect in under 30s",
  },
  {
    key: "smartSkip",
    label: "Smart Skip",
    note: "Left unattempted in under 30s",
  },
  {
    key: "onPace",
    label: "On-Pace Miss",
    note: "Wrong or skipped within the middle window",
  },
];

/** One key per question; the six keys partition every question exactly once. */
export function classifyTiming(
  row: Pick<AnalysisQuestion, "subject" | "status" | "timeSec">,
): TimingKey {
  const ideal =
    (IDEAL_SECONDS as Record<string, number>)[row.subject] ?? 120;
  if (row.status === "correct") {
    return row.timeSec <= ideal ? "perfect" : "overtimeCorrect";
  }
  if (row.status === "incorrect" && row.timeSec < 30) return "rushedWrong";
  if (row.status === "unattempted" && row.timeSec < 30) return "smartSkip";
  if (row.timeSec > 120) return "overtimeMiss";
  return "onPace";
}

export interface TimingRow {
  key: TimingKey;
  label: string;
  note: string;
  count: number;
  minutes: number;
}

/** Six rows; `Σ count === questions.length` by construction. */
export function timingRows(questions: AnalysisQuestion[]): TimingRow[] {
  return TIMING_CATEGORIES.map((category) => {
    const rows = questions.filter(
      (row) => classifyTiming(row) === category.key,
    );
    return {
      ...category,
      count: rows.length,
      minutes: Math.round(
        rows.reduce((total, row) => total + row.timeSec, 0) / 60,
      ),
    };
  });
}

/**
 * Recoverable marks for the three painful groups (REQ-7.2). The groups are
 * strictly disjoint — an Easy question stays in an Easy group even when it ran
 * past two minutes — and each question is worth `correctMark - marks`, so a
 * wrong answer is +5 and a skip is +4 against a +4/-1 paper.
 */
export function painfulSwing(questions: AnalysisQuestion[]): PainfulSwing {
  const recoverable = (row: AnalysisQuestion) =>
    Math.max(0, QUESTION_MARKING.single.correct - row.marks);
  const sum = (rows: AnalysisQuestion[]) =>
    rows.reduce((total, row) => total + recoverable(row), 0);

  const easyIncorrect = sum(
    questions.filter(
      (row) => row.difficulty === "Easy" && row.status === "incorrect",
    ),
  );
  const easyUnattempted = sum(
    questions.filter(
      (row) => row.difficulty === "Easy" && row.status === "unattempted",
    ),
  );
  const highEffort = sum(
    questions.filter(
      (row) =>
        row.difficulty !== "Easy" &&
        row.timeSec > 120 &&
        row.status !== "correct",
    ),
  );

  return {
    easyIncorrect,
    easyUnattempted,
    highEffort,
    total: easyIncorrect + easyUnattempted + highEffort,
  };
}

// Older attempts were graded with the original NTA engine.
function marksFor(status: Verdict): number {
  if (status === "correct") return QUESTION_MARKING.single.correct;
  if (status === "incorrect") return QUESTION_MARKING.single.incorrect;
  return 0;
}

function verdictOf(metric: QuestionMetric): Verdict {
  return metric.status;
}

/** Older attempts stored `responses` only; rebuild the metric-like row. */
function fallbackMetrics(attempt: AttemptRecord): QuestionMetric[] {
  return (attempt.responses ?? []).map((row, index) => {
    const verdict =
      row.status === "answered" || row.status === "answeredMarked"
        ? "correct"
        : row.status === "notAnswered" || row.status === "marked"
          ? "incorrect"
          : "unattempted";
    return {
      qId: row.qId,
      questionNumber: index + 1,
      subject: "Physics",
      chapter: "Uncategorized",
      difficulty: "Medium",
      type: "single",
      selectedAnswer: row.answer,
      correctAnswer: "",
      status: verdict,
      timeSec: row.timeSec,
      answeredBucket: null,
      bookmarked: row.marked,
    };
  });
}

export function buildAnalysis(
  paper: Paper,
  attempt: AttemptRecord,
  difficultyOverrides: Record<string, Difficulty>,
): AnalysisSnapshot {
  const byId = new Map(paper.questions.map((question) => [question.id, question]));
  const metrics = attempt.questionMetrics?.length
    ? attempt.questionMetrics
    : fallbackMetrics(attempt);

  const questions: AnalysisQuestion[] = metrics.map((metric, index) => {
    const question = byId.get(metric.qId);
    return {
      qId: metric.qId,
      number: metric.questionNumber || index + 1,
      question,
      subject: question?.subject ?? metric.subject,
      chapter: metric.chapter || question?.chapter || "Uncategorized",
      difficulty: question
        ? resolveDifficulty(question, difficultyOverrides)
        : (metric.difficulty as Difficulty) || "Medium",
      status: verdictOf(metric),
      selectedAnswer: metric.selectedAnswer,
      timeSec: metric.timeSec,
      marks: metric.marks ?? marksFor(verdictOf(metric)),
      answeredBucket: metric.answeredBucket,
      bookmarked: metric.bookmarked,
    };
  });

  const sum = (rows: AnalysisQuestion[], pick: (row: AnalysisQuestion) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);

  const productiveSec = sum(
    questions.filter((row) => row.status === "correct"),
    (row) => row.timeSec,
  );
  const negativeSec = sum(
    questions.filter((row) => row.status === "incorrect"),
    (row) => row.timeSec,
  );
  const trackedSec = sum(questions, (row) => row.timeSec);
  const totalSec = Math.max(attempt.durationSec || 0, trackedSec, 1);
  // A paper with no questions has no timing evidence: every percentage is 0
  // (REQ-2.3), never the `100%` the `totalSec` clamp below would produce.
  const hasQuestions = questions.length > 0;
  const zeroSec = hasQuestions
    ? Math.max(0, totalSec - productiveSec - negativeSec)
    : 0;
  const timeBase = hasQuestions ? totalSec : 0;
  const time: TimeQuality = {
    totalSec,
    productiveSec,
    negativeSec,
    zeroSec,
    productivePct: percentOrZero(productiveSec, timeBase),
    negativePct: percentOrZero(negativeSec, timeBase),
    zeroPct: percentOrZero(zeroSec, timeBase),
    unproductiveSec: negativeSec + zeroSec,
    unproductivePct: percentOrZero(negativeSec + zeroSec, timeBase),
  };

  const sinks = questions
    .filter((row) => row.status !== "correct")
    .slice()
    .sort((a, b) => b.timeSec - a.timeSec)
    .slice(0, 5);

  const difficulty: DifficultyRow[] = DIFFICULTIES.map((level) => {
    const rows = questions.filter((row) => row.difficulty === level);
    const correct = rows.filter((row) => row.status === "correct").length;
    const incorrect = rows.filter((row) => row.status === "incorrect").length;
    const unattempted = rows.filter((row) => row.status === "unattempted").length;
    const attempted = correct + incorrect;
    return {
      difficulty: level,
      total: rows.length,
      correct,
      incorrect,
      unattempted,
      accuracy: attempted === 0 ? 0 : Math.round((correct / attempted) * 100),
      avgTimeSec: rows.length === 0 ? 0 : Math.round(sum(rows, (row) => row.timeSec) / rows.length),
    };
  });

  const easyIncorrect = questions.filter(
    (row) => row.difficulty === "Easy" && row.status === "incorrect",
  );
  const easyUnattempted = questions.filter(
    (row) => row.difficulty === "Easy" && row.status === "unattempted",
  );
  const highEffort = questions.filter(
    (row) =>
      row.difficulty !== "Easy" &&
      row.timeSec > 120 &&
      row.status !== "correct",
  );

  const painful: PainfulGroup[] = (
    ["easyIncorrect", "easyUnattempted", "highEffort"] as PainfulKind[]
  ).map((kind) => ({
    kind,
    ...PAINFUL_LABELS[kind],
    questions:
      kind === "easyIncorrect"
        ? easyIncorrect
        : kind === "easyUnattempted"
          ? easyUnattempted
          : highEffort,
  }));

  const painfulQuestions = questions.filter(
    (row) =>
      (row.difficulty === "Easy" && row.status !== "correct") ||
      (row.timeSec > 120 && row.status !== "correct"),
  );

  const easyOpen = questions.filter(
    (row) => row.difficulty === "Easy" && row.status !== "correct",
  );
  const easyMarksLeft =
    easyOpen.length * QUESTION_MARKING.single.correct;

  const wrong = questions.filter((row) => row.status === "incorrect").length;
  const skipped = questions.filter((row) => row.status === "unattempted").length;
  const targetCount = wrong + skipped;
  const potentialMarks = questions
    .filter((row) => row.status !== "correct")
    .reduce(
      (total, row) =>
        total + (QUESTION_MARKING.single.correct - row.marks),
      0,
    );

  const correct = questions.filter((row) => row.status === "correct").length;
  const incorrectRows = questions.filter((row) => row.status === "incorrect");
  const attempted = correct + incorrectRows.length;
  const score = sum(questions, (row) => row.marks);
  const split = scoreSplit(questions);
  const maxScore = attempt.maxScore ?? questions.length * paper.marking.correct;

  const summaries = Object.values(attempt.reattemptResults ?? {});
  const latest = summaries
    .slice()
    .sort((a, b) => b.submittedAt - a.submittedAt)[0];
  const outcome: ReattemptOutcome = {
    marksGained: latest?.marksGained ?? 0,
    hasRun: Boolean(latest),
  };

  return {
    questions,
    scoreSplit: split,
    timing: timingRows(questions),
    time,
    sinks,
    difficulty,
    painful,
    swing: painfulSwing(questions),
    painfulQuestions,
    easyMarksLeft,
    pacing: buildPacing(questions, attempt),
    score,
    maxScore,
    accuracy:
      attempted === 0 ? 0 : Math.round((correct / attempted) * 100),
    correct,
    incorrect: incorrectRows.length,
    unattempted: skipped,
    attempted,
    wrong,
    skipped,
    targetCount,
    potentialMarks,
    tagged:
      paper.questions.length > 0 &&
      paper.questions.every((question) => question.difficultyTagged !== false),
    outcome,
  };
}

/**
 * Six 30-minute rows that merge real elapsed time with the marks the attempt
 * already recorded (REQ-6.3). Time always comes from `session.intervalStats`;
 * marks come from `intervalMarks.buckets`, or are recounted from each
 * question's `answeredBucket` for a legacy attempt (or one mid-flight).
 */
export function intervalRows(
  marks: IntervalMarks | null | undefined,
  intervalStats: Record<string, number[]> | null | undefined,
  questions: AnalysisQuestion[],
): IntervalRow[] {
  const rows: IntervalRow[] = INTERVAL_LABELS.map((label, index) => ({
    index,
    label,
    timeSec: 0,
    attempted: 0,
    correct: 0,
    incorrect: 0,
    positiveScore: 0,
    marksLost: 0,
    netScore: 0,
  }));

  if (intervalStats) {
    for (const slots of Object.values(intervalStats)) {
      if (!Array.isArray(slots)) continue;
      for (let index = 0; index < rows.length; index += 1) {
        const seconds = slots[index];
        if (
          typeof seconds === "number" &&
          Number.isFinite(seconds) &&
          seconds > 0
        ) {
          rows[index].timeSec += seconds;
        }
      }
    }
  }

  const buckets = marks?.buckets;
  if (Array.isArray(buckets) && buckets.length > 0) {
    for (const bucket of buckets) {
      if (!bucket || !Number.isInteger(bucket.bucket)) continue;
      const row = rows[bucket.bucket];
      if (!row) continue;
      row.attempted += bucket.attempted;
      row.correct += bucket.correct;
      row.incorrect += bucket.incorrect;
      row.positiveScore += bucket.positiveScore;
      row.marksLost += bucket.marksLost;
    }
  } else {
    // Legacy fallback: no `intervalMarks` on the record.
    for (const question of questions) {
      const index = question.answeredBucket;
      if (typeof index !== "number" || !Number.isInteger(index)) continue;
      const row = rows[index];
      if (!row) continue;

      if (question.status === "correct") {
        row.attempted += 1;
        row.correct += 1;
        row.positiveScore += Math.max(0, question.marks);
      } else if (question.status === "incorrect") {
        row.attempted += 1;
        row.incorrect += 1;
        row.marksLost += Math.max(0, -question.marks);
      }
    }
  }

  for (const row of rows) {
    row.netScore = row.positiveScore - row.marksLost;
  }

  return rows;
}

/** 30-minute journey, subject split, imbalance flags and diagnostics. */
function buildPacing(
  questions: AnalysisQuestion[],
  attempt: AttemptRecord,
): PacingDiagnostics {
  const intervalStats = attempt.session?.intervalStats ?? {};

  const intervals = intervalRows(
    attempt.intervalMarks,
    intervalStats,
    questions,
  );

  const strongest =
    intervals
      .filter((interval) => interval.attempted > 0)
      .slice()
      .sort((a, b) => b.netScore - a.netScore)[0] ?? null;

  const badges: string[] = [];
  const first = intervals[0];
  if (first && first.attempted === 0 && intervals.some((row) => row.attempted > 0)) {
    badges.push("Slow Start");
  } else if (first && first.netScore < 0) {
    badges.push("Slow Start");
  }

  const head = intervals.slice(0, 3).reduce(
    (acc, row) => ({
      correct: acc.correct + row.correct,
      attempted: acc.attempted + row.attempted,
    }),
    { correct: 0, attempted: 0 },
  );
  const tail = intervals.slice(3).reduce(
    (acc, row) => ({
      correct: acc.correct + row.correct,
      attempted: acc.attempted + row.attempted,
    }),
    { correct: 0, attempted: 0 },
  );
  if (head.attempted >= 3 && tail.attempted >= 3) {
    const headAccuracy = (head.correct / head.attempted) * 100;
    const tailAccuracy = (tail.correct / tail.attempted) * 100;
    if (tailAccuracy + 20 < headAccuracy) badges.push("Final-Hour Accuracy Drop");
  }

  if (badges.length === 0 && head.attempted + tail.attempted > 0) {
    badges.push("Steady Pace");
  }

  const subjectTime: Record<Subject, number> = {
    Physics: 0,
    Chemistry: 0,
    Mathematics: 0,
  };
  for (const row of questions) subjectTime[row.subject] += row.timeSec;

  const timeTotal = Math.max(
    1,
    SUBJECTS.reduce((total, subject) => total + subjectTime[subject], 0),
  );

  const subjects: SubjectRow[] = SUBJECTS.map((subject) => {
    const rows = questions.filter((row) => row.subject === subject);
    const correctRows = rows.filter((row) => row.status === "correct").length;
    const attemptedRows = rows.filter((row) => row.status !== "unattempted")
      .length;
    const score = rows.reduce((total, row) => total + row.marks, 0);
    const minutes = subjectTime[subject] / 60;
    return {
      subject,
      short: SUBJECT_SHORT[subject],
      total: rows.length,
      attempted: attemptedRows,
      timeSec: subjectTime[subject],
      pct: percentOrZero(subjectTime[subject], timeTotal),
      score,
      maxScore: attempt.subjectSplit?.[subject]?.maxScore ??
        rows.length * QUESTION_MARKING.single.correct,
      accuracy:
        attemptedRows === 0
          ? 0
          : Math.round((correctRows / attemptedRows) * 100),
      marksPerMinute: minutes < 0.5 ? 0 : Math.round((score / minutes) * 10) / 10,
    };
  });

  const flags: string[] = [];
  const chemistry = subjects.find((row) => row.subject === "Chemistry");
  if (chemistry && chemistry.total > 0 && chemistry.timeSec > 55 * 60) {
    flags.push(
      `Chemistry took ${Math.round(chemistry.timeSec / 60)} min — over the 55 min ceiling.`,
    );
  }
  for (const row of subjects) {
    if (row.total > 0 && row.timeSec < 25 * 60) {
      flags.push(
        `${row.subject} got only ${Math.round(row.timeSec / 60)} min — under the 25 min floor.`,
      );
    }
  }

  const summaryLine = `${SUBJECTS.map(
    (subject) => `${SUBJECT_SHORT[subject]}: ${Math.round(subjectTime[subject] / 60)}m`,
  ).join(" | ")} • Strongest window: ${strongest?.label ?? "—"}`;

  return {
    intervals,
    strongestWindow: strongest?.label ?? null,
    badges,
    subjects,
    flags,
    summaryLine,
  };
}

/** One solution block: prose, or a GFM table with every cell kept verbatim. */
export type SolutionBlock =
  | { kind: "text"; text: string }
  | { kind: "table"; head: string[]; rows: string[][] };

/** Split on `|` only outside `$...$` spans, so `$|x - 1|$` stays one cell. */
function splitOutsideMath(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inMath = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "\\" && index + 1 < line.length) {
      current += char + line[index + 1];
      index += 1;
      continue;
    }
    if (char === "$") inMath = !inMath;
    if (char === "|" && !inMath) {
      cells.push(current);
      current = "";
      continue;
    }
    current += char;
  }

  cells.push(current);
  return cells;
}

/** The trimmed cells of a `| a | b |` line, or `null` when it is not one. */
function pipeCells(line: string): string[] | null {
  const trimmed = line.trim();
  if (
    trimmed.length < 2 ||
    !trimmed.startsWith("|") ||
    !trimmed.endsWith("|")
  ) {
    return null;
  }
  const cells = splitOutsideMath(trimmed)
    .slice(1, -1)
    .map((cell) => cell.trim());
  return cells.length > 0 ? cells : null;
}

function isSeparatorRow(line: string): boolean {
  const cells = pipeCells(line);
  return Boolean(
    cells && cells.every((cell) => /^:?-{2,}:?$/.test(cell)),
  );
}

/**
 * Splits a solution into prose and pipe tables so a Markdown table renders as
 * a real `<table>` instead of a wall of raw pipes (REQ-8.3). A malformed table
 * (row width mismatch) falls back to the whole text, never a broken grid.
 */
export function solutionBlocks(text: string): SolutionBlock[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const blocks: SolutionBlock[] = [];
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join("\n").trim();
    if (joined) blocks.push({ kind: "text", text: joined });
    buffer = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const head = pipeCells(lines[index]);
    const separator = lines[index + 1];
    if (!head || separator === undefined || !isSeparatorRow(separator)) {
      buffer.push(lines[index]);
      continue;
    }

    const rows: string[][] = [];
    let cursor = index + 2;
    while (cursor < lines.length) {
      const row = pipeCells(lines[cursor]);
      if (!row) break;
      rows.push(row);
      cursor += 1;
    }

    if (rows.some((row) => row.length !== head.length)) {
      return [{ kind: "text", text }];
    }

    flush();
    blocks.push({ kind: "table", head, rows });
    index = cursor - 1;
  }

  flush();
  return blocks;
}

/* Score-trend modes (REQ-5.1). `full` = 300-mark mocks only, raw marks;
   `percent` = every attempt normalized to 0–100. */
export type TrendMode = "full" | "percent";
export type TrendRange = "last10" | "all";

/** `full` keeps only 300-mark papers; `percent` keeps every attempt. */
export function trendSeries(
  attempts: AttemptRecord[],
  mode: TrendMode,
): AttemptRecord[] {
  if (mode === "percent") return attempts;
  return attempts.filter((attempt) => (attempt.maxScore || 300) === 300);
}

/** Initial mode: `full` only when the open attempt is a 300-mark paper. */
export function defaultTrendMode(
  attempt: Pick<AttemptRecord, "maxScore"> | null | undefined,
): TrendMode {
  return attempt && (attempt.maxScore || 300) === 300 ? "full" : "percent";
}

/** The plotted score on the current axis. */
export function trendValue(
  attempt: Pick<AttemptRecord, "score" | "maxScore">,
  mode: TrendMode,
): number {
  if (mode === "full") return attempt.score;
  const max = attempt.maxScore || 300;
  if (max <= 0) return 0;
  return Math.round((attempt.score / max) * 1000) / 10;
}

/** The top of the axis: 100 in percent mode, the paper's max in full mode. */
export function trendMax(
  attempt: Pick<AttemptRecord, "maxScore">,
  mode: TrendMode,
): number {
  return mode === "percent" ? 100 : attempt.maxScore || 300;
}

/** The 99%ile line uses the same divisor as `trendValue` in percent mode. */
export function trendBenchmarkValue(
  p99Score: number | null | undefined,
  maxScore: number,
  mode: TrendMode,
): number | null {
  if (typeof p99Score !== "number" || !Number.isFinite(p99Score)) return null;
  if (mode === "full") return p99Score;
  const max = maxScore || 300;
  if (max <= 0) return null;
  return Math.round((p99Score / max) * 1000) / 10;
}

/** `last10` keeps the newest `limit` items of a newest-first list. */
export function trendWindow<T>(
  items: T[],
  range: TrendRange,
  limit = 10,
): T[] {
  if (range === "all") return items;
  return items.slice(0, Math.max(0, limit));
}

/** Bento tab ids in URL order: the single source for `?tab=` parsing. */
export type DashboardTabId =
  | "overview"
  | "difficulty"
  | "pacing"
  | "reattempt"
  | "solutions";

export const DASHBOARD_TAB_IDS: readonly DashboardTabId[] = [
  "overview",
  "difficulty",
  "pacing",
  "reattempt",
  "solutions",
];

/**
 * A bare `as TabId` cast let `/analysis/:id?tab=foo` pass every panel guard
 * and render a blank body, so an unknown value now defaults to Overview.
 */
export function parseTabId(value: string | null | undefined): DashboardTabId {
  if (!value) return "overview";
  return (DASHBOARD_TAB_IDS as readonly string[]).includes(value)
    ? (value as DashboardTabId)
    : "overview";
}
