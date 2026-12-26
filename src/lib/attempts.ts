import type { Paper, QuestionType, Subject } from "../types";
import type { NewTestAttempt } from "./supabase";
import { accountStorageKey } from "./accountScope";
import {
  INTERVAL_COUNT,
  deriveStatus,
  intervalBucket,
  subjectsFromIntervals,
  type TestSession,
} from "./session";
import {
  QUESTION_MARKING,
  evaluate,
  type AnswerVerdict,
  type TestResult,
} from "./scoring";

/**
 * Completed attempts are the source of truth for analysis. They are written to
 * localStorage BEFORE any network sync, so a guest session, expired JWT, RLS
 * error or offline device can still open `/analysis/:attemptId`.
 */
export const ATTEMPTS_HISTORY_KEY = "cbt_attempts_history";
const MAX_HISTORY = 60;

export type AttemptSource = "pyq" | "custom_pdf";

export interface AttemptResponse {
  qId: string;
  answer: string | null;
  status: QuestionStatusLike;
  timeSec: number;
  marked: boolean;
}

type QuestionStatusLike =
  | "correct"
  | "incorrect"
  | "unattempted"
  | "answered"
  | "notAnswered"
  | "notVisited"
  | "marked"
  | "answeredMarked";

/** One row per question: everything a Mistakes Hub / re-attempt needs. */
export interface QuestionMetric {
  qId: string;
  questionNumber: number;
  subject: Subject;
  chapter: string;
  difficulty: string;
  type: QuestionType;
  selectedAnswer: string | null;
  correctAnswer: string;
  status: AnswerVerdict;
  /** Actual marks awarded under the paper's section rules. */
  marks?: number;
  timeSec: number;
  /** 30-minute window (0–5) in which the final answer was locked, else null. */
  answeredBucket: number | null;
  bookmarked: boolean;
}

/** Per-subject seconds for each of the six 30-minute windows. */
export type IntervalJourney = Record<Subject, number[]>;

/** Marks in one 30-minute window; `bucket` is its 0..5 index. */
export interface IntervalMarkBucket {
  bucket: number;
  attempted: number;
  correct: number;
  incorrect: number;
  positiveScore: number;
  marksLost: number;
  netScore: number;
}

/** Six windows plus the paper-wide total (REQ-7.2). */
export interface IntervalMarks {
  /** Index 0..5, always length 6. */
  buckets: IntervalMarkBucket[];
  total: IntervalMarkBucket;
}

/** The total row is not a window: it carries this sentinel bucket id. */
export const TOTAL_MARKS_BUCKET = -1;

function emptyMarkBucket(bucket: number): IntervalMarkBucket {
  return {
    bucket,
    attempted: 0,
    correct: 0,
    incorrect: 0,
    positiveScore: 0,
    marksLost: 0,
    netScore: 0,
  };
}

/** One question folded in; `netScore` is derived, never accumulated. */
function withMetric(
  bucket: IntervalMarkBucket,
  metric: QuestionMetric,
): IntervalMarkBucket {
  if (metric.status !== "correct" && metric.status !== "incorrect") {
    return bucket;
  }

  const marking = QUESTION_MARKING[metric.type];
  const correct = metric.status === "correct";
  const positiveScore =
    bucket.positiveScore + (correct ? (metric.marks ?? marking.correct) : 0);
  const marksLost =
    bucket.marksLost + (correct ? 0 : Math.abs(metric.marks ?? marking.incorrect));

  return {
    ...bucket,
    attempted: bucket.attempted + 1,
    correct: bucket.correct + (correct ? 1 : 0),
    incorrect: bucket.incorrect + (correct ? 0 : 1),
    positiveScore,
    marksLost,
    netScore: positiveScore - marksLost,
  };
}

/**
 * Buckets each question by the 30-minute window in which its final answer
 * was locked; a metric without an `answeredBucket` is counted in `total`
 * only. `netScore === positiveScore - marksLost` holds in every row.
 */
