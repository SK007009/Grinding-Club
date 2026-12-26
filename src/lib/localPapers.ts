import type { Paper } from "../types";
import { accountStorageKey } from "./accountScope";
import { serializeLocalPointer } from "./pdfExtraction";

/**
 * Imported PDF papers live in IndexedDB; this tiny localStorage pointer keeps
 * the synchronous registry cheap and, crucially, never copies question text or
 * base64 diagrams into the 5 MB quota.
 */
const KEY_PREFIX = "jee-cbt:local-paper:";

/** Returns false when storage is unavailable or the quota rejects the write. */
export function registerLocalPaper(paper: Paper): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    localStorage.setItem(
      accountStorageKey(`${KEY_PREFIX}${paper.paperId}`),
      serializeLocalPointer(paper),
    );
    return true;
  } catch {
    // Quota exceeded: the full paper is still in IndexedDB.
    return false;
  }
}

export function isLocalPaperPointer(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as {
      paperId?: unknown;
      title?: unknown;
      questionCount?: unknown;
      questions?: unknown;
    };
    return Boolean(
      parsed &&
        typeof parsed.paperId === "string" &&
        typeof parsed.title === "string" &&
        typeof parsed.questionCount === "number" &&
        !Array.isArray(parsed.questions),
    );
  } catch {
    return false;
  }
}

/**
 * Synchronous read. Pointer records return null — the async registry must
 * resolve them from IndexedDB. Older full-paper JSON still loads.
 */
export function getLocalPaper(paperId: string): Paper | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(accountStorageKey(`${KEY_PREFIX}${paperId}`));
    if (!raw) return null;
    if (isLocalPaperPointer(raw)) return null;

    const parsed = JSON.parse(raw) as Paper;
    if (parsed?.paperId !== paperId || !Array.isArray(parsed.questions)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
