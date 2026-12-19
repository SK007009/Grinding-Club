import type { OptionId, Paper, Question, Subject } from "../types";
import { normalizeLayout, type LayoutMetadata } from "./pdfLayout";

/** Matches the strict JSON contract of POST /api/parse-pdf. */
export interface ExtractedQuestion extends LayoutMetadata {
  qNum: number;
  subject: Subject;
  type: "mcq" | "numerical";
  /** Standard NCERT / JEE Main chapter; older scans omit it. */
  chapter?: string;
  difficulty?: "easy" | "medium" | "hard";
  /** Printed question number on the page when visible (e.g. 21), else null. */
  sourceNumber?: number | null;
  statementLatex: string;
  options: string[];
  hasDiagram: boolean;
  diagramPage: number | null;
  /** Only an explicitly printed answer; never solved or guessed. */
  correctOption: string | null;
  /** Only a printed worked solution; empty when the page printed none. */
  solution: string;
}

export interface ParsePdfResponse {
  questions: ExtractedQuestion[];
  meta?: {
    pages?: number[];
    provider?: string;
    model?: string;
    batches?: number;
  };
  quota?: { used: number; limit: number; tier: "free" | "pro" };
}

/** Editable question shown in the Quick Review & Answer Key screen. */
export interface DraftQuestion
  extends Omit<ExtractedQuestion, "correctOption" | "solution"> {
  id: string;
  answer: string;
  /** Printed solution when present, editable in review; optional to launch. */
  solution?: string;
  diagram?: { src: string; alt: string; caption?: string };
  optionImages?: Partial<Record<OptionId, string>>;
  /** Original source crop, retained in the paper when selected. */
  sourceImage?: string;
  imageStatementOnly?: boolean;
}

/** One extraction pass can cover a full 75-question JEE Main paper. */
export const MAX_EXTRACT_PAGES = 30;
/** Browser-side guard; the PDF never leaves the browser, only page JPEGs do. */
export const MAX_PDF_BYTES = 15 * 1024 * 1024;
export const OPTION_IDS: OptionId[] = ["A", "B", "C", "D"];
/** Pages per request; keeps every function invocation small and predictable. */
export const PAGES_PER_REQUEST = 2;
/**
 * Base64 characters allowed in one request body. 3.5 M chars ≈ 2.6 MB binary,
 * safely under Vercel's 4.5 MB body cap even after JSON overhead.
 */
export const MAX_BATCH_BASE64 = 3_500_000;

export type BatchBudgetErrorCode = "page-too-large";

/** A single rendered page that cannot fit a request even on its own. */
export class BatchBudgetError extends Error {
  readonly code: BatchBudgetErrorCode = "page-too-large";
  readonly pageNumber: number;

  constructor(pageNumber: number, sizeChars: number) {
    super(
      `Page ${pageNumber} is too heavy to scan (${Math.round(sizeChars / 1024)} KB of image data). Scan it on its own or use a lighter scan.`,
    );
    this.name = "BatchBudgetError";
    this.pageNumber = pageNumber;
  }
}

export interface PageImageLike {
  pageNumber: number;
  dataUrl: string;
}

export interface RequestImage {
  page: number;
  data: string;
}

/**
 * Packs rendered pages into request bodies that respect both the page count
 * and the base64 budget, stripping the `data:image/jpeg;base64,` prefix.
 * Throws `BatchBudgetError` when a single page cannot fit the budget.
 */
export function batchPageImages(
  pages: ReadonlyArray<PageImageLike>,
  maxPerRequest: number = PAGES_PER_REQUEST,
  maxBase64Chars: number = MAX_BATCH_BASE64,
): RequestImage[][] {
  const perRequest = Math.max(1, Math.floor(maxPerRequest));
  const budget = Math.max(1, Math.floor(maxBase64Chars));
  const batches: RequestImage[][] = [];
  let current: RequestImage[] = [];
  let currentChars = 0;

  const flush = () => {
    if (current.length > 0) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
  };

  for (const page of pages) {
    const comma = page.dataUrl.indexOf(",");
    const data = comma === -1 ? page.dataUrl : page.dataUrl.slice(comma + 1);

    if (data.length > budget) {
      throw new BatchBudgetError(page.pageNumber, data.length);
    }
    if (
      current.length > 0 &&
      (current.length >= perRequest || currentChars + data.length > budget)
    ) {
      flush();
    }

    current.push({ page: page.pageNumber, data });
    currentChars += data.length;
  }

  flush();
  return batches;
}

