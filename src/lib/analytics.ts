import type { Paper, Question, Subject } from "../types";
import type { AttemptRecord, QuestionMetric } from "./attempts";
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

export interface IntervalRow {
  index: number;
  label: string;
  attempted: number;
  correct: number;
  incorrect: number;
  netMarks: number;
  timeSec: number;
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
  time: TimeQuality;
  sinks: AnalysisQuestion[];
  difficulty: DifficultyRow[];
  painful: PainfulGroup[];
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
      marks: marksFor(verdictOf(metric)),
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
  const maxScore = Math.max(
    attempt.maxScore,
    questions.length * QUESTION_MARKING.single.correct,
  );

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
    time,
    sinks,
    difficulty,
    painful,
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

/** 30-minute journey, subject split, imbalance flags and diagnostics. */
function buildPacing(
  questions: AnalysisQuestion[],
  attempt: AttemptRecord,
): PacingDiagnostics {
  const intervalStats = attempt.session?.intervalStats ?? {};

  const intervals: IntervalRow[] = INTERVAL_LABELS.map((label, index) => ({
    index,
    label,
    attempted: 0,
    correct: 0,
    incorrect: 0,
    netMarks: 0,
    timeSec: 0,
  }));

  const windowOf = (row: AnalysisQuestion): number | null => {
    const slots = intervalStats[row.qId];
    if (Array.isArray(slots) && slots.some((sec) => sec > 0)) {
      let best = 0;
      for (let index = 1; index < INTERVAL_LABELS.length; index += 1) {
        if ((slots[index] ?? 0) > (slots[best] ?? 0)) best = index;
      }
      return best;
    }
    return typeof row.answeredBucket === "number" ? row.answeredBucket : null;
  };

  for (const row of questions) {
    const bucket = windowOf(row);
    if (bucket === null || !intervals[bucket]) continue;

    const interval = intervals[bucket];
    interval.timeSec += row.timeSec;
    if (row.status === "correct") {
      interval.correct += 1;
      interval.attempted += 1;
      interval.netMarks += QUESTION_MARKING.single.correct;
    } else if (row.status === "incorrect") {
      interval.incorrect += 1;
      interval.attempted += 1;
      interval.netMarks += QUESTION_MARKING.single.incorrect;
    }
  }

  const strongest =
    intervals
      .filter((interval) => interval.attempted > 0)
      .slice()
      .sort((a, b) => b.netMarks - a.netMarks)[0] ?? null;

  const badges: string[] = [];
  const first = intervals[0];
  if (first && first.attempted === 0 && intervals.some((row) => row.attempted > 0)) {
    badges.push("Slow Start");
  } else if (first && first.netMarks < 0) {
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
      maxScore: rows.length * QUESTION_MARKING.single.correct,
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