export function buildIntervalMarks(metrics: QuestionMetric[]): IntervalMarks {
  let buckets = Array.from({ length: INTERVAL_COUNT }, (_, bucket) =>
    emptyMarkBucket(bucket),
  );
  let total = emptyMarkBucket(TOTAL_MARKS_BUCKET);

  for (const metric of metrics) {
    total = withMetric(total, metric);

    const index = metric.answeredBucket;
    if (typeof index === "number" && index >= 0 && index < INTERVAL_COUNT) {
      buckets = buckets.map((bucket, position) =>
        position === index ? withMetric(bucket, metric) : bucket,
      );
    }
  }

  return { buckets, total };
}

export interface SubjectSplitEntry {
  total: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  timeSec: number;
  maxScore: number;
  score: number;
}

export type SubjectSplit = Record<Subject, SubjectSplitEntry>;

/** One fresh solve inside Clean Re-Attempt Mode. */
export interface ReattemptAnswer {
  answer: string | null;
  status: AnswerVerdict;
  timeSec: number;
  errorTag: string | null;
}

/** Clean Re-Attempt Mode results, keyed by re-attempt id. */
export interface ReattemptSummary {
  attemptId: string;
  submittedAt: number;
  score: number;
  maxScore: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  timeSeconds: number;
  /** Marks the re-attempt unlocked compared with the original attempt. */
  marksGained: number;
  /** Fresh answers, so reopening the re-attempt resumes where it stopped. */
  answers: Record<string, ReattemptAnswer>;
}

export type ReattemptResults = Record<string, ReattemptSummary>;

/** The compact payload shared by `cbt_attempts_history` and `responses_json`. */
export interface AttemptTelemetry {
  durationSec: number;
  subjectSplit: SubjectSplit;
  intervalJourney: IntervalJourney;
  questionMetrics: QuestionMetric[];
  reattemptResults: ReattemptResults;
}

export interface AttemptRecord extends AttemptTelemetry {
  version: 1;
  attemptId: string;
  testId: string;
  testSource: AttemptSource;
  testTitle: string;
  submittedAt: number;
  durationMinutes: number;
  score: number;
  maxScore: number;
  accuracy: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  timeSeconds: number;
  responses: AttemptResponse[];
  timings: Record<string, number>;
  /** Submitted snapshot: enough to rebuild every question verdict offline. */
  session: TestSession;
  /** Per-window marks, next to the journey (REQ-7.2). */
  intervalMarks: IntervalMarks;
  /** Live shift benchmark fetched for the dashed 99%ile line. */
  p99Score?: number | null;
  p95Score?: number | null;
  p90Score?: number | null;
  p99SourceTitle?: string | null;
  p99SourceUrl?: string | null;
  p99IsEstimated?: boolean;
  p99ShiftKey?: string | null;
}

