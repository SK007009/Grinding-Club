import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Paper, QuestionOption, Subject } from "../types";
import type { AttemptRecord, QuestionMetric } from "./attempts";
import { isSupabaseConfigured, supabase, type Profile } from "./supabase";

/**
 * Mistakes Hub store. Every submitted paper feeds it automatically, and entries
 * always work offline: Free users are stored in IndexedDB only, Pro users get the
 * same record mirrored into Supabase `mistake_entries`.
 */
export type MistakeErrorTag =
  | "Conceptual Gap"
  | "Formula Forgotten"
  | "Silly Mistake"
  | "Time Pressure"
  | "Misread Question";

export type MistakeMastery = "active" | "reattempted" | "mastered";

export type MistakeStatus = "correct" | "incorrect" | "unattempted";

/** Enough of the question to review it offline, long after the paper vanished. */
export interface MistakeSnapshot {
  statement: string;
  options: QuestionOption[];
  correctAnswer: string;
  diagramRef: string | null;
}

export interface MistakeEntry {
  id: string;
  questionId: string;
  testId: string;
  testTitle: string;
  subject: Subject;
  chapter: string;
  difficulty: string;
  questionSnapshot: MistakeSnapshot;
  wrongCount: number;
  lastStatus: MistakeStatus;
  errorTag: MistakeErrorTag | null;
  masteryStatus: MistakeMastery;
  notebookIds: string[];
  personalNote: string;
  updatedAt: number;
}

/** Seconds after which an unattempted question counts as time pressure. */
export const SLOW_UNATTEMPTED_SECONDS = 120;

interface MistakesDb extends DBSchema {
  mistakes: {
    key: string;
    value: MistakeEntry;
    indexes: { "by-updatedAt": number };
  };
}

const DB_NAME = "jee-cbt-mistakes";
const DB_VERSION = 1;
const TABLE = "mistake_entries";

let dbPromise: Promise<IDBPDatabase<MistakesDb>> | null = null;

function getDb(): Promise<IDBPDatabase<MistakesDb>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(
      new Error("IndexedDB is not available in this browser."),
    );
  }

  dbPromise ??= openDB<MistakesDb>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      const store = db.createObjectStore("mistakes", { keyPath: "id" });
      store.createIndex("by-updatedAt", "updatedAt");
    },
  });

  return dbPromise;
}

/** One entry per paper + question, so re-taking a paper accumulates misses. */
export function mistakeId(testId: string, questionId: string): string {
  return `${testId}::${questionId}`;
}

/**
 * Wrong answers always count. Skips only do when the question was easy or the
 * student burned more than two minutes on it; bookmarks are always captured.
 */
export function tracksMistake(metric: QuestionMetric): boolean {
  if (metric.status === "incorrect") return true;
  if (metric.bookmarked) return true;
  if (metric.status !== "unattempted") return false;

  const easy = metric.difficulty.trim().toLowerCase() === "easy";
  return easy || metric.timeSec > SLOW_UNATTEMPTED_SECONDS;
}

export async function listMistakes(): Promise<MistakeEntry[]> {
  const db = await getDb();
  const entries = await db.getAllFromIndex("mistakes", "by-updatedAt");
  return entries.reverse();
}

export async function getMistake(
  id: string,
): Promise<MistakeEntry | undefined> {
  const db = await getDb();
  return db.get("mistakes", id);
}

/** Insert or merge, keeping the student's own tagging and notes intact. */
export async function upsertMistakes(
  entries: MistakeEntry[],
): Promise<MistakeEntry[]> {
  if (entries.length === 0) return [];

  const db = await getDb();
  const tx = db.transaction("mistakes", "readwrite");
  const store = tx.objectStore("mistakes");
  const saved: MistakeEntry[] = [];

  for (const entry of entries) {
    const existing = await store.get(entry.id);
    const merged: MistakeEntry = existing
      ? {
          ...existing,
          // A fresh snapshot replaces a stale one (diagram URLs can change).
          questionSnapshot: entry.questionSnapshot,
          chapter: entry.chapter || existing.chapter,
          difficulty: entry.difficulty || existing.difficulty,
          lastStatus: entry.lastStatus,
          wrongCount: existing.wrongCount + 1,
          masteryStatus:
            existing.masteryStatus === "mastered"
              ? "reattempted"
              : existing.masteryStatus,
          updatedAt: entry.updatedAt,
        }
      : entry;

    await store.put(merged);
    saved.push(merged);
  }

  await tx.done;
  return saved;
}

/**
 * Clean Re-Attempt outcome: a clean solve masters the mistake, a miss marks
 * it as re-attempted. Missing entries (e.g. a bookmarked question that was
 * answered correctly) are left untouched.
 */
export async function recordReattemptOutcome(
  id: string,
  correct: boolean,
  errorTag: MistakeErrorTag | null = null,
): Promise<MistakeEntry | null> {
  const patch: Parameters<typeof updateMistake>[1] = {
    masteryStatus: correct ? "mastered" : "reattempted",
  };
  if (errorTag) patch.errorTag = errorTag;
  return updateMistake(id, patch);
}

/** "+ Add to Revision Notebook": tags the entry for the default notebook. */
export const DEFAULT_REVISION_NOTEBOOK = "revision";

