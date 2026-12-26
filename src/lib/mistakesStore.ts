import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Paper, QuestionOption, Subject } from "../types";
import type { AttemptRecord, QuestionMetric } from "./attempts";
import { SUBJECT_SECTION_ORDER } from "./sections";
import { accountDbName, accountStorageKey } from "./accountScope";
import {
  canUseCloudSync,
  deleteRevisionNotebookFromCloud,
  isSupabaseConfigured,
  supabase,
  syncRevisionNotebooks,
  type Profile,
} from "./supabase";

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
  imageStatementOnly?: boolean;
  /** Printed/global number used for the `Q{n}` label. */
  questionNumber?: number;
  /** Inline worked solution, so custom-PDF mistakes render without a sidecar. */
  solution?: string;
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
  /**
   * Optional on the interface so locked Slice 1–3 test mocks keep compiling;
   * every writer/normaliser populates a positive integer (legacy rows → 1).
   */
  questionNumber?: number;
  /** Blind-drill counters maintained by `recordReattemptOutcome`. */
  reattemptCount?: number;
  correctStreak?: number;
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
let dbName: string | null = null;

function getDb(): Promise<IDBPDatabase<MistakesDb>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(
      new Error("IndexedDB is not available in this browser."),
    );
  }

  // One database per account: switching accounts switches the store.
  const name = accountDbName(DB_NAME);
  if (!dbPromise || dbName !== name) {
    dbName = name;
    const opening = openDB<MistakesDb>(name, DB_VERSION, {
      upgrade(db) {
        const store = db.createObjectStore("mistakes", { keyPath: "id" });
        store.createIndex("by-updatedAt", "updatedAt");
      },
    }).catch((error) => {
      // A failed open must not poison every later call.
      if (dbPromise === opening) {
        dbPromise = null;
        dbName = null;
      }
      throw error;
    });
    dbPromise = opening;
  }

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

export async function listMistakes(options?: { throwOnError?: boolean }): Promise<MistakeEntry[]> {
  try {
    const db = await getDb();
    const entries = await db.getAllFromIndex("mistakes", "by-updatedAt");
    return normalizeMistakeEntries(entries).reverse();
  } catch (error) {
    if (options?.throwOnError) throw error;
    return [];
  }
}

