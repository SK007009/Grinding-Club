import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Paper, PaperMarking, PaperSection, Question } from "../types";
import { accountDbName } from "./accountScope";

/**
 * Free-tier storage. Custom PDF tests are parsed in the browser and kept in
 * IndexedDB, so they never touch Supabase (no DB egress, no per-user bucket).
 * Pro users additionally sync the same records to Supabase.
 */
export interface LocalPaper {
  id: string;
  title: string;
  sourceFileName: string;
  createdAt: number;
  questionCount: number;
  questions: Question[];
  /** Additive user configuration; absent on records written before 03. */
  durationMinutes?: number;
  marking?: PaperMarking;
  sections?: PaperSection[];
  source?: "pyq" | "custom";
  /** `local` until the Pro tier syncs it; cloud records keep the same id. */
  origin: "local" | "cloud";
}

export interface LocalAttempt {
  id: string;
  paperId: string;
  paperTitle: string;
  answers: Record<string, string | null>;
  score: number;
  maxScore: number;
  submittedAt: number;
  /** True once a Pro user's attempt is confirmed in Supabase. */
  synced: boolean;
}

interface CbtDb extends DBSchema {
  papers: {
    key: string;
    value: LocalPaper;
    indexes: { "by-createdAt": number };
  };
  attempts: {
    key: string;
    value: LocalAttempt;
    indexes: { "by-submittedAt": number; "by-paperId": string };
  };
}

const DB_NAME = "jee-cbt";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<CbtDb>> | null = null;
let dbName: string | null = null;

function getDb(): Promise<IDBPDatabase<CbtDb>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available in this browser."));
  }

  // One database per account: switching accounts switches the store.
  const name = accountDbName(DB_NAME);
  if (!dbPromise || dbName !== name) {
    dbName = name;
    const opening = openDB<CbtDb>(name, DB_VERSION, {
      upgrade(db) {
        const papers = db.createObjectStore("papers", { keyPath: "id" });
        papers.createIndex("by-createdAt", "createdAt");

        const attempts = db.createObjectStore("attempts", { keyPath: "id" });
        attempts.createIndex("by-submittedAt", "submittedAt");
        attempts.createIndex("by-paperId", "paperId");
      },
    });
    dbPromise = opening;
    void opening.catch(() => {
      if (dbPromise === opening) {
        dbPromise = null;
        dbName = null;
      }
    });
  }

  return dbPromise;
}

export async function savePaper(paper: LocalPaper): Promise<void> {
  const db = await getDb();
  await db.put("papers", paper);
}

export async function savePaperFromQuestions(
  paper: Paper,
  sourceFileName: string,
): Promise<LocalPaper> {
  const record: LocalPaper = {
    id: paper.paperId,
    title: paper.title,
    sourceFileName,
    createdAt: Date.now(),
    questionCount: paper.questions.length,
    questions: paper.questions,
    durationMinutes: paper.durationMinutes,
    marking: paper.marking,
    sections: paper.sections,
    source: paper.source ?? "custom",
    origin: "local",
  };

  await savePaper(record);
  return record;
}

export async function getPaper(id: string): Promise<LocalPaper | undefined> {
  const db = await getDb();
  return db.get("papers", id);
}

export interface PaperSummary {
  id: string;
  title: string;
  questionCount: number;
  createdAt: number;
}

/** Lightweight rows for the saved-papers library (newest first). */
export async function listPaperSummaries(): Promise<PaperSummary[]> {
  const papers = await listPapers();
  return papers.map((paper) => ({
    id: paper.id,
    title: paper.title,
    questionCount: paper.questionCount,
    createdAt: paper.createdAt,
  }));
}

export async function listPapers(): Promise<LocalPaper[]> {
  const db = await getDb();
  const papers = await db.getAllFromIndex("papers", "by-createdAt");
  return papers.reverse();
}

export async function deletePaper(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("papers", id);
}

export async function saveAttempt(attempt: LocalAttempt): Promise<void> {
  const db = await getDb();
  await db.put("attempts", attempt);
}

export async function listAttempts(): Promise<LocalAttempt[]> {
  const db = await getDb();
  const attempts = await db.getAllFromIndex("attempts", "by-submittedAt");
  return attempts.reverse();
}

export async function markAttemptSynced(id: string): Promise<void> {
  const db = await getDb();
  const attempt = await db.get("attempts", id);
  if (!attempt) return;
  await db.put("attempts", { ...attempt, synced: true });
}

/** Escapes IndexedDB so "clear local data" cannot wipe cloud-synced attempts. */
export async function clearLocalData(): Promise<void> {
  const db = await getDb();
  await Promise.all([db.clear("papers"), db.clear("attempts")]);
}
