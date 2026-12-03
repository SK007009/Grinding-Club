import type { Paper, Question } from "../types";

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
    const raw = localStorage.getItem(STORAGE_KEY);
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
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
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