export async function getMistake(
  id: string,
): Promise<MistakeEntry | undefined> {
  try {
    const db = await getDb();
    return normalizeMistakeEntry(await db.get("mistakes", id)) ?? undefined;
  } catch {
    return undefined;
  }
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
    const merged = mergeMistakeEntry(existing, entry);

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
  try {
    const existing = await getMistake(id);
    if (!existing) return null;

    const patch: Parameters<typeof updateMistake>[1] = {
      masteryStatus: correct ? "mastered" : "reattempted",
      reattemptCount: (existing.reattemptCount ?? 0) + 1,
      correctStreak: correct ? (existing.correctStreak ?? 0) + 1 : 0,
    };
    if (errorTag) patch.errorTag = errorTag;
    return await updateMistake(id, patch);
  } catch {
    return null;
  }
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

  const questionNumber = toPositiveInteger(
    seed.questionSnapshot.questionNumber,
    1,
  );
  const created: MistakeEntry = {
    id,
    questionId: seed.questionId,
    testId: seed.testId,
    testTitle: seed.testTitle,
    subject: seed.subject,
    chapter: seed.chapter || "Uncategorized",
    difficulty: seed.difficulty || "untagged",
    questionNumber,
    questionSnapshot: {
      ...seed.questionSnapshot,
      questionNumber,
      solution: asTrimmedString(seed.questionSnapshot.solution),
    },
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
      | "errorTag"
      | "masteryStatus"
      | "notebookIds"
      | "personalNote"
      | "reattemptCount"
      | "correctStreak"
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
    !canUseCloudSync(profile) ||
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
  if (canUseCloudSync(profile)) {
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
    const paperIndex = paper.questions.findIndex(
      (paperQuestion) => paperQuestion.id === metric.qId,
    );
    const questionNumber = toPositiveInteger(
      metric.questionNumber,
      paperIndex >= 0 ? paperIndex + 1 : entries.length + 1,
    );

    entries.push({
      id: mistakeId(attempt.testId, metric.qId),
      questionId: metric.qId,
      testId: attempt.testId,
      testTitle: attempt.testTitle,
      subject: metric.subject,
      chapter: metric.chapter || question?.chapter || "Uncategorized",
      difficulty: metric.difficulty || "untagged",
      questionNumber,
      questionSnapshot: {
        statement: question?.question ?? "",
        options: Array.isArray(options) ? options : [],
        correctAnswer: metric.correctAnswer || question?.correctAnswer || "",
        diagramRef: question?.diagram?.src ?? null,
        ...(question?.imageStatementOnly ? { imageStatementOnly: true } : {}),
        questionNumber,
        solution: (question?.solution ?? "").trim(),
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

// ---------------------------------------------------------------------------
// Pure normalisation, filtering, summary, notebooks and pagination
// ---------------------------------------------------------------------------

/** Canonical tags, shared by the hub and the analysis/re-attempt selectors. */
export const ERROR_TAGS: MistakeErrorTag[] = [
  "Conceptual Gap",
  "Formula Forgotten",
  "Silly Mistake",
  "Time Pressure",
  "Misread Question",
];

/** Canonical Mathematics → Physics → Chemistry order for filter controls. */
export const MISTAKE_SUBJECTS: Subject[] = [...SUBJECT_SECTION_ORDER];

function toPositiveInteger(value: unknown, fallback = 1): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0
    ? Math.round(number)
    : fallback;
}

function asTrimmedString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function normalizeSnapshot(
  raw: unknown,
  fallbackNumber: number,
): MistakeSnapshot {
  const item =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const rawOptions = Array.isArray(item.options) ? item.options : [];
  const options: QuestionOption[] = [];
  for (const option of rawOptions) {
    if (!option || typeof option !== "object" || Array.isArray(option)) continue;
    const row = option as Record<string, unknown>;
    if (row.id !== "A" && row.id !== "B" && row.id !== "C" && row.id !== "D") {
      continue;
    }
    options.push({
      id: row.id, text: asTrimmedString(row.text),
      ...(typeof row.diagramRef === "string" && row.diagramRef.trim()
        ? { diagramRef: row.diagramRef.trim() } : {}),
      ...(row.imageOnly === true ? { imageOnly: true } : {}),
    });
  }

  return {
    statement: asTrimmedString(item.statement),
    options,
    correctAnswer: asTrimmedString(item.correctAnswer),
    diagramRef:
      typeof item.diagramRef === "string" && item.diagramRef.trim()
        ? item.diagramRef.trim()
        : null,
    ...(item.imageStatementOnly === true ? { imageStatementOnly: true } : {}),
    questionNumber: toPositiveInteger(item.questionNumber, fallbackNumber),
    solution: asTrimmedString(item.solution),
  };
}

/** Corrupt/legacy rows → canonical entry (or `null`); never throws. */
export function normalizeMistakeEntry(raw: unknown): MistakeEntry | null {
  try {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    const id = asTrimmedString(item.id);
    if (!id) return null;

    const snapshot = normalizeSnapshot(item.questionSnapshot, 1);
    const questionNumber = toPositiveInteger(
      item.questionNumber,
      snapshot.questionNumber ?? 1,
    );
    snapshot.questionNumber = questionNumber;

    const masteryStatus: MistakeMastery =
      item.masteryStatus === "reattempted" || item.masteryStatus === "mastered"
        ? item.masteryStatus
        : "active";
    const lastStatus: MistakeStatus =
      item.lastStatus === "correct" || item.lastStatus === "incorrect"
        ? item.lastStatus
        : "unattempted";
    const subject: Subject =
      item.subject === "Mathematics" || item.subject === "Chemistry"
        ? item.subject
        : "Physics";
    const errorTag = ERROR_TAGS.includes(item.errorTag as MistakeErrorTag)
      ? (item.errorTag as MistakeErrorTag)
      : null;
    const notebookIds = Array.isArray(item.notebookIds)
      ? [
          ...new Set(
            item.notebookIds
              .filter(
                (value): value is string =>
                  typeof value === "string" && value.trim() !== "",
              )
              .map((value) => value.trim()),
          ),
        ]
      : [];

    const wrongCount = Number(item.wrongCount);
    const updatedAt = Number(item.updatedAt);
    const reattemptCount = Number(item.reattemptCount);
    const correctStreak = Number(item.correctStreak);

    return {
      id,
      questionId: asTrimmedString(item.questionId),
      testId: asTrimmedString(item.testId),
      testTitle: asTrimmedString(item.testTitle),
      subject,
      chapter: asTrimmedString(item.chapter) || "Uncategorized",
      difficulty: asTrimmedString(item.difficulty) || "untagged",
      questionNumber,
      questionSnapshot: snapshot,
      wrongCount:
        Number.isFinite(wrongCount) && wrongCount >= 0
          ? Math.round(wrongCount)
          : 0,
      lastStatus,
      errorTag,
      masteryStatus,
      notebookIds,
      personalNote: asTrimmedString(item.personalNote),
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
      ...(Number.isFinite(reattemptCount) && reattemptCount > 0
        ? { reattemptCount: Math.round(reattemptCount) }
        : {}),
      ...(Number.isFinite(correctStreak) && correctStreak > 0
        ? { correctStreak: Math.round(correctStreak) }
        : {}),
    };
  } catch {
    return null;
  }
}

export function normalizeMistakeEntries(raw: unknown): MistakeEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: MistakeEntry[] = [];
  for (const item of raw) {
    const entry = normalizeMistakeEntry(item);
    if (entry) entries.push(entry);
  }
  return entries;
}

/** Canonical dedupe merge: keeps the student's tagging, notes and history. */
export function mergeMistakeEntry(
  existing: MistakeEntry | undefined,
  incoming: MistakeEntry,
): MistakeEntry {
  if (!existing) return incoming;

  return {
    ...existing,
    // A fresh snapshot replaces a stale one (diagram URLs can change).
    questionSnapshot: incoming.questionSnapshot,
    chapter: incoming.chapter || existing.chapter,
    difficulty: incoming.difficulty || existing.difficulty,
    questionNumber:
      existing.questionNumber ??
      incoming.questionNumber ??
      incoming.questionSnapshot.questionNumber ??
      1,
    lastStatus: incoming.lastStatus,
    wrongCount: existing.wrongCount + 1,
    masteryStatus:
      existing.masteryStatus === "mastered"
        ? "reattempted"
        : existing.masteryStatus,
    updatedAt: incoming.updatedAt,
  };
}

export interface MistakeFilters {
  subject: "all" | Subject;
  errorTag: "all" | "untagged" | MistakeErrorTag;
  mastery: "all" | "pending" | "mastered";
  notebook: "all" | "untagged" | string;
  search: string;
}

export const EMPTY_MISTAKE_FILTERS: MistakeFilters = {
  subject: "all",
  errorTag: "all",
  mastery: "all",
  notebook: "all",
  search: "",
};

export function hasActiveMistakeFilters(filters: MistakeFilters): boolean {
  return (
    filters.subject !== "all" ||
    filters.errorTag !== "all" ||
    filters.mastery !== "all" ||
    filters.notebook !== "all" ||
    filters.search.trim() !== ""
  );
}

/** Union of prompt, chapter, paper title and note, lower-cased. */
export function mistakeSearchText(entry: MistakeEntry): string {
  return [
    entry.questionSnapshot.statement,
    entry.chapter,
    entry.testTitle,
    entry.personalNote,
  ]
    .join(" ")
    .toLowerCase();
}

export function filterMistakes(
  entries: readonly MistakeEntry[],
  filters: MistakeFilters,
): MistakeEntry[] {
  const query = filters.search.trim().toLowerCase();

  return entries.filter((entry) => {
    if (filters.subject !== "all" && entry.subject !== filters.subject) {
      return false;
    }
    if (filters.errorTag === "untagged") {
      if (entry.errorTag !== null) return false;
    } else if (
      filters.errorTag !== "all" &&
      entry.errorTag !== filters.errorTag
    ) {
      return false;
    }
    if (filters.mastery === "mastered" && entry.masteryStatus !== "mastered") {
      return false;
    }
    if (filters.mastery === "pending" && entry.masteryStatus === "mastered") {
      return false;
    }
    if (filters.notebook === "untagged") {
      if (entry.notebookIds.length > 0) return false;
    } else if (
      filters.notebook !== "all" &&
      !entry.notebookIds.includes(filters.notebook)
    ) {
      return false;
    }
    if (query && !mistakeSearchText(entry).includes(query)) return false;
    return true;
  });
}

export interface MistakeSummary {
  total: number;
  mastered: number;
  pending: number;
  inNotebook: number;
  byTag: Array<{ tag: MistakeErrorTag | "Untagged"; count: number }>;
  topTag: MistakeErrorTag | "Untagged" | null;
}

const TAG_ORDER: Array<MistakeErrorTag | "Untagged"> = [
  ...ERROR_TAGS,
  "Untagged",
];

export function mistakeSummary(
  entries: readonly MistakeEntry[],
): MistakeSummary {
  let mastered = 0;
  let inNotebook = 0;
  const counts = new Map<MistakeErrorTag | "Untagged", number>();

  for (const entry of entries) {
    if (entry.masteryStatus === "mastered") mastered += 1;
    if (hasNotebook(entry)) inNotebook += 1;
    const tag = entry.errorTag ?? "Untagged";
    counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }

  const byTag = [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort(
      (a, b) =>
        b.count - a.count || TAG_ORDER.indexOf(a.tag) - TAG_ORDER.indexOf(b.tag),
    );

  return {
    total: entries.length,
    mastered,
    pending: Math.max(0, entries.length - mastered),
    inNotebook,
    byTag,
    topTag: byTag[0]?.tag ?? null,
  };
}

export function hasNotebook(
  entry: MistakeEntry,
  notebookId: string = DEFAULT_REVISION_NOTEBOOK,
): boolean {
  return entry.notebookIds.includes(notebookId);
}

export function toggleNotebookMembership(
  entry: MistakeEntry,
  notebookId: string = DEFAULT_REVISION_NOTEBOOK,
  now: number = entry.updatedAt,
): MistakeEntry {
  const has = entry.notebookIds.includes(notebookId);
  return {
    ...entry,
    notebookIds: has
      ? entry.notebookIds.filter((id) => id !== notebookId)
      : [...entry.notebookIds, notebookId],
    updatedAt: now,
  };
}

export function notebookCounts(
  entries: readonly MistakeEntry[],
  notebookIds: readonly string[] = [DEFAULT_REVISION_NOTEBOOK],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const id of notebookIds) counts[id] = 0;
  counts[DEFAULT_REVISION_NOTEBOOK] ??= 0;

  for (const entry of entries) {
    for (const id of entry.notebookIds) {
      counts[id] = (counts[id] ?? 0) + 1;
    }
  }

  return counts;
}

// ---------------------------------------------------------------------------
// Lightweight custom notebooks — localStorage only, always try/catch guarded
// ---------------------------------------------------------------------------

export const CUSTOM_NOTEBOOKS_KEY = "gc_custom_notebooks_v1";

export interface CustomNotebook {
  id: string;
  name: string;
  createdAt: number;
}

function readCustomNotebooks(): CustomNotebook[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(accountStorageKey(CUSTOM_NOTEBOOKS_KEY));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const notebooks: CustomNotebook[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const row = item as Record<string, unknown>;
      const id = asTrimmedString(row.id);
      const name = asTrimmedString(row.name);
      if (!id || !name || id === DEFAULT_REVISION_NOTEBOOK) continue;
      const createdAt = Number(row.createdAt);
      notebooks.push({
        id,
        name,
        createdAt: Number.isFinite(createdAt) ? createdAt : 0,
      });
    }
    return notebooks;
  } catch {
    return [];
  }
}

function writeCustomNotebooks(notebooks: CustomNotebook[]): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(
      accountStorageKey(CUSTOM_NOTEBOOKS_KEY),
      JSON.stringify(notebooks),
    );
    return true;
  } catch {
    return false;
  }
}

export function listNotebooks(): CustomNotebook[] {
  return readCustomNotebooks();
}

export function createCustomNotebook(
  name: string,
  profile: Profile | null = null,
): CustomNotebook | null {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) return null;

  const notebooks = readCustomNotebooks();
  if (
    notebooks.some(
      (notebook) => notebook.name.toLowerCase() === trimmed.toLowerCase(),
    )
  ) {
    return null;
  }

  const created: CustomNotebook = {
    id: `notebook-${crypto.randomUUID()}`,
    name: trimmed,
    createdAt: Date.now(),
  };
  // Local write always wins; the cloud mirror stays best effort.
  if (!writeCustomNotebooks([...notebooks, created])) return null;

  if (canUseCloudSync(profile)) {
    void syncRevisionNotebooks([created], profile).catch(() => {});
  }
  return created;
}

