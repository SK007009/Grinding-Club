import type { Paper, QuestionType, Subject } from "../types";
import type { NewTestAttempt } from "./supabase";
import {
  deriveStatus,
  intervalBucket,
  subjectsFromIntervals,
  type TestSession,
} from "./session";
import { evaluate, type AnswerVerdict, type TestResult } from "./scoring";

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
  timeSec: number;
  /** 30-minute window (0–5) in which the final answer was locked, else null. */
  answeredBucket: number | null;
  bookmarked: boolean;
}

/** Per-subject seconds for each of the six 30-minute windows. */
export type IntervalJourney = Record<Subject, number[]>;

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

export function listAttemptRecords(): AttemptRecord[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(ATTEMPTS_HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isAttemptRecord)
      .sort((a, b) => b.submittedAt - a.submittedAt);
  } catch {
    return [];
  }
}

export function getAttemptRecord(attemptId: string | undefined): AttemptRecord | null {
  if (!attemptId) return null;
  return listAttemptRecords().find((record) => record.attemptId === attemptId) ?? null;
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
      ATTEMPTS_HISTORY_KEY,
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
      ATTEMPTS_HISTORY_KEY,
      JSON.stringify(history.slice(0, MAX_HISTORY)),
    );
  } catch {
    // Quota/private mode: the attempt still opens from the in-memory navigation.
  }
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
    questionMetrics: buildQuestionMetrics(paper, session, result),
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
