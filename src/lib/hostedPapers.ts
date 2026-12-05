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

/** Shape of `/papers/jee_main_2026_02apr_shift1.json` (authored data). */
export interface HostedPaperJson {
  examId: string;
  title: string;
  exam?: string;
  year?: number;
  date?: string;
  shift?: string;
  durationMinutes: number;
  totalQuestions: number;
  maxMarks: number;
  markingScheme?: {
    mcq?: PaperMarking;
    numerical?: PaperMarking;
  };
  sections: Array<{
    id: string;
    subject: string;
    section: string;
    type: string;
    questionCount: number;
  }>;
  questions: HostedQuestionJson[];
}

interface HostedQuestionJson {
  id: string;
  questionNumber: number;
  subject: string;
  section: string;
  type: string;
  /** Authored taxonomy when present; older papers carry only `section`. */
  chapter?: string;
  difficulty?: string;
  statement: string;
  options: Array<{ id: string; text: string; diagramRef?: string | null }> | null;
  correctAnswer: string;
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
): QuestionOption[] | undefined {
  if (!options?.length) return undefined;

  return options.map((option) => ({
    id: option.id as OptionId,
    text: option.text,
    diagramRef: option.diagramRef ?? null,
  }));
}

/**
 * The hosted paper carries its own `sections` and a flat `questions` list.
 * Section A/B already matches the NTA plan (`buildSections` groups by
 * subject + type), so the runner keeps its six-section layout while each
 * question retains its authored diagram, options and answer.
 */
export function mapHostedPaper(json: HostedPaperJson): Paper {
  const questions: Question[] = json.questions
    .slice()
    .sort((a, b) => a.questionNumber - b.questionNumber)
    .map((question) => ({
      id: question.id,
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
        question.hasDiagram && question.diagramRef
          ? {
              src: question.diagramRef,
              alt: `Diagram for question ${question.questionNumber}`,
            }
          : undefined,
      options: mapOptions(question.options),
      correctAnswer: question.correctAnswer,
      solution: question.solution ?? "",
    }));

  const sections: PaperSection[] = json.sections.map((section) => {
    const subject = normalizeSubject(section.subject);
    const part: "A" | "B" =
      section.section.replace(/section\s*/i, "").trim().toUpperCase() === "B"
        ? "B"
        : "A";

    return {
      id: section.id,
      subject,
      part,
      label: `${subject} (Section ${part})`,
      type: normalizeType(section.type),
      questionCount: section.questionCount,
    };
  });

  return {
    paperId: json.examId,
    title: json.title,
    durationMinutes: json.durationMinutes,
    marking: json.markingScheme?.mcq ?? {
      correct: 4,
      incorrect: -1,
      unattempted: 0,
    },
    sections,
    questions,
  };
}