export function createAttemptId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `attempt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isAttemptRecord(value: unknown): value is AttemptRecord {
  const record = value as Partial<AttemptRecord> | null;
  return Boolean(
    record &&
      record.version === 1 &&
      typeof record.attemptId === "string" &&
      typeof record.testId === "string" &&
      typeof record.testTitle === "string" &&
      record.session,
  );
}

/**
 * Legacy records saved before Slice 1 carry no `intervalMarks`. Derive the six
 * windows from `questionMetrics` instead, and normalize absent 99%ile fields
 * to `null` so the analysis UI never has to tell `undefined` from missing
 * (REQ-1.4). An existing, complete `intervalMarks` is kept by reference.
 */
export function normalizeAttemptRecord(record: AttemptRecord): AttemptRecord {
  const marks = record.intervalMarks as IntervalMarks | undefined;
  const intervalMarks =
    Array.isArray(marks?.buckets) &&
    marks.buckets.length === INTERVAL_COUNT &&
    marks.total
      ? marks
      : buildIntervalMarks(record.questionMetrics ?? []);

  return {
    ...record,
    intervalMarks,
    p99Score: record.p99Score ?? null,
    p95Score: record.p95Score ?? null,
    p90Score: record.p90Score ?? null,
  };
}

/**
 * The one parse/validate step for stored attempts (REQ-1.1): both routes read
 * through this module, so no component ever parses `cbt_attempts_history`.
 * Bad JSON, a non-array payload or a malformed record is dropped, never thrown.
 */
export function parseAttemptHistory(
  raw: string | null | undefined,
): AttemptRecord[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isAttemptRecord)
      .map(normalizeAttemptRecord)
      .sort((a, b) => b.submittedAt - a.submittedAt);
  } catch {
    return [];
  }
}

/** Pure lookup over an already-parsed list, shared by both analysis routes. */
export function findAttemptRecord(
  records: readonly AttemptRecord[],
  attemptId: string | undefined,
): AttemptRecord | null {
  if (!attemptId) return null;
  return records.find((record) => record.attemptId === attemptId) ?? null;
}

export function listAttemptRecords(): AttemptRecord[] {
  if (typeof localStorage === "undefined") return [];
  return parseAttemptHistory(localStorage.getItem(accountStorageKey(ATTEMPTS_HISTORY_KEY)));
}

export function getAttemptRecord(attemptId: string | undefined): AttemptRecord | null {
  return findAttemptRecord(listAttemptRecords(), attemptId);
}

export function latestAttemptRecord(): AttemptRecord | null {
  return listAttemptRecords()[0] ?? null;
}

export function latestAttemptForTest(testId: string | undefined): AttemptRecord | null {
  if (!testId) return null;
  return listAttemptRecords().find((record) => record.testId === testId) ?? null;
}

/** Marks a re-attempt unlocks on one question: wrong → +5, skipped → +4. */
export function reattemptGain(metric: QuestionMetric): number {
  if (metric.status === "incorrect") return 5;
  if (metric.status === "unattempted") return 4;
  return 0;
}

/** Rewrite one stored attempt (Clean Re-Attempt Mode progress). */
export function updateAttemptRecord(
  attemptId: string,
  update: (record: AttemptRecord) => AttemptRecord,
): AttemptRecord | null {
  if (typeof localStorage === "undefined") return null;
  const history = listAttemptRecords();
  const index = history.findIndex((entry) => entry.attemptId === attemptId);
  if (index === -1) return null;

  const next = update(history[index]);
  history[index] = next;
  try {
    localStorage.setItem(
      accountStorageKey(ATTEMPTS_HISTORY_KEY),
      JSON.stringify(history.slice(0, MAX_HISTORY)),
    );
  } catch {
    return null;
  }
  return next;
}

export function saveAttemptRecord(record: AttemptRecord): void {
  if (typeof localStorage === "undefined") return;
  const history = listAttemptRecords().filter(
    (entry) => entry.attemptId !== record.attemptId,
  );
  history.unshift(record);
  try {
    localStorage.setItem(
      accountStorageKey(ATTEMPTS_HISTORY_KEY),
      JSON.stringify(history.slice(0, MAX_HISTORY)),
    );
  } catch {
    // Quota/private mode: the attempt still opens from the in-memory navigation.
  }
}

/** Injected writers, so Vitest never touches localStorage or IndexedDB. */
export interface AttemptWriters {
  local: (record: AttemptRecord) => void;
  indexedDb: (record: AttemptRecord) => Promise<void>;
}

/**
 * Persists a submitted attempt (REQ-8.1): the local history writer runs
 * FIRST and synchronously, so guests, offline devices and expired tokens
 * still open `/analysis/:attemptId`. The IndexedDB copy is best-effort: a
 * rejection resolves `false` instead of blocking navigation, and a local
 * throw propagates without starting IndexedDB.
 */
export function persistAttemptRecord(
  record: AttemptRecord,
  writers: AttemptWriters,
): { local: boolean; indexedDb: Promise<boolean> } {
  writers.local(record);

  let indexedDb: Promise<boolean>;
  try {
    indexedDb = writers.indexedDb(record).then(
      () => true,
      () => false,
    );
  } catch {
    // A synchronous IDB failure (e.g. `indexedDB` missing) is just a miss.
    indexedDb = Promise.resolve(false);
  }

  return { local: true, indexedDb };
}

/** One row per question, numbered in paper order. */
export function buildQuestionMetrics(
  paper: Paper,
  session: TestSession,
  result: TestResult,
): QuestionMetric[] {
  const numbers = new Map(
    paper.questions.map((question, index) => [question.id, index + 1]),
  );

  return result.results.map((row, index) => {
    const answeredAt = session.answeredAtElapsedSec?.[row.question.id];
    return {
      qId: row.question.id,
      questionNumber: numbers.get(row.question.id) ?? index + 1,
      subject: row.question.subject,
      chapter: row.question.chapter || "Uncategorized",
      difficulty: row.question.difficulty || "untagged",
      type: row.question.type,
      selectedAnswer: row.answer,
      correctAnswer: row.question.correctAnswer,
      status: row.verdict,
      marks: row.marks,
      timeSec: row.timeSpentSeconds,
      answeredBucket:
        typeof answeredAt === "number" ? intervalBucket(answeredAt) : null,
      bookmarked: row.marked,
    };
  });
}

export function buildSubjectSplit(result: TestResult): SubjectSplit {
  const split = {
    Physics: emptySplitEntry(),
    Chemistry: emptySplitEntry(),
    Mathematics: emptySplitEntry(),
  };

  for (const row of result.bySubject) {
    split[row.subject] = {
      total: row.total,
      attempted: row.attempted,
      correct: row.correct,
      incorrect: row.incorrect,
      unattempted: row.unattempted,
      timeSec: row.timeSeconds,
      maxScore: row.maxScore,
      score: row.score,
    };
  }

  return split;
}

function emptySplitEntry(): SubjectSplitEntry {
  return {
    total: 0,
    attempted: 0,
    correct: 0,
    incorrect: 0,
    unattempted: 0,
    timeSec: 0,
    maxScore: 0,
    score: 0,
  };
}

export function buildAttemptRecord(
  paper: Paper,
  session: TestSession,
  result: TestResult,
): AttemptRecord {
  const submittedAt = session.submittedAt ?? Date.now();
  const durationMinutes = paper.durationMinutes || 180;
  const durationSec = Math.min(
    durationMinutes * 60,
    Math.max(0, Math.round((submittedAt - session.startedAt) / 1000)),
  );
  const questionMetrics = buildQuestionMetrics(paper, session, result);

  return {
    version: 1,
    attemptId: createAttemptId(),
    testId: paper.paperId,
    testSource: paper.paperId.startsWith("pdf-") ? "custom_pdf" : "pyq",
    testTitle: paper.title,
    submittedAt,
    durationMinutes,
    durationSec,
    subjectSplit: buildSubjectSplit(result),
    intervalJourney: subjectsFromIntervals(
      paper.questions,
      session.intervalStats ?? {},
    ),
    intervalMarks: buildIntervalMarks(questionMetrics),
    questionMetrics,
    // Clean Re-Attempt Mode fills this in when the attempt is re-run.
    reattemptResults: {},
    score: result.totalScore,
    maxScore: result.maxScore,
    accuracy: result.accuracy,
    attempted: result.attempted,
    correct: result.correct,
    incorrect: result.incorrect,
    unattempted: result.unattempted,
    timeSeconds: result.timeSeconds,
    responses: result.results.map((row) => ({
      qId: row.question.id,
      answer: row.answer,
      status: deriveStatus(session, row.question.id),
      timeSec: row.timeSpentSeconds,
      marked: row.marked,
    })),
    timings: { ...session.timeSpent },
    session,
  };
}

/** Compact Supabase payload; the full attempt already exists locally. */
export function toNewTestAttempt(record: AttemptRecord): NewTestAttempt {
  const telemetry: AttemptTelemetry = {
    durationSec: record.durationSec,
    subjectSplit: record.subjectSplit,
    intervalJourney: record.intervalJourney,
    questionMetrics: record.questionMetrics,
    reattemptResults: record.reattemptResults,
  };

  return {
    id: record.attemptId,
    test_source: record.testSource,
    test_title: record.testTitle,
    score: record.score,
    max_score: record.maxScore,
    accuracy: record.accuracy,
    // testId lets synced cloud attempts be matched to their paper.
    responses_json: { ...telemetry, testId: record.testId },
  };
}

/** Recompute from the paper when possible; otherwise trust the stored summary. */
export function resultForAttempt(
  paper: Paper,
  attempt: AttemptRecord,
): TestResult {
  try {
    return evaluate(paper, attempt.session);
  } catch {
    return {
      results: [],
      totalScore: attempt.score,
      maxScore: attempt.maxScore,
      attempted: attempt.attempted,
      correct: attempt.correct,
      incorrect: attempt.incorrect,
      unattempted: attempt.unattempted,
      accuracy: attempt.accuracy,
      timeSeconds: attempt.timeSeconds,
      bySubject: [],
    };
  }
}
