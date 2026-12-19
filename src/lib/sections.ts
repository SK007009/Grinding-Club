import type {
  PaperSection,
  PaperMarking,
  Question,
  QuestionType,
  Subject,
} from "../types";
import { sectionForQuestion, sectionMarking, validAttemptLimit } from "./paperRules";

export type SectionPart = "A" | "B";

export interface RunnerSection {
  id: string;
  subject: Subject;
  part: SectionPart;
  label: string;
  type: QuestionType;
  questions: Question[];
  /** Global index (section-ordered list) of the section's first question. */
  startIndex: number;
  /** Marks at +4 per question. */
  maxMarks: number;
  attemptLimit?: number;
  marking: PaperMarking;
}

/** Canonical NTA tab order: Mathematics → Physics → Chemistry. */
export const SUBJECT_SECTION_ORDER: Subject[] = [
  "Mathematics",
  "Physics",
  "Chemistry",
];

const PLAN: Array<{
  id: string;
  subject: Subject;
  part: SectionPart;
  type: QuestionType;
}> = [
  { id: "maths-a", subject: "Mathematics", part: "A", type: "single" },
  { id: "maths-b", subject: "Mathematics", part: "B", type: "numerical" },
  { id: "physics-a", subject: "Physics", part: "A", type: "single" },
  { id: "physics-b", subject: "Physics", part: "B", type: "numerical" },
  { id: "chemistry-a", subject: "Chemistry", part: "A", type: "single" },
  { id: "chemistry-b", subject: "Chemistry", part: "B", type: "numerical" },
];

/**
 * NTA JEE Main pattern: Section A is single-correct MCQ, Section B is
 * numerical value. Hosted actual papers pass their authored `sections` so the
 * JSON plan (ids, counts) drives the tabs; bundled papers fall back to the
 * standard plan. Either way the tabs, the runner's opening section, the
 * flattened `Save & Next` progression and the submit summary share the one
 * canonical NTA order: Mathematics → Physics → Chemistry, each subject's
 * Single Correct before Numerical. Counts stay data-driven.
 */
export function buildSections(
  questions: Question[],
  authoredSections?: PaperSection[],
  marking: PaperMarking = { correct: 4, incorrect: -1, unattempted: 0 },
): RunnerSection[] {
  let cursor = 0;

  const plan = authoredSections?.length
    ? authoredSections.map((section) => ({
        id: section.id,
        subject: section.subject,
        part: section.part,
        type: section.type,
        label: section.label,
      }))
    : PLAN.map((section) => ({
        ...section,
        label: `${section.subject} (Section ${section.part})`,
      }));

  const orderedPlan = [...plan].sort((a, b) => {
    const subjectDiff =
      SUBJECT_SECTION_ORDER.indexOf(a.subject) -
      SUBJECT_SECTION_ORDER.indexOf(b.subject);
    if (subjectDiff !== 0) return subjectDiff;
    return (a.type === "single" ? 0 : 1) - (b.type === "single" ? 0 : 1);
  });

  return orderedPlan.map((sectionPlan) => {
    const authored = authoredSections?.find((s) => s.id === sectionPlan.id);
    const sectionQuestions = questions.filter(
      (question) =>
        authored ? sectionForQuestion(question, authoredSections)?.id === authored.id :
          question.subject === sectionPlan.subject && question.type === sectionPlan.type,
    );
    const attemptLimit = validAttemptLimit(authored?.attemptLimit);
    const sectionMarks = sectionMarking(authored, marking);

    const section: RunnerSection = {
      id: sectionPlan.id,
      subject: sectionPlan.subject,
      part: sectionPlan.part,
      label: authored?.label ?? `${sectionPlan.subject} ${
        sectionPlan.type === "single" ? "Single Correct" : "Numerical"
      }`,
      type: sectionPlan.type,
      questions: sectionQuestions,
      startIndex: cursor,
      attemptLimit,
      marking: sectionMarks,
      maxMarks: Math.min(sectionQuestions.length, attemptLimit ?? Infinity) * sectionMarks.correct,
    };

    cursor += sectionQuestions.length;
    return section;
  });
}

/** All questions in section order; the runner indexes into this list. */
export function flattenSections(sections: RunnerSection[]): Question[] {
  return sections.flatMap((section) => section.questions);
}

/**
 * Global 1..N number per question id: the authored `questionNumber` when
 * present (hosted PYQ papers), otherwise the section-ordered position, so
 * bundled/custom PDFs still number 1..N and the runner stays 1-to-1 with
 * `QuestionMetric.questionNumber` even when tabs reorder subjects.
 */
export function globalQuestionNumbers(
  questions: Question[],
): Map<string, number> {
  return new Map(
    questions.map((question, index) => [
      question.id,
      typeof question.questionNumber === "number" &&
      Number.isFinite(question.questionNumber)
        ? question.questionNumber
        : index + 1,
    ]),
  );
}
