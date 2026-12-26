import type { Paper, Question } from "../types";
import { accountStorageKey } from "./accountScope";

/**
 * Authored papers don't always carry a difficulty tag. When a student tags a
 * question from the analysis dashboard the choice is remembered per paper on
 * this device (and re-read by Clean Re-Attempt Mode), without mutating the
 * immutable hosted PYQ JSON.
 */
export type Difficulty = "Easy" | "Medium" | "Hard";
export const DIFFICULTIES: Difficulty[] = ["Easy", "Medium", "Hard"];

const STORAGE_KEY = "cbt_difficulty_overrides";

type Overrides = Record<string, Record<string, Difficulty>>;

function readAll(): Overrides {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(accountStorageKey(STORAGE_KEY));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? (parsed as Overrides) : {};
  } catch {
    return {};
  }
}

export function getDifficultyOverrides(testId: string): Record<string, Difficulty> {
  return readAll()[testId] ?? {};
}

export function setDifficultyOverride(
  testId: string,
  questionId: string,
  difficulty: Difficulty,
): void {
  if (typeof localStorage === "undefined") return;
  const all = readAll();
  const paper = { ...(all[testId] ?? {}) };
  if (paper[questionId] === difficulty) delete paper[questionId];
  else paper[questionId] = difficulty;
  all[testId] = paper;
  try {
    localStorage.setItem(accountStorageKey(STORAGE_KEY), JSON.stringify(all));
  } catch {
    // Private mode: the tag lasts for this session only.
  }
}

/** The stored paper is untagged when no question carries an authored tag. */
export function isDifficultyTagged(paper: Paper): boolean {
  return paper.questions.every((question) => question.difficultyTagged !== false);
}

export function resolveDifficulty(
  question: Question,
  overrides: Record<string, Difficulty>,
): Difficulty {
  return overrides[question.id] ?? question.difficulty;
}

/* ---------------------- One-time PYQ difficulty audit ---------------------- */

/**
 * An audit locks tags permanently, so it must never be produced from prompt
 * text alone: at least 80% of the paper needs a worked solution.
 */
export const MIN_AUDIT_SOLUTION_COVERAGE = 0.8;

export interface SolutionCoverage {
  ready: boolean;
  coveredCount: number;
  totalCount: number;
  ratio: number;
}

/**
 * Counts questions with a non-empty trimmed solution, preferring the external
 * solutions sidecar (by id, then by authored question number) over inline text.
 */
export function checkAuditSolutionCoverage(
  questions: readonly Pick<Question, "id" | "questionNumber" | "solution">[],
  solutionsMap?: Record<string, { solution?: string }> | null,
  minCoverage = MIN_AUDIT_SOLUTION_COVERAGE,
): SolutionCoverage {
  const totalCount = questions.length;
  if (totalCount === 0) {
    return { ready: false, coveredCount: 0, totalCount: 0, ratio: 0 };
  }

  let coveredCount = 0;
  for (const question of questions) {
    const external =
      solutionsMap?.[question.id]?.solution ??
      solutionsMap?.[String(question.questionNumber)]?.solution;
    const resolved = external ?? question.solution;
    if (typeof resolved === "string" && resolved.trim().length > 0) {
      coveredCount += 1;
    }
  }

  const ratio = coveredCount / totalCount;
  return { ready: ratio >= minCoverage, coveredCount, totalCount, ratio };
}

/**
 * A frozen, server-side difficulty audit for one official PYQ paper. Once
 * `locked` is true the paper is never audited again. `tags` are keyed by
 * `question.id`.
 */
export interface PyqDifficultyAudit {
  paperId: string;
  locked: boolean;
  tags: Record<string, Difficulty>;
  auditedAt?: string;
}

const AUDIT_CACHE_KEY = "pyq_difficulty_audits_v1";

/** Official/hosted PYQ papers use `jee-main-…` ids; uploaded PDFs use `pdf-…`. */
export function isOfficialPyqPaper(
  paper: Pick<Paper, "paperId" | "title"> & { source?: string | null },
): boolean {
  if (!paper) return false;
  if (paper.source === "custom_pdf") return false;
  if (paper.source === "pyq") return true;

  const paperId = typeof paper.paperId === "string" ? paper.paperId : "";
  if (!paperId || /^(?:pdf|custom)[-_]/i.test(paperId)) return false;
  return /^jee-main/i.test(paperId);
}

function isDifficulty(value: unknown): value is Difficulty {
  return value === "Easy" || value === "Medium" || value === "Hard";
}

/**
 * Strictly validates an AI tag map. When `validQuestionIds` is supplied every
 * question must be present, so a partial batch can never lock the UI.
 */
