import type {
  OptionId,
  Paper,
  PaperMarking,
  PaperSection,
  Question,
  QuestionOption,
  QuestionType,
  Subject,
} from "../types";
import { HOSTED_BANK } from "./hostedBank";

/* ----------------------- External solutions sidecar ----------------------- */

/** Optional per-paper solutions file and the folder its screenshots live in. */
export interface HostedSolutionsEntry {
  solutionsPath: string;
  diagramBasePath?: string;
}

/**
 * Solutions are published separately from the exam paper, so the CBT runner
 * never bundles them and attempts never store them (REQ-8.3).
 */
export const HOSTED_SOLUTION_FILES: Record<string, HostedSolutionsEntry> =
  Object.fromEntries(HOSTED_BANK.filter((entry) => entry.solutionPath).map((entry) => [
    entry.paperId, {
      solutionsPath: entry.solutionPath!,
      diagramBasePath: entry.diagramBasePath,
    },
  ]));

export interface QuestionSolution {
  solution: string;
  solutionDiagrams: string[];
  keyConcept?: string;
}

/**
 * Root-relative `/diagrams/...` path for a solution screenshot: an already
 * absolute or remote path is kept, a bare filename gets `diagramBasePath`,
 * and an empty reference is rejected as `""`.
 */
export function normalizeSolutionDiagramPath(
  ref: string,
  diagramBasePath?: string,
): string {
  const value = typeof ref === "string" ? ref.trim() : "";
  if (!value) return "";
  if (/^(?:https?:|data:|blob:)/i.test(value)) return value;
  if (value.startsWith("/")) return value;

  const base = (diagramBasePath ?? "").trim().replace(/\/+$/, "");
  const path = value.replace(/^\/+/, "");
  if (!base) return `/${path}`;
  return `${base.startsWith("/") ? base : `/${base}`}/${path}`;
}

function normalizeSolutionDiagrams(
  value: unknown,
  base?: string,
): string[] {
  const list = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? [value]
      : [];
  const paths: string[] = [];

  for (const item of list) {
    if (typeof item !== "string") continue;
    const path = normalizeSolutionDiagramPath(item, base);
    if (path) paths.push(path);
  }

  return paths;
}

function normalizeSolutionEntry(
  value: unknown,
  base?: string,
): QuestionSolution | null {
  if (typeof value === "string") {
    return value.trim() ? { solution: value, solutionDiagrams: [] } : null;
  }
  if (!value || typeof value !== "object") return null;

  const row = value as Record<string, unknown>;
  const solution =
    typeof row.solution === "string"
      ? row.solution
      : typeof row.text === "string"
        ? row.text
        : "";
  const solutionDiagrams = normalizeSolutionDiagrams(
    row.solutionDiagrams ?? row.diagramRefs ?? row.diagramRef,
    base,
  );
  const keyConcept =
    typeof row.keyConcept === "string" && row.keyConcept.trim()
      ? row.keyConcept.trim()
      : undefined;

  if (!solution.trim() && solutionDiagrams.length === 0 && !keyConcept) {
    return null;
  }

  const entry: QuestionSolution = { solution, solutionDiagrams };
  if (keyConcept) entry.keyConcept = keyConcept;
  return entry;
}

/**
 * Normalizes either a keyed map (`{ solutions: { [id]: … } }`) or an array
 * (`solutions` / `questions`) into id-keyed solutions. Never throws: unknown
 * shapes are skipped so a malformed sidecar can only degrade to inline text.
 */
export function normalizePaperSolutions(
  raw: unknown,
  fallbackDiagramBase?: string,
): Record<string, QuestionSolution> {
  const result: Record<string, QuestionSolution> = {};
  if (!raw || typeof raw !== "object") return result;

  const root = raw as Record<string, unknown>;
  const base =
    typeof root.diagramBasePath === "string"
      ? root.diagramBasePath
      : fallbackDiagramBase;
  const source = Array.isArray(raw)
    ? raw
    : (root.solutions ?? root.questions);
  if (!source) return result;

  if (Array.isArray(source)) {
    source.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const entry = normalizeSolutionEntry(item, base);
      if (!entry) return;

      const row = item as Record<string, unknown>;
      const keys = new Set<string>();
      for (const candidate of [
        row.id,
        row.qId,
        row.questionId,
        row.questionNumber,
        row.question_number,
        row.number,
      ]) {
        if (typeof candidate === "string" && candidate.trim()) {
          keys.add(candidate.trim());
        } else if (
          typeof candidate === "number" &&
          Number.isFinite(candidate)
        ) {
          keys.add(String(candidate));
        }
      }
      if (keys.size === 0) keys.add(String(index + 1));

      for (const key of keys) result[key] = entry;
    });
    return result;
  }

  if (typeof source === "object") {
    for (const [key, value] of Object.entries(
      source as Record<string, unknown>,
    )) {
      const entry = normalizeSolutionEntry(value, base);
      if (entry) result[key] = entry;
    }
  }

  return result;
}

