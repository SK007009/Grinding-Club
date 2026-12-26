import type { Paper, Question, QuestionStatus, Subject } from "../types";
import { accountStorageKey } from "./accountScope";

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
  return accountStorageKey(`${STORAGE_PREFIX}${paperId}`);
}

export function createSession(paper: Paper, now = Date.now()): TestSession {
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

/**
 * Pure hydration: validates an already-parsed payload and rebuilds a live
 * session, defaulting anything a corrupted or older record could miss.
 * Storage access lives in `loadSession`, so Vitest can exercise this without
 * touching localStorage or timers.
 */
export function hydrateSession(
  raw: unknown,
  paperId: string,
  now: number,
): TestSession | null {
  if (!raw || typeof raw !== "object") return null;

  const parsed = raw as Partial<TestSession>;
  if (parsed.version !== 1 || parsed.paperId !== paperId) return null;
  // Submitted runs are never resumable; they live in attempt history.
  if (parsed.status !== "active") return null;

  const index = parsed.currentIndex;
  return {
    version: 1,
    paperId,
    status: "active",
    startedAt: finiteNumber(parsed.startedAt, now),
    endsAt: finiteNumber(parsed.endsAt, now),
    submittedAt: finiteNumber(parsed.submittedAt, null),
    remainingSeconds: finiteNumber(parsed.remainingSeconds, 0),
    currentIndex: Number.isInteger(index) && (index as number) >= 0 ? (index as number) : 0,
    visited: parsed.visited ?? {},
    marked: parsed.marked ?? {},
    answers: parsed.answers ?? {},
    timeSpent: parsed.timeSpent ?? {},
    intervalStats: parsed.intervalStats ?? {},
    visitCount: parsed.visitCount ?? {},
    answeredAtElapsedSec: parsed.answeredAtElapsedSec ?? {},
    timeByBucket: parsed.timeByBucket ?? emptyJourney(),
  };
}

/** Keep a finite number, otherwise the fallback (null allowed for timestamps). */
function finiteNumber<T extends number | null>(value: unknown, fallback: T): number | T {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function loadSession(paperId: string): TestSession | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(sessionKey(paperId));
    if (!raw) return null;
    return hydrateSession(JSON.parse(raw), paperId, Date.now());
  } catch {
    return null;
  }
}

/**
 * Boot decisions stay pure: the caller injects storage reads so Vitest can
 * exercise the whole `?fresh=1` / resume / expiry ordering without a browser.
 */
export type ExamPhase =
  | "loading"
  | "ready"
  | "running"
  | "submitting"
  | "submitted";

/** Recognises only the `fresh` key (`fresh=1`), never a substring match. */
export function parseFreshFlag(search: string): boolean {
  return new URLSearchParams(search).get("fresh") === "1";
}