/** Minimal shape of a dropped/selected file, so the guard is testable in jsdom. */
export interface PdfFileLike {
  name: string;
  size: number;
  type?: string;
}

export type PdfFileRejection = "not-pdf" | "empty" | "too-large";

export interface PdfFileValidation {
  ok: boolean;
  code: PdfFileRejection | null;
  message: string | null;
  sizeBytes: number;
}

/**
 * Deterministic intake guard run before pdfjs touches the file.
 *
 * Windows browsers occasionally report an empty MIME type for a valid PDF, so
 * `type === ""` plus a `.pdf` name is accepted. An explicit non-PDF type is
 * always rejected, even when the name is disguised as `.pdf`.
 */
export function validatePdfFile(file: PdfFileLike): PdfFileValidation {
  const sizeBytes = Number.isFinite(file.size) ? file.size : 0;
  const name = file.name.trim();
  const type = (file.type ?? "").trim().toLowerCase();
  const reject = (
    code: PdfFileRejection,
    message: string,
  ): PdfFileValidation => ({ ok: false, code, message, sizeBytes });

  const looksLikePdf = type === "application/pdf" || (type === "" && name.toLowerCase().endsWith(".pdf"));
  if (!looksLikePdf) {
    return reject("not-pdf", "Please choose a PDF file.");
  }

  if (sizeBytes <= 0) {
    return reject(
      "empty",
      `“${name}” is empty (0 B). Choose a PDF that contains your question paper.`,
    );
  }

  if (sizeBytes > MAX_PDF_BYTES) {
    return reject(
      "too-large",
      `“${name}” is larger than 15 MB. Compress it and try again.`,
    );
  }

  return { ok: true, code: null, message: null, sizeBytes };
}

/** Removes a leading `(A)`, `B)`, `3.` or `Option D:` label from option text. */
export function stripOptionLabel(value: string): string {
  return String(value ?? "")
    .replace(/^option\s+[A-Da-d1-4]\s*[:.)-]?\s+/i, "")
    .replace(/^\(?([A-Da-d])[).:]\s+/, "")
    .replace(/^([1-4])[).:]\s+/, "")
    .trim();
}

function normaliseOptions(options: unknown[] | undefined): string[] {
  return OPTION_IDS.map((_, index) =>
    stripOptionLabel(String(options?.[index] ?? "")),
  );
}

function normaliseDifficulty(value: string | undefined): "Easy" | "Medium" | "Hard" {
  if (value === "easy") return "Easy";
  if (value === "hard") return "Hard";
  return "Medium";
}

function normaliseSubject(value: unknown): Subject {
  const text = String(value ?? "").trim().toLowerCase();
  if (text.startsWith("math")) return "Mathematics";
  if (text.startsWith("chem")) return "Chemistry";
  return "Physics";
}

function normaliseExtractedDifficulty(
  value: unknown,
): "easy" | "medium" | "hard" {
  const text = String(value ?? "").trim().toLowerCase();
  if (text === "easy" || text === "hard") return text;
  return "medium";
}

/** One untrusted AI question → canonical extracted question, or `null` if blank. */
export function normalizeExtractedQuestion(
  raw: unknown,
  index: number,
): ExtractedQuestion | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const statementLatex =
    typeof item.statementLatex === "string" ? item.statementLatex.trim() : "";
  const rawOptions = Array.isArray(item.options) ? item.options : [];
  const layout = normalizeLayout(item);
  if (!statementLatex && !layout.continuesPrevious) return null;
  const contradictory = item.type === "numerical" && rawOptions.some((o) => String(o ?? "").trim());
  const type = item.type === "numerical" && !contradictory ? "numerical" : "mcq";
  const options = type === "mcq" ? normaliseOptions(rawOptions) : [];
  const diagramPage = Number(item.diagramPage);
  const sourceNumber = Number(item.sourceNumber);
  const chapter = typeof item.chapter === "string" ? item.chapter.trim() : "";
  const rawAnswer =
    typeof item.correctOption === "string" ? item.correctOption : "";
  const solution = typeof item.solution === "string" ? item.solution.trim() : "";

  return {
    ...layout,
    ...(contradictory ? { needsReview: true } : {}),
    qNum: index + 1,
    subject: normaliseSubject(item.subject),
    type,
    ...(chapter ? { chapter } : {}),
    difficulty: normaliseExtractedDifficulty(item.difficulty),
    sourceNumber:
      Number.isFinite(sourceNumber) && sourceNumber > 0
        ? Math.round(sourceNumber)
        : null,
    statementLatex,
    options,
    hasDiagram: Boolean(item.hasDiagram),
    diagramPage:
      Number.isFinite(diagramPage) && diagramPage > 0
        ? Math.round(diagramPage)
        : null,
    // Preserve only what the paper printed; blank stays unanswered.
    correctOption: normalizeAnswerKeyAnswer(rawAnswer, type),
    solution,
  };
}