/** `question.id` first, then the stringified number, then inline text. */
export function resolveQuestionSolution(
  map: Record<string, QuestionSolution> | null | undefined,
  question: Pick<Question, "id" | "questionNumber" | "solution">,
): QuestionSolution {
  const byId = map?.[question.id];
  if (byId) return byId;

  if (typeof question.questionNumber === "number") {
    const byNumber = map?.[String(question.questionNumber)];
    if (byNumber) return byNumber;
  }

  return { solution: question.solution ?? "", solutionDiagrams: [] };
}

const solutionsCache = new Map<string, Record<string, QuestionSolution>>();
const solutionsInFlight = new Map<string, Promise<Record<string, QuestionSolution> | null>>();

/**
 * Lazy, cached sidecar load. A paper without a solutions file, a 404 or a
 * network failure all resolve to `null` so callers fall back to inline text.
 */
export async function loadPaperSolutions(
  paperId: string,
): Promise<Record<string, QuestionSolution> | null> {
  if (!paperId) return null;
  const entry = HOSTED_SOLUTION_FILES[paperId];
  if (!entry) return null;

  const cached = solutionsCache.get(paperId);
  if (cached) return cached;

  const existing = solutionsInFlight.get(paperId);
  if (existing) return existing;
  const request = (async () => {
    try {
      const response = await fetch(entry.solutionsPath, { cache: "no-cache" });
      if (!response.ok) return null;

      const normalized = normalizePaperSolutions(
        (await response.json()) as unknown,
        entry.diagramBasePath,
      );
      if (!Object.keys(normalized).length) return null;
      solutionsCache.set(paperId, normalized);
      return normalized;
    } catch {
      return null;
    }
  })();
  solutionsInFlight.set(paperId, request);
  try {
    return await request;
  } finally {
    if (solutionsInFlight.get(paperId) === request) solutionsInFlight.delete(paperId);
  }
}

/** Shape of `/papers/jee_main_2026_02apr_shift1.json` (authored data). */
export interface HostedPaperJson {
  examId?: string;
  id?: string;
  diagramBasePath?: string;
  marking?: PaperMarking;
  title: string;
  exam?: string;
  year?: number;
  sourceUrl?: string;
  sourceAttribution?: string;
  answerKeyUrl?: string;
  date?: string;
  shift?: string;
  durationMinutes: number;
  totalQuestions?: number;
  maxMarks?: number;
  markingScheme?: {
    mcq?: PaperMarking;
    numerical?: PaperMarking;
  };
  sections?: Array<{
    id: string;
    subject: string;
    section: string;
    label?: string;
    type: string;
    questionCount: number;
    attemptLimit?: number;
    marking?: PaperMarking;
  }>;
  questions: HostedQuestionJson[];
}

interface HostedQuestionJson {
  id: string;
  sectionId?: string;
  questionNumber: number;
  subject: string;
  section: string;
  type: string;
  /** Authored taxonomy when present; older papers carry only `section`. */
  chapter?: string;
  difficulty?: string;
  statement: string;
  options: Array<{ id?: string; key?: string; text: string; diagramRef?: string | null }> | null;
  correctAnswer: string;
  acceptedAnswers?: string[];
  acceptsNonNegativeInteger?: boolean;
  bonus?: boolean;
  imageStatementOnly?: boolean;
  hasDiagram: boolean;
  diagramRef: string | null;
  solution?: string | null;
}

const SUBJECTS: Record<string, Subject> = {
  physics: "Physics",
  chemistry: "Chemistry",
  mathematics: "Mathematics",
};

function normalizeSubject(subject: string): Subject {
  return SUBJECTS[subject.trim().toLowerCase()] ?? "Physics";
}

function normalizeType(type: string): QuestionType {
  return type.trim().toLowerCase() === "numerical" ? "numerical" : "single";
}

function normalizeDifficulty(
  difficulty: string | undefined,
): "Easy" | "Medium" | "Hard" {
  const text = (difficulty ?? "").trim().toLowerCase();
  if (text === "easy") return "Easy";
  if (text === "hard") return "Hard";
  return "Medium";
}

function mapOptions(
  options: HostedQuestionJson["options"],
  base?: string,
): QuestionOption[] | undefined {
  if (!options?.length) return undefined;

  return options.map((option) => ({
    id: (option.id ?? option.key) as OptionId,
    text: option.text,
    diagramRef: option.diagramRef ? normalizeSolutionDiagramPath(option.diagramRef, base) : null,
  }));
}

