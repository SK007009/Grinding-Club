import type { Paper } from "../types";

/**
 * Imported PDF papers live in IndexedDB; a small localStorage pointer keeps the
 * synchronous test-id registry (`getPaperById`) able to resolve them across
 * reloads without parsing the whole IndexedDB.
 */
const KEY_PREFIX = "jee-cbt:local-paper:";

export function registerLocalPaper(paper: Paper): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(`${KEY_PREFIX}${paper.paperId}`, JSON.stringify(paper));
  } catch {
    // Quota exceeded: the paper is still available in IndexedDB.
  }
}

export function getLocalPaper(paperId: string): Paper | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${paperId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Paper;
    return parsed?.paperId === paperId ? parsed : null;
  } catch {
    return null;
  }
}