/**
 * Normalises any model/API payload into sequential 1..N questions.
 * Drops blank/garbage entries and never throws.
 */
export function normalizeExtraction(payload: unknown): ExtractedQuestion[] {
  try {
    const list = Array.isArray(payload)
      ? payload
      : payload &&
          typeof payload === "object" &&
          Array.isArray((payload as { questions?: unknown }).questions)
        ? ((payload as { questions: unknown[] }).questions)
        : [];

    const questions: ExtractedQuestion[] = [];
    for (const entry of list) {
      const question = normalizeExtractedQuestion(entry, questions.length);
      if (question) questions.push(question);
    }
    return questions;
  } catch {
    return [];
  }
}

export function draftsFromExtraction(items: ExtractedQuestion[]): DraftQuestion[] {
  return normalizeExtraction(items).map((item, index) => ({
    ...item,
    id: `draft-${index + 1}`,
    qNum: index + 1,
    subject: item.subject,
    type: item.type,
    chapter: item.chapter,
    difficulty: item.difficulty,
    sourceNumber: item.sourceNumber ?? null,
    statementLatex: item.statementLatex,
    options: item.type === "mcq" ? normaliseOptions(item.options) : [],
    hasDiagram: item.hasDiagram,
    diagramPage: item.diagramPage,
    answer: item.correctOption ?? "",
    solution: item.solution ?? "",
  }));
}

/**
 * Merges a standalone / tail answer-key map onto drafts that have no inline
 * answer. `sourceNumber` wins (papers often start at Q21), then the sequential
 * draft number. Existing answers, prompts and options are never touched.
 */
export function mergeExtractedAnswerKeys(
  drafts: readonly DraftQuestion[],
  extractedKeyMap: Record<string, string>,
): DraftQuestion[] {
  return drafts.map((draft) => {
    if (draft.answer.trim()) return draft;

    const candidates =
      typeof draft.sourceNumber === "number"
        ? [String(draft.sourceNumber), String(draft.qNum)]
        : [String(draft.qNum)];

    for (const key of candidates) {
      const raw = extractedKeyMap[key];
      if (raw === undefined) continue;
      const answer = normalizeAnswerKeyAnswer(raw, draft.type);
      if (answer !== null) return { ...draft, answer };
    }

    return draft;
  });
}

export type ExtractionJson = Record<string, unknown> | unknown[] | null;

/**
 * Parses an untrusted model/API response: markdown fences, prose before or
 * after the payload, bare arrays, trailing commas. Returns `null` instead of
 * throwing so the caller can show one actionable message.
 */