export function normalizeAuditTags(
  raw: unknown,
  validQuestionIds?: readonly string[],
): Record<string, Difficulty> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return null;

  const tags: Record<string, Difficulty> = {};
  for (const [id, value] of entries) {
    if (!id || !isDifficulty(value)) return null;
    if (validQuestionIds && !validQuestionIds.includes(id)) continue;
    tags[id] = value;
  }

  if (validQuestionIds) {
    for (const id of validQuestionIds) {
      if (!tags[id]) return null;
    }
  }

  return Object.keys(tags).length > 0 ? tags : null;
}

/** User overrides win; the frozen AI audit fills every other question. */
export function mergeDifficultyMaps(
  aiAuditTags: Record<string, Difficulty> | null | undefined,
  userOverrides: Record<string, Difficulty> | null | undefined,
): Record<string, Difficulty> {
  return { ...(aiAuditTags ?? {}), ...(userOverrides ?? {}) };
}

type AuditCache = Record<
  string,
  { tags: Record<string, Difficulty>; auditedAt?: string }
>;

function readAuditCache(): AuditCache {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(AUDIT_CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as AuditCache)
      : {};
  } catch {
    return {};
  }
}

function readCachedAudit(paperId: string): PyqDifficultyAudit | null {
  const entry = readAuditCache()[paperId];
  if (!entry) return null;

  const tags = normalizeAuditTags(entry.tags);
  if (!tags) return null;

  const audit: PyqDifficultyAudit = { paperId, locked: true, tags };
  if (typeof entry.auditedAt === "string") audit.auditedAt = entry.auditedAt;
  return audit;
}

function writeCachedAudit(audit: PyqDifficultyAudit): void {
  if (typeof localStorage === "undefined") return;
  try {
    const all = readAuditCache();
    all[audit.paperId] = { tags: audit.tags, auditedAt: audit.auditedAt };
    localStorage.setItem(AUDIT_CACHE_KEY, JSON.stringify(all));
  } catch {
    // Private mode: the audit still holds for this session.
  }
}

/**
 * Reads the frozen audit for a paper. A locally cached lock is served without
 * a request so repeat visits never flicker; failures resolve to `null` and the
 * dashboard simply stays on the authored difficulty tags.
 */
export async function fetchPyqDifficultyAudit(
  paperId: string,
): Promise<PyqDifficultyAudit | null> {
  if (!paperId) return null;

  const cached = readCachedAudit(paperId);
  if (cached) return cached;

  try {
    const response = await fetch(
      `/api/audit-difficulty?paperId=${encodeURIComponent(paperId)}`,
      { headers: { Accept: "application/json" } },
    );
    if (!response.ok) return null;

    const payload = (await response.json()) as Record<string, unknown> | null;
    if (!payload || typeof payload !== "object") return null;

    if (payload.locked === false) {
      return { paperId, locked: false, tags: {} };
    }
    if (payload.locked !== true) return null;

    const tags = normalizeAuditTags(payload.tags);
    if (!tags) return null;

    const audit: PyqDifficultyAudit = { paperId, locked: true, tags };
    if (typeof payload.auditedAt === "string") audit.auditedAt = payload.auditedAt;
    writeCachedAudit(audit);
    return audit;
  } catch {
    return null;
  }
}

/**
 * Runs the one-time server audit. The external solutions sidecar is folded in
 * so Gemini scores the 4-factor rubric from the real worked solution.
 */
export async function runPyqDifficultyAudit(
  paper: Paper,
  solutionsMap?: Record<string, { solution?: string }> | null,
): Promise<PyqDifficultyAudit> {
  if (!paper?.paperId) {
    throw new Error("A paper id is required to audit difficulty.");
  }

  const questions = paper.questions.map((question) => ({
    id: question.id,
    questionNumber: question.questionNumber,
    subject: question.subject,
    type: question.type,
    prompt: question.question,
    solution: solutionsMap?.[question.id]?.solution ?? question.solution ?? "",
  }));

  const response = await fetch("/api/audit-difficulty", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      paperId: paper.paperId,
      isPyq: isOfficialPyqPaper(paper),
      questions,
    }),
  });

  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message =
      payload && typeof payload.error === "string"
        ? payload.error
        : `Difficulty audit failed (HTTP ${response.status}).`;
    throw new Error(message);
  }

  if (!payload || payload.locked !== true) {
    throw new Error("The difficulty audit did not return locked tags.");
  }

  const tags = normalizeAuditTags(
    payload.tags,
    paper.questions.map((question) => question.id),
  );
  if (!tags) {
    throw new Error("The difficulty audit returned incomplete tags.");
  }

  const audit: PyqDifficultyAudit = { paperId: paper.paperId, locked: true, tags };
  if (typeof payload.auditedAt === "string") audit.auditedAt = payload.auditedAt;
  writeCachedAudit(audit);
  return audit;
}