/** Removes ONLY `fresh`: every other query param survives a refresh. */
export function stripFreshFlag(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("fresh");
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

export interface BootInput {
  paper: Paper;
  /** Raw `location.search`, e.g. "?fresh=1" (this module never reads window). */
  search: string;
  now: number;
  /** Injected so tests never touch localStorage. */
  readSession: (paperId: string) => TestSession | null;
}

export interface BootResult {
  /** Session to hand to the runner (fresh or resumed). */
  session: TestSession;
  phase: "ready" | "running";
  timeLeft: number;
  /** True when `?fresh=1` overrode a stored record; the caller clears it. */
  wiped: boolean;
  resumeCandidate: TestSession | null;
}

/**
 * Ordering is fixed: `fresh` wipes before hydration, so a `?fresh=1` boot can
 * never hand back a resume candidate, and an expired record is never resumable.
 */
export function bootExam({
  paper,
  search,
  now,
  readSession,
}: BootInput): BootResult {
  const fresh = parseFreshFlag(search);
  const stored = readSession(paper.paperId);

  if (!fresh && stored) {
    const remaining = Math.max(0, Math.round((stored.endsAt - now) / 1000));
    if (remaining > 0) {
      const live = { ...stored, remainingSeconds: remaining };
      return {
        session: live,
        phase: "ready",
        timeLeft: remaining,
        wiped: false,
        resumeCandidate: live,
      };
    }
  }

  const created = createSession(paper, now);
  return {
    session: created,
    phase: "running",
    timeLeft: created.remainingSeconds,
    wiped: fresh && stored !== null,
    resumeCandidate: null,
  };
}

/** The countdown may only run for a live, loaded attempt with time left. */
export function canTick(input: {
  phase: ExamPhase;
  session: TestSession | null;
  timeLeft: number | null;
  questionCount: number;
}): boolean {
  return (
    input.phase === "running" &&
    input.session !== null &&
    input.timeLeft !== null &&
    input.timeLeft > 0 &&
    input.questionCount > 0
  );
}

/** Auto-submit fires exactly at zero, once, and never from a dead phase. */
export function shouldAutoSubmit(input: {
  phase: ExamPhase;
  timeLeft: number | null;
  questionCount: number;
}): boolean {
  return (
    input.phase === "running" &&
    input.timeLeft === 0 &&
    input.questionCount > 0
  );
}

/** 5 s persistence throttle (A5); forced saves bypass it. */
export const SESSION_PERSIST_INTERVAL_MS = 5000;

/**
 * Pure: books whole wall-clock seconds on the question that was on screen.
 * `deltaSec` is a real delta measured between two flushes (never a
 * hardcoded `1`), so clicking through questions cannot inflate `timeSpent`,
 * and the same seconds are filed into their 30-minute window so the
 * per-question total and its buckets can never drift apart.
 */
export function flushActiveQuestion(
  session: TestSession,
  questionId: string | undefined,
  deltaSec: number,
  elapsedSec: number,
): TestSession {
  if (!questionId) return session;
  if (!Number.isFinite(deltaSec)) return session;
  // A question the attempt never touched is not the active one: nothing to
  // book (the runner always passes the question it is showing).
  if (!isKnownQuestion(session, questionId)) return session;

  const seconds = Math.floor(deltaSec);
  if (seconds <= 0) return session;

  const bucket = intervalBucket(elapsedSec);
  const timeSpent = {
    ...session.timeSpent,
    [questionId]: (session.timeSpent[questionId] ?? 0) + seconds,
  };
  const slots = [...(session.intervalStats[questionId] ?? emptyIntervals())];
  slots[bucket] = (slots[bucket] ?? 0) + seconds;

  return {
    ...session,
    timeSpent,
    intervalStats: { ...session.intervalStats, [questionId]: slots },
  };
}

/**
 * Throttled persistence gate (A5): a periodic save is allowed at most once
 * every `minIntervalMs` (5 s) while the run is live, and immediately when
 * `force` is set (answer change, navigation, mark toggle, Clear Response,
 * `pagehide`, submit). REQ-2.1 is unchanged: never save unless running
 * with time left.
 */
export function shouldPersistSession(input: {
  phase: ExamPhase;
  timeLeft: number | null;
  lastPersistedAt: number;
  now: number;
  minIntervalMs?: number;
  force?: boolean;
}): boolean {
  if (input.phase !== "running") return false;
  if (input.timeLeft === null || input.timeLeft <= 0) return false;
  if (input.force) return true;
  const interval = input.minIntervalMs ?? SESSION_PERSIST_INTERVAL_MS;
  return input.now - input.lastPersistedAt >= interval;
}

/**
 * Freezes the attempt into its submitted snapshot (REQ-2.1, REQ-2.4, REQ-7.1):
 * `status`, `submittedAt`, the remaining seconds clamped from the real
 * deadline, and the tail second the throttled 1 s tick had not booked yet,
 * filed on the question that was on screen. Idempotent: finalising a
 * submitted session keeps the original snapshot instead of re-stamping it.
 */
export function finalizeSession(
  session: TestSession,
  now: number,
  elapsedSec: number,
  questionId?: string,
): TestSession {
  if (session.status === "submitted") return session;

  const totalSeconds = Math.max(
    0,
    Math.round((session.endsAt - session.startedAt) / 1000),
  );
  const remaining = Math.max(0, Math.round((session.endsAt - now) / 1000));

  const elapsed = Number.isFinite(elapsedSec)
    ? Math.max(0, Math.round(elapsedSec))
    : 0;
  const tailSec = questionId ? elapsed - totalTimeSpent(session) : 0;
  const tail =
    questionId && tailSec > 0
      ? flushActiveQuestion(session, questionId, tailSec, elapsed)
      : session;

  return {
    ...tail,
    status: "submitted",
    submittedAt: now,
    remainingSeconds:
      totalSeconds > 0 ? Math.min(remaining, totalSeconds) : remaining,
  };
}

/** True when the attempt ever touched this question id. */
function isKnownQuestion(session: TestSession, questionId: string): boolean {
  return (
    Boolean(session.visited[questionId]) ||
    Boolean(session.marked[questionId]) ||
    questionId in session.answers ||
    questionId in session.timeSpent ||
    questionId in session.intervalStats ||
    questionId in session.visitCount ||
    questionId in session.answeredAtElapsedSec
  );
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