export function parseExtractionJson(text: string): ExtractionJson {
  const cleaned = String(text ?? "")
    .replace(/```json/gi, "```")
    .replace(/```/g, "")
    .trim();
  if (!cleaned) return null;

  const parseLoose = (candidate: string): unknown => {
    try {
      return JSON.parse(candidate);
    } catch {
      try {
        return JSON.parse(candidate.replace(/,\s*([}\]])/g, "$1"));
      } catch {
        return undefined;
      }
    }
  };

  const whole = parseLoose(cleaned);
  if (whole !== undefined) return asExtractionJson(whole);

  const objectStart = cleaned.indexOf("{");
  const arrayStart = cleaned.indexOf("[");
  const order: Array<"object" | "array"> =
    objectStart === -1
      ? ["array"]
      : arrayStart === -1
        ? ["object"]
        : arrayStart < objectStart
          ? ["array", "object"]
          : ["object", "array"];

  for (const kind of order) {
    const start = kind === "object" ? objectStart : arrayStart;
    const end =
      kind === "object"
        ? cleaned.lastIndexOf("}")
        : cleaned.lastIndexOf("]");
    if (start === -1 || end <= start) continue;

    const parsed = parseLoose(cleaned.slice(start, end + 1));
    const result = asExtractionJson(parsed);
    if (result !== null) return result;
  }

  return null;
}

function asExtractionJson(value: unknown): ExtractionJson {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return value as Record<string, unknown>;
  return null;
}

/**
 * Accepts common JEE key formats — `1:A`, `1:(A)`, `1) B`, `1. Option C`,
 * `2: 42`, `2 - -1.5` — and returns the cleaned raw token per question number.
 * Numeric tokens are NOT converted to letters here: the merge step knows the
 * question type and calls `normalizeAnswerKeyAnswer`.
 */
export function parseAnswerKey(input: string): Record<number, string> {
  const answers: Record<number, string> = {};

  for (const rawPart of String(input ?? "").split(/[,\n;]+/)) {
    const part = rawPart.trim();
    if (!part) continue;

    const match = part.match(/^(\d{1,3})\s*[:.)\-]\s*(.+)$/);
    if (!match) continue;

    const questionNumber = Number(match[1]);
    const rawAnswer = match[2].trim();
    if (!rawAnswer || !Number.isInteger(questionNumber)) continue;
    answers[questionNumber] = rawAnswer;
  }

  return answers;
}

/**
 * Validates a key token against the question type. MCQ accepts `a`, `(A)`,
 * `A.`, `Option A` and `1..4` → `A..D`; numerical keeps numeric strings
 * untouched. Anything else returns `null` so the caller can report it.
 */
export function normalizeAnswerKeyAnswer(
  raw: string,
  type: "mcq" | "numerical",
): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;

  if (type === "numerical") {
    return /^-?\d+(?:\.\d+)?$/.test(text) ? text : null;
  }

  const compact = text
    .replace(/^option\s+/i, "")
    .replace(/[().]/g, "")
    .trim()
    .toUpperCase();
  if (/^[A-D]$/.test(compact)) return compact;
  if (/^[1-4]$/.test(compact)) return "ABCD"[Number(compact) - 1];
  return null;
}

export type ReviewWarningCode =
  | "missing-answer"
  | "missing-options"
  | "diagram-not-attached"
  | "empty-statement"
  | "uncertain-layout";

export interface ReviewWarning {
  code: ReviewWarningCode;
  questionNumber: number;
  message: string;
}

/**
 * Actionable issues that would break scoring or rendering. An empty solution
 * is deliberately NOT a warning for raw PDF imports (solutions are optional).
 */
export function reviewWarnings(
  drafts: readonly DraftQuestion[],
): ReviewWarning[] {
  const warnings: ReviewWarning[] = [];

  for (const draft of drafts) {
    const questionNumber = draft.qNum;
    if (draft.needsReview || draft.continuesPrevious || draft.continuesOnNextPage) {
      warnings.push({ code: "uncertain-layout", questionNumber,
        message: `Question ${questionNumber} needs a source layout review.` });
    }

    if (!draft.statementLatex.trim()) {
      warnings.push({
        code: "empty-statement",
        questionNumber,
        message: `Question ${questionNumber} has an empty statement.`,
      });
    }

    if (!draft.answer.trim()) {
      warnings.push({
        code: "missing-answer",
        questionNumber,
        message: `Question ${questionNumber} has no answer key.`,
      });
    }

    if (draft.type === "mcq") {
      const options = draft.options.map((option, index) =>
        option.trim() || (draft.optionImages?.[OPTION_IDS[index]] ? `image-${index}` : ""));
      const filled = options.filter(Boolean);
      const unique = new Set(filled.map((option) => option.toLowerCase()));
      if (filled.length < 4 || unique.size !== filled.length) {
        warnings.push({
          code: "missing-options",
          questionNumber,
          message: `Question ${questionNumber} needs four distinct options.`,
        });
      }
    }

    if (draft.hasDiagram && !draft.diagram) {
      warnings.push({
        code: "diagram-not-attached",
        questionNumber,
        message: `Question ${questionNumber} refers to a figure that is not attached.`,
      });
    }
  }

  return warnings;
}

/** Unique, ascending question numbers that have at least one warning. */
export function flaggedQuestionNumbers(
  warnings: readonly ReviewWarning[],
): number[] {
  return [...new Set(warnings.map((warning) => warning.questionNumber))].sort(
    (a, b) => a - b,
  );
}

/** 2.4 minutes per question (JEE pace), clamped to 30–180 minutes. */
export function estimateDurationMinutes(questionCount: number): number {
  const count = Number.isFinite(questionCount) ? Math.max(0, questionCount) : 0;
  return Math.min(180, Math.max(30, Math.round(count * 2.4)));
}

export interface PaperConfig {
  title: string;
  durationMinutes: number;
  marking: { correct: number; incorrect: number; unattempted: number };
}

/** Resolves the review-screen inputs over sensible per-paper defaults. */
export function resolvePaperConfig(
  drafts: readonly DraftQuestion[],
  fileName: string,
  overrides: Partial<PaperConfig> = {},
): PaperConfig {
  const fallbackTitle =
    fileName.replace(/\.pdf$/i, "").trim() || "Custom PDF Test";
  const title = (overrides.title ?? fallbackTitle).trim() || fallbackTitle;

  const rawDuration =
    overrides.durationMinutes ?? estimateDurationMinutes(drafts.length);
  const durationMinutes = Number.isFinite(rawDuration)
    ? Math.min(180, Math.max(30, Math.round(rawDuration)))
    : estimateDurationMinutes(drafts.length);

  return {
    title,
    durationMinutes,
    marking: {
      correct: overrides.marking?.correct ?? 4,
      incorrect: overrides.marking?.incorrect ?? -1,
      unattempted: overrides.marking?.unattempted ?? 0,
    },
  };
}

/** localStorage-safe pointer: never the full paper, never the diagrams. */
export interface LocalPaperPointer {
  paperId: string;
  title: string;
  questionCount: number;
}

export function toLocalPaperPointer(paper: Paper): LocalPaperPointer {
  return {
    paperId: paper.paperId,
    title: paper.title,
    questionCount: paper.questions.length,
  };
}

export function serializeLocalPointer(paper: Paper): string {
  return JSON.stringify(toLocalPaperPointer(paper));
}

/** Rebuilds editable drafts from a saved paper (edit-in-place in review). */
export function draftsFromPaper(questions: readonly Question[]): DraftQuestion[] {
  return questions.map((question, index) => ({
    id: `draft-${index + 1}`,
    qNum: index + 1,
    subject: question.subject,
    type: question.type === "numerical" ? "numerical" : "mcq",
    chapter: question.chapter,
    difficulty: question.difficulty.toLowerCase() as "easy" | "medium" | "hard",
    statementLatex: question.question,
    options:
      question.type === "single"
        ? OPTION_IDS.map(
            (id) =>
              question.options?.find((option) => option.id === id)?.text ?? "",
          )
        : [],
    hasDiagram: Boolean(question.diagram),
    diagramPage: null,
    answer: question.correctAnswer ?? "",
    solution: question.solution ?? "",
    ...(question.diagram && !question.imageStatementOnly ? { diagram: question.diagram } : {}),
    ...(question.imageStatementOnly ? { sourceImage: question.diagram?.src, imageStatementOnly: true } : {}),
    optionImages: Object.fromEntries((question.options ?? [])
      .filter((option) => option.diagramRef).map((option) => [option.id, option.diagramRef!])),
  }));
}

export function buildPaper(
  drafts: DraftQuestion[],
  title: string,
  config: Partial<PaperConfig> = {},
  existingPaperId?: string,
): Paper {
  const resolved = resolvePaperConfig(drafts, title, config);
  const questions: Question[] = drafts.map((draft, index) => ({
    id: `PDF-${draft.qNum}-${index + 1}`,
    subject: draft.subject,
    type: draft.type === "mcq" ? "single" : "numerical",
    chapter: draft.chapter?.trim() || "Custom PDF",
    difficulty: normaliseDifficulty(draft.difficulty),
    difficultyTagged: true,
    questionNumber: index + 1,
    question: draft.statementLatex,
    ...(draft.type === "mcq"
      ? {
          options: OPTION_IDS.map((id, optionIndex) => ({
            id,
            text: draft.options[optionIndex] ?? "",
            ...(draft.optionImages?.[id] ? { diagramRef: draft.optionImages[id], imageOnly: true } : {}),
          })),
        }
      : {}),
    correctAnswer: normalizeAnswerKeyAnswer(draft.answer, draft.type) ?? "",
    solution: draft.solution ?? "",
    ...(draft.imageStatementOnly && draft.sourceImage
      ? { diagram: { src: draft.sourceImage, alt: `Source for question ${index + 1}` }, imageStatementOnly: true }
      : draft.diagram ? { diagram: draft.diagram } : {}),
  }));

  return {
    paperId: existingPaperId?.trim() || `pdf-${crypto.randomUUID()}`,
    title: resolved.title,
    source: "custom",
    durationMinutes: resolved.durationMinutes,
    marking: resolved.marking,
    questions,
  };
}
