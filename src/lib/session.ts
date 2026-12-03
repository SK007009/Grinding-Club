import type { Paper, Question, QuestionStatus, Subject } from "../types";

/**
 * The active test lives in localStorage so an accidental refresh (or a crash)
 * never loses answers, marks, visited flags, per-question time or the deadline.
 * The key is per paper, and `endsAt` is an absolute timestamp so reloading
 * cannot extend the exam.
 */
const STORAGE_PREFIX = "cbt_active_";

/** 30-minute telemetry windows: intervalStats has exactly this many slots. */
export const INTERVAL_SECONDS = 1800;
export const INTERVAL_COUNT = 6;
export const SUBJECT_LIST: Subject[] = ["Physics", "Chemistry", "Mathematics"];

/** Six zeroed 30-minute slots. */
export function emptyIntervals(): number[] {
  return Array.from({ length: INTERVAL_COUNT }, () => 0);
}

/** Exam-time position → telemetry window (0–5); never out of range. */
export function intervalBucket(elapsedSec: number): number {
  const safe = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  return Math.min(INTERVAL_COUNT - 1, Math.floor(safe / INTERVAL_SECONDS));
}

function emptyJourney(): Record<Subject, number[]> {
  return {
    Physics: emptyIntervals(),
    Chemistry: emptyIntervals(),
    Mathematics: emptyIntervals(),
  };
}

/** Per-question intervals folded into per-subject 30-minute windows. */
export function subjectsFromIntervals(
  questions: Question[],
  intervalStats: Record<string, number[]>,
): Record<Subject, number[]> {
  const journey = emptyJourney();

  for (const question of questions) {
    const stats = intervalStats[question.id];
    if (!Array.isArray(stats)) continue;
    const target = journey[question.subject];
    for (let bucket = 0; bucket < INTERVAL_COUNT; bucket += 1) {
      const seconds = Number(stats[bucket] ?? 0);
      if (Number.isFinite(seconds) && seconds > 0) {
        target[bucket] = (target[bucket] ?? 0) + seconds;
      }
    }
  }

  return journey;
}

export interface TestSession {
  version: 1;
  paperId: string;
  status: "active" | "submitted";
  startedAt: number;
  /** Absolute deadline (epoch ms); survives refresh. */
  endsAt: number;
  submittedAt: number | null;
  remainingSeconds: number;
  currentIndex: number;
  visited: Record<string, boolean>;
  marked: Record<string, boolean>;
  /** Option id for single-correct, numeric string for numerical. */
  answers: Record<string, string | null>;
  /** Seconds accumulated per question id. */
  timeSpent: Record<string, number>;
  /**
   * Six 30-minute slots of seconds spent on each question, so advanced
   * analysis can tell a fast-but-sloppy 10 minutes from a slow final half hour.
   */
  intervalStats: Record<string, number[]>;
  /** Times each question was shown, including the first visit. */
  visitCount: Record<string, number>;
  /** Elapsed exam seconds when the student locked their final answer. */
  answeredAtElapsedSec: Record<string, number>;
  /** Per-subject seconds per 30-minute window, captured on every jump. */
  timeByBucket: Record<Subject, number[]>;
}

export function sessionKey(paperId: string): string {
  return `${STORAGE_PREFIX}${paperId}`;
}

export function createSession(paper: Paper): TestSession {
  const now = Date.now();
  const seconds = (paper.durationMinutes || 180) * 60;
  return {
    version: 1,
    paperId: paper.paperId,
    status: "active",
    startedAt: now,
    endsAt: now + seconds * 1000,
    submittedAt: null,
    remainingSeconds: seconds,
    currentIndex: 0,
    visited: {},
    marked: {},
    answers: {},
    timeSpent: {},
    intervalStats: {},
    visitCount: {},
    answeredAtElapsedSec: {},
    timeByBucket: emptyJourney(),
  };
}

export function saveSession(session: TestSession): void {
  if (typeof localStorage === "undefined") return;
  // Only live attempts belong in the resume slot; submitted or expired runs
  // are recorded in cbt_attempts_history instead.
  if (session.status !== "active" || session.remainingSeconds <= 0) return;
  try {
    localStorage.setItem(sessionKey(session.paperId), JSON.stringify(session));
  } catch {
    // Private mode or quota exceeded: the in-memory session still works.
  }
}

export function loadSession(paperId: string): TestSession | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(sessionKey(paperId));
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<TestSession>;
    if (!parsed || parsed.version !== 1 || parsed.paperId !== paperId) return null;

    const session: TestSession = {
      version: 1,
      paperId,
      status: parsed.status === "submitted" ? "submitted" : "active",
      startedAt: typeof parsed.startedAt === "number" ? parsed.startedAt : Date.now(),
      endsAt: typeof parsed.endsAt === "number" ? parsed.endsAt : Date.now(),
      submittedAt: typeof parsed.submittedAt === "number" ? parsed.submittedAt : null,
      remainingSeconds:
        typeof parsed.remainingSeconds === "number" ? parsed.remainingSeconds : 0,
      currentIndex:
        Number.isInteger(parsed.currentIndex) && (parsed.currentIndex as number) >= 0
          ? (parsed.currentIndex as number)
          : 0,
      visited: parsed.visited ?? {},
      marked: parsed.marked ?? {},
      answers: parsed.answers ?? {},
      timeSpent: parsed.timeSpent ?? {},
      intervalStats: parsed.intervalStats ?? {},
      visitCount: parsed.visitCount ?? {},
      answeredAtElapsedSec: parsed.answeredAtElapsedSec ?? {},
      timeByBucket: parsed.timeByBucket ?? emptyJourney(),
    };

    // Submitted runs are never resumable; they live in attempt history.
    if (session.status !== "active") return null;

    return session;
  } catch {
    return null;
  }
}

export function clearSession(paperId: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(sessionKey(paperId));
  } catch {
    // ignore
  }
}

export function hasAnswer(session: TestSession, questionId: string): boolean {
  const value = session.answers[questionId];
  return value !== null && value !== undefined && value.trim() !== "";
}

/**
 * NTA palette state derived from the session (never stored twice):
 * marked wins, then visited/answered.
 */
export function deriveStatus(session: TestSession, questionId: string): QuestionStatus {
  const marked = Boolean(session.marked[questionId]);
  const answered = hasAnswer(session, questionId);

  if (marked) return answered ? "answeredMarked" : "marked";
  if (!session.visited[questionId]) return "notVisited";
  return answered ? "answered" : "notAnswered";
}

export function totalTimeSpent(session: TestSession): number {
  return Object.values(session.timeSpent).reduce((sum, seconds) => sum + seconds, 0);
}