/**
 * The hosted paper carries its own `sections` and a flat `questions` list.
 * Section A/B already matches the NTA plan (`buildSections` groups by
 * subject + type), so the runner keeps its six-section layout while each
 * question retains its authored diagram, options and answer.
 */
export function mapHostedPaper(json: HostedPaperJson, routeId?: string): Paper {
  const sectionId = (subject: string, type: string) => `${normalizeSubject(subject).toLowerCase()}-${normalizeType(type)}`;
  const questions: Question[] = json.questions
    .slice()
    .sort((a, b) => a.questionNumber - b.questionNumber)
    .map((question) => ({
      id: question.id,
      sectionId: question.sectionId ?? json.sections?.find((s) => normalizeSubject(s.subject) === normalizeSubject(question.subject) &&
        normalizeType(s.type) === normalizeType(question.type))?.id ?? sectionId(question.subject, question.type),
      subject: normalizeSubject(question.subject),
      type: normalizeType(question.type),
      // Authored papers may omit the taxonomy; surface the section and mark
      // the question as untagged so analysis can offer one-click tagging.
      chapter: question.chapter || question.section,
      difficulty: normalizeDifficulty(question.difficulty),
      difficultyTagged: Boolean(question.difficulty),
      // Keeps the authored global number 1-to-1 with `QuestionMetric`.
      questionNumber: question.questionNumber,
      question: question.statement,
      diagram:
        question.diagramRef
          ? {
              src: normalizeSolutionDiagramPath(question.diagramRef, json.diagramBasePath),
              alt: `Diagram for question ${question.questionNumber}`,
            }
          : undefined,
      options: mapOptions(question.options, json.diagramBasePath),
      correctAnswer: question.correctAnswer,
      ...(question.acceptedAnswers ? { acceptedAnswers: question.acceptedAnswers } : {}),
      ...(question.acceptsNonNegativeInteger ? { acceptsNonNegativeInteger: true } : {}),
      ...(question.bonus ? { bonus: true } : {}),
      ...(question.imageStatementOnly ? { imageStatementOnly: true } : {}),
      solution: question.solution ?? "",
    }));

  const rawSections: NonNullable<HostedPaperJson["sections"]> = json.sections ?? [...new Map(json.questions.map((q) => [
    sectionId(q.subject, q.type),
    { id: sectionId(q.subject, q.type), subject: q.subject, section: q.section, type: q.type,
      questionCount: json.questions.filter((other) => sectionId(other.subject, other.type) === sectionId(q.subject, q.type)).length },
  ])).values()];
  const sections: PaperSection[] = rawSections.map((section) => {
    const subject = normalizeSubject(section.subject);
    const part: "A" | "B" =
      section.section.replace(/section\s*/i, "").trim().toUpperCase() === "B"
        ? "B"
        : "A";
    const isOptionalJeeSection = json.year !== undefined &&
      json.year >= 2021 && json.year <= 2024 &&
      /jee\s*main/i.test(json.exam ?? "") &&
      json.questions.length === 90 && normalizeType(section.type) === "numerical" &&
      section.questionCount === 10 &&
      json.questions.filter((q) => normalizeSubject(q.subject) === normalizeSubject(section.subject) &&
        normalizeType(q.type) === "single").length === 20;
    const jee2021Numerical = isOptionalJeeSection && json.year === 2021
      ? { ...(json.markingScheme?.mcq ?? json.marking ?? { correct: 4, incorrect: -1, unattempted: 0 }), incorrect: 0 }
      : undefined;

    return {
      id: section.id,
      subject,
      part,
      label: section.label ?? `${subject} (Section ${part})`,
      type: normalizeType(section.type),
      questionCount: section.questionCount,
      ...("attemptLimit" in section ? { attemptLimit: section.attemptLimit } : {}),
      ...(isOptionalJeeSection && !("attemptLimit" in section) ? { attemptLimit: 5 } : {}),
      marking: ("marking" in section ? section.marking : undefined) ??
        (normalizeType(section.type) === "numerical"
          ? json.markingScheme?.numerical ?? jee2021Numerical
          : json.markingScheme?.mcq),
    };
  });

  return {
    paperId: routeId ?? json.examId ?? json.id ?? "",
    title: json.title,
    durationMinutes: json.durationMinutes,
    source: "pyq",
    sourceUrl: json.sourceUrl,
    sourceAttribution: json.sourceAttribution,
    answerKeyUrl: json.answerKeyUrl,
    marking: json.marking ?? json.markingScheme?.mcq ?? {
      correct: 4,
      incorrect: -1,
      unattempted: 0,
    },
    sections,
    questions,
  };
}