/**
 * Removes a custom notebook and strips its id from every mistake. Mistake rows
 * are never deleted, and `DEFAULT_REVISION_NOTEBOOK` can never be removed.
 */
export async function deleteCustomNotebook(
  id: string,
  profile: Profile | null = null,
): Promise<boolean> {
  if (id === DEFAULT_REVISION_NOTEBOOK) return false;

  const notebooks = readCustomNotebooks();
  const removed = notebooks.find((notebook) => notebook.id === id);
  if (!removed) return false;
  if (!writeCustomNotebooks(notebooks.filter((notebook) => notebook.id !== id))) {
    return false;
  }

  if (canUseCloudSync(profile)) {
    void deleteRevisionNotebookFromCloud(removed.name, profile).catch(() => {});
  }

  try {
    const entries = await listMistakes();
    for (const entry of entries) {
      if (!entry.notebookIds.includes(id)) continue;
      await updateMistake(entry.id, {
        notebookIds: entry.notebookIds.filter((notebookId) => notebookId !== id),
      });
    }
  } catch {
    // The notebook is gone; record cleanup is best effort.
  }

  return true;
}

/** Deletes one mistake row; `false` when storage is unavailable. */
export async function deleteMistake(id: string): Promise<boolean> {
  try {
    const db = await getDb();
    await db.delete("mistakes", id);
    return true;
  } catch {
    return false;
  }
}