/**
 * Enough question context to create a notebook entry for a question that was
 * never captured by `saveMistakesFromAttempt` (e.g. a correctly answered one).
 */
export interface RevisionNotebookSeed {
  questionId: string;
  testId: string;
  testTitle: string;
  subject: Subject;
  chapter: string;
  difficulty: string;
  questionSnapshot: MistakeSnapshot;
}

/**
 * Adds `DEFAULT_REVISION_NOTEBOOK` to an entry, creating it first when the
 * question is not in the Mistakes Hub yet. Before Task 2.19 a missing record
 * made this return `null`, so the button looked dead on every correct answer.
 */
export async function addToRevisionNotebook(
  id: string,
  seed?: RevisionNotebookSeed,
): Promise<MistakeEntry | null> {
  const existing = await getMistake(id);
  if (existing) {
    if (existing.notebookIds.includes(DEFAULT_REVISION_NOTEBOOK)) {
      return existing;
    }
    return updateMistake(id, {
      notebookIds: [...existing.notebookIds, DEFAULT_REVISION_NOTEBOOK],
    });
  }

  if (!seed) return null;

  const created: MistakeEntry = {
    id,
    questionId: seed.questionId,
    testId: seed.testId,
    testTitle: seed.testTitle,
    subject: seed.subject,
    chapter: seed.chapter || "Uncategorized",
    difficulty: seed.difficulty || "untagged",
    questionSnapshot: seed.questionSnapshot,
    wrongCount: 0,
    lastStatus: "unattempted",
    errorTag: null,
    masteryStatus: "active",
    notebookIds: [DEFAULT_REVISION_NOTEBOOK],
    personalNote: "",
    updatedAt: Date.now(),
  };

  const db = await getDb();
  await db.put("mistakes", created);
  return created;
}

/** Edit a mistake from the hub; synced for Pro users on the next submit. */
export async function updateMistake(
  id: string,
  patch: Partial<
    Pick<
      MistakeEntry,
      "errorTag" | "masteryStatus" | "notebookIds" | "personalNote"
    >
  >,
): Promise<MistakeEntry | null> {
  const db = await getDb();
  const existing = await db.get("mistakes", id);
  if (!existing) return null;

  const updated: MistakeEntry = {
    ...existing,
    ...patch,
    updatedAt: Date.now(),
  };
  await db.put("mistakes", updated);
  return updated;
}

/** Pro-only cloud mirror; Free users keep every entry on this device. */
export async function syncMistakeEntries(
  entries: MistakeEntry[],
  profile: Profile | null,
): Promise<void> {
  if (
    !isSupabaseConfigured ||
    !profile ||
    profile.plan_tier !== "pro" ||
    entries.length === 0
  ) {
    return;
  }

  const rows = entries.map((entry) => ({
    id: entry.id,
    user_id: profile.id,
    question_id: entry.questionId,
    test_id: entry.testId,
    test_title: entry.testTitle,
    subject: entry.subject,
    chapter: entry.chapter,
    difficulty: entry.difficulty,
    question_snapshot: entry.questionSnapshot,
    wrong_count: entry.wrongCount,
    last_status: entry.lastStatus,
    error_tag: entry.errorTag,
    mastery_status: entry.masteryStatus,
    notebook_ids: entry.notebookIds,
    personal_note: entry.personalNote,
    updated_at: new Date(entry.updatedAt).toISOString(),
  }));

  const { error } = await supabase
    .from(TABLE)
    .upsert(rows, { onConflict: "user_id,id" });
  if (error) throw error;
}

/**
 * Called from the runner's submit path, after the attempt record is persisted.
 * Local write first (guests/offline), cloud mirror only as a best effort.
 */
export async function saveMistakesFromAttempt(
  paper: Paper,
  attempt: AttemptRecord,
  profile: Profile | null,
): Promise<MistakeEntry[]> {
  const entries = collectMistakeEntries(paper, attempt);
  if (entries.length === 0) return [];

  const saved = await upsertMistakes(entries);
  if (profile?.plan_tier === "pro") {
    void syncMistakeEntries(saved, profile).catch(() => {});
  }
  return saved;
}

export function collectMistakeEntries(
  paper: Paper,
  attempt: AttemptRecord,
): MistakeEntry[] {
  const questions = new Map(
    paper.questions.map((question) => [question.id, question]),
  );
  const now = Date.now();
  const entries: MistakeEntry[] = [];

  for (const metric of attempt.questionMetrics) {
    if (!tracksMistake(metric)) continue;
    const question = questions.get(metric.qId);
    const options = question?.options ?? [];

    entries.push({
      id: mistakeId(attempt.testId, metric.qId),
      questionId: metric.qId,
      testId: attempt.testId,
      testTitle: attempt.testTitle,
      subject: metric.subject,
      chapter: metric.chapter || question?.chapter || "Uncategorized",
      difficulty: metric.difficulty || "untagged",
      questionSnapshot: {
        statement: question?.question ?? "",
        options: Array.isArray(options) ? options : [],
        correctAnswer: metric.correctAnswer || question?.correctAnswer || "",
        diagramRef: question?.diagram?.src ?? null,
      },
      wrongCount: 1,
      lastStatus: metric.status,
      errorTag: null,
      masteryStatus: "active",
      notebookIds: [],
      personalNote: "",
      updatedAt: now,
    });
  }

  return entries;
}
