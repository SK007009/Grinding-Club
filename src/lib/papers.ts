import type { Paper } from "../types";
import { SAMPLE_PAPER } from "./pyq";
import { getLocalPaper } from "./localPapers";
import { getPaper } from "./indexedDb";
import { mapHostedPaper, type HostedPaperJson } from "./hostedPapers";
import { hostedBankEntry } from "./hostedBank";

/**
 * Test registry. Bundled sample papers resolve locally; imported PDF tests
 * resolve from the localStorage pointer written by `registerLocalPaper`;
 * hosted PYQ papers are fetched once from `/papers/*.json`.
 */
export const FEATURED_PAPER = {
  paperId: "jee-main-2026-04-02-shift-1",
  title: "JEE Main 2026 - 2nd April Shift 1 (Actual Paper)",
  jsonUrl: "/papers/jee_main_2026_02apr_shift1.json",
  durationMinutes: 180,
  questionCount: 75,
  maxMarks: 300,
  sections: [
    "Mathematics (Section A)",
    "Mathematics (Section B)",
    "Physics (Section A)",
    "Physics (Section B)",
    "Chemistry (Section A)",
    "Chemistry (Section B)",
  ],
} as const;

const hostedCache = new Map<string, Paper>();
const hostedInFlight = new Map<string, Promise<Paper>>();

/**
 * Route guard: a cached paper is only valid for the testId it belongs to,
 * so `/test/A` → `/test/B` can never keep rendering paper A (A1). The
 * `sample` alias is accepted because `getPaperById` maps it.
 */
export function paperMatchesTestId(
  paper: Paper | null,
  testId?: string,
): boolean {
  if (!paper || !testId) return false;
  if (paper.paperId === testId) return true;
  return testId === "sample" && paper.paperId === SAMPLE_PAPER.paperId;
}

/** Synchronous registry: bundled sample + PDF imports only. */
export function getPaperById(testId: string | undefined): Paper | null {
  if (!testId) return null;
  if (testId === SAMPLE_PAPER.paperId || testId === "sample") return SAMPLE_PAPER;
  return getLocalPaper(testId);
}

/** Reconstructs a runnable paper from an IndexedDB record. */
export interface LocalPaperRecord {
  id: string;
  title: string;
  questions: Paper["questions"];
  questionCount: number;
  durationMinutes?: number;
  marking?: Paper["marking"];
  sections?: Paper["sections"];
  source?: "pyq" | "custom";
}

export function paperFromLocalRecord(record: LocalPaperRecord): Paper {
  return {
    paperId: record.id,
    title: record.title,
    durationMinutes: record.durationMinutes ?? 180,
    marking: record.marking ?? { correct: 4, incorrect: -1, unattempted: 0 },
    sections: record.sections,
    source: record.source ?? "custom",
    questions: record.questions,
  };
}

/**
 * Resolves any test id: synchronous local papers first, then the IndexedDB
 * record behind a pointer (or after quota-rejected pointer writes), then the
 * hosted actual paper fetched from `/papers/` and mapped for the runner.
 */
export async function loadPaperById(
  testId: string | undefined,
): Promise<Paper | null> {
  if (!testId) return null;

  const local = getPaperById(testId);
  if (local) return local;

  const entry = hostedBankEntry(testId);
  if (!entry) {
    const record = await getPaper(testId).catch(() => undefined);
    return record ? paperFromLocalRecord(record) : null;
  }

  const cached = hostedCache.get(testId);
  if (cached) return cached;

  const existing = hostedInFlight.get(testId);
  if (existing) return existing;
  const request = (async () => {
    const response = await fetch(entry.questionPath, { cache: "no-cache" });
    if (!response.ok) throw new Error(`Paper failed to load: ${response.status}`);
    const raw = (await response.json()) as HostedPaperJson;
    const paper = mapHostedPaper(
      { ...raw, diagramBasePath: raw.diagramBasePath ?? entry.diagramBasePath },
      testId,
    );
    hostedCache.set(testId, paper);
    return paper;
  })();
  hostedInFlight.set(testId, request);
  try {
    return await request;
  } finally {
    if (hostedInFlight.get(testId) === request) hostedInFlight.delete(testId);
  }
}
