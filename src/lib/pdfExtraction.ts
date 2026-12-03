import type { OptionId, Paper, Question, Subject } from "../types";

/** Matches the strict JSON contract of POST /api/parse-pdf. */
export interface ExtractedQuestion {
  qNum: number;
  subject: Subject;
  type: "mcq" | "numerical";
  /** Standard NCERT / JEE Main chapter; older scans omit it. */
  chapter?: string;
  difficulty?: "easy" | "medium" | "hard";
  statementLatex: string;
  options: string[];
  hasDiagram: boolean;
  diagramPage: number | null;
  correctOption: null;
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
export interface DraftQuestion extends Omit<ExtractedQuestion, "correctOption"> {
  id: string;
  answer: string;
  diagram?: { src: string; alt: string; caption?: string };
}

export const MAX_EXTRACT_PAGES = 12;
export const OPTION_IDS: OptionId[] = ["A", "B", "C", "D"];

function normaliseOptions(options: string[] | undefined): string[] {
  return OPTION_IDS.map((_, index) => String(options?.[index] ?? "").trim());
}

function normaliseDifficulty(value: string | undefined): "Easy" | "Medium" | "Hard" {
  if (value === "easy") return "Easy";
  if (value === "hard") return "Hard";
  return "Medium";
}

export function draftsFromExtraction(items: ExtractedQuestion[]): DraftQuestion[] {
  return items.map((item, index) => ({
    id: `draft-${index + 1}`,
    qNum: index + 1,
    subject: item.subject,
    type: item.type,
    chapter: item.chapter,
    difficulty: item.difficulty,
    statementLatex: item.statementLatex,
    options: item.type === "mcq" ? normaliseOptions(item.options) : [],
    hasDiagram: item.hasDiagram,
    diagramPage: item.diagramPage,
    answer: "",
  }));
}

/**
 * Accepts "1:A, 2:C, 3:42", newlines or semicolons and returns
 * `{ [questionNumber]: answer }`. Option letters are upper-cased.
 */
export function parseAnswerKey(input: string): Record<number, string> {
  const answers: Record<number, string> = {};

  for (const rawPart of input.split(/[,\n;]+/)) {
    const part = rawPart.trim();
    if (!part) continue;

    const match = part.match(/^(\d{1,3})\s*[:.)-]\s*(.+)$/);
    if (!match) continue;

    const questionNumber = Number(match[1]);
    const rawAnswer = match[2].trim();

    if (/^[a-dA-D]$/.test(rawAnswer)) {
      answers[questionNumber] = rawAnswer.toUpperCase();
    } else if (/^-?\d+(\.\d+)?$/.test(rawAnswer)) {
      answers[questionNumber] = rawAnswer;
    }
  }

  return answers;
}

export function buildPaper(drafts: DraftQuestion[], title: string): Paper {
  const questions: Question[] = drafts.map((draft, index) => ({
    id: `PDF-${draft.qNum}-${index + 1}`,
    subject: draft.subject,
    type: draft.type === "mcq" ? "single" : "numerical",
    chapter: draft.chapter?.trim() || "Custom PDF",
    difficulty: normaliseDifficulty(draft.difficulty),
    difficultyTagged: true,
    question: draft.statementLatex,
    ...(draft.type === "mcq"
      ? {
          options: OPTION_IDS.map((id, optionIndex) => ({
            id,
            text: draft.options[optionIndex] ?? "",
          })),
        }
      : {}),
    correctAnswer: draft.answer,
    solution: "",
    ...(draft.diagram ? { diagram: draft.diagram } : {}),
  }));

  return {
    paperId: `pdf-${crypto.randomUUID()}`,
    title: title.trim() || "Custom PDF Test",
    // 2 minutes per question, clamped to a sane exam length.
    durationMinutes: Math.min(180, Math.max(30, drafts.length * 2)),
    marking: { correct: 4, incorrect: -1, unattempted: 0 },
    questions,
  };
}