/** Restore a deleted row without overwriting a newer row created meanwhile. */
export async function restoreDeletedMistake(entry: MistakeEntry): Promise<MistakeEntry> {
  const db = await getDb();
  const tx = db.transaction("mistakes", "readwrite");
  const store = tx.objectStore("mistakes");
  const existing = normalizeMistakeEntry(await store.get(entry.id));
  if (!existing) await store.put(entry);
  await tx.done;
  return existing ?? entry;
}

export async function removeNotebookMembership(
  id: string,
  notebookId: string = DEFAULT_REVISION_NOTEBOOK,
): Promise<MistakeEntry | null> {
  try {
    const existing = await getMistake(id);
    if (!existing) return null;
    if (!existing.notebookIds.includes(notebookId)) return existing;
    return await updateMistake(id, {
      notebookIds: existing.notebookIds.filter((value) => value !== notebookId),
    });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

export const MISTAKE_PAGE_SIZE = 12;

export interface MistakePage<T> {
  items: T[];
  page: number;
  pageCount: number;
  total: number;
}

export function paginateMistakes<T>(
  items: readonly T[],
  page: number,
  pageSize: number = MISTAKE_PAGE_SIZE,
): MistakePage<T> {
  const size =
    Number.isFinite(pageSize) && pageSize > 0
      ? Math.max(1, Math.floor(pageSize))
      : MISTAKE_PAGE_SIZE;
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const requested = Number.isFinite(page) ? Math.floor(page) : 1;
  const current = Math.min(Math.max(requested, 1), pageCount);
  const start = (current - 1) * size;

  return {
    items: items.slice(start, start + size),
    page: current,
    pageCount,
    total,
  };
}
