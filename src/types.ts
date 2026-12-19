export type Subject = "Physics" | "Chemistry" | "Mathematics";

export type QuestionType = "single" | "numerical";

/** NTA palette states. `answeredMarked` is the purple square with a green tick. */
export type QuestionStatus =
  | "notVisited"
  | "notAnswered"
  | "answered"
  | "marked"
  | "answeredMarked";

export type OptionId = "A" | "B" | "C" | "D";

export interface QuestionOption {
  id: OptionId;
  /** Plain text with optional `$...$` / `$$...$$` LaTeX. */
  text: string;
  /** Option-level figure (e.g. Physics Q37 options A–D). */
  diagramRef?: string | null;
  /** The crop contains the complete option content. */
  imageOnly?: boolean;
}

export interface QuestionDiagram {
  src: string;
  alt: string;
  caption?: string;
}

export interface Question {
  id: string;
  /** Identifies an authored section when subject and type are not unique. */
  sectionId?: string;
  subject: Subject;
  type: QuestionType;
  chapter: string;
  difficulty: "Easy" | "Medium" | "Hard";
  /** False when the paper carried no authored tag (hosted PYQ papers). */
  difficultyTagged?: boolean;
  /** Authored global 1..N number from the hosted paper JSON, when present. */
  questionNumber?: number;
  /** Statement; maths is written as `$...$` (inline) or `$$...$$` (block). */
  question: string;
  /** Optional figure shown in a dedicated container under the statement. */
  diagram?: QuestionDiagram;
  /** Show the source crop in place of the transcribed statement. */
  imageStatementOnly?: boolean;
  /** Present for `single` questions only. */
  options?: QuestionOption[];
  /** Option id for single-correct, integer string for numerical. */
  correctAnswer: string;
  /** Additional answers accepted by the final examination key. */
  acceptedAnswers?: string[];
  /** The key accepts any non-negative integer. */
  acceptsNonNegativeInteger?: boolean;
  /** A dropped question receives full credit under the examination key. */
  bonus?: boolean;
  solution: string;
}

export interface PaperMarking {
  correct: number;
  incorrect: number;
  unattempted: number;
}

export interface PaperSection {
  /** Authored section id, e.g. `maths-a`. */
  id: string;
  subject: Subject;
  part: "A" | "B";
  label: string;
  type: QuestionType;
  questionCount: number;
  /** Maximum number of responses counted in this section. Omit for all. */
  attemptLimit?: number;
  /** Overrides the paper's marking scheme for this section. */
  marking?: PaperMarking;
}

export interface Paper {
  paperId: string;
  title: string;
  /** Explicit provenance; `pdf-…` ids imply custom for older records. */
  source?: "pyq" | "custom";
  sourceUrl?: string;
  sourceAttribution?: string;
  answerKeyUrl?: string;
  /** One chunk of a PYQ bank, hosted as static JSON on R2/CDN. */
  durationMinutes: number;
  marking: PaperMarking;
  /** Authored section plan (hosted actual papers); derived when omitted. */
  sections?: PaperSection[];
  questions: Question[];
}

export interface QuestionState {
  value: string | null;
  status: QuestionStatus;
  visited: boolean;
}

export interface PaperManifestEntry {
  paperId: string;
  title: string;
  year: number;
  session: string;
  questionCount: number;
  /** Relative chunk path, resolved against `VITE_PYQ_CDN_BASE`. */
  chunk: string;
}
