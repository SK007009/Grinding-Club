import type { Paper, PaperMarking, PaperSection, Question } from "../types";
import type { TestSession } from "./session";
import { hasAnswer } from "./session";

export function sectionForQuestion(
  question: Question,
  sections?: PaperSection[],
): PaperSection | undefined {
  if (question.sectionId) return sections?.find((s) => s.id === question.sectionId);
  return sections?.find((s) => s.subject === question.subject && s.type === question.type);
}

export function sectionMarking(
  section: PaperSection | undefined,
  fallback: PaperMarking = { correct: 4, incorrect: -1, unattempted: 0 },
): PaperMarking {
  return section?.marking ?? fallback;
}

export function markingForQuestion(paper: Paper, question: Question): PaperMarking {
  return sectionMarking(sectionForQuestion(question, paper.sections), paper.marking);
}

export function validAttemptLimit(limit: number | undefined): number | undefined {
  return typeof limit === "number" && Number.isInteger(limit) && limit >= 0
    ? limit : undefined;
}

/** Keep the earliest saved responses if an imported session exceeds a limit. */
export function countedQuestionIds(paper: Paper, session: TestSession): Set<string> {
  const counted = new Set<string>();
  const counts = new Map<string, number>();
  for (const q of paper.questions.filter((q) => q.bonus)) {
    const section = sectionForQuestion(q, paper.sections);
    counted.add(q.id);
    if (section) counts.set(section.id, (counts.get(section.id) ?? 0) + 1);
  }
  const answered = paper.questions.filter((q) => hasAnswer(session, q.id));
  const order = new Map(paper.questions.map((q, i) => [q.id, i]));
  answered.sort((a, b) =>
    (session.answeredAtElapsedSec?.[a.id] ?? Infinity) -
      (session.answeredAtElapsedSec?.[b.id] ?? Infinity) ||
    (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
  );
  for (const q of answered) {
    if (q.bonus) continue;
    const section = sectionForQuestion(q, paper.sections);
    const limit = validAttemptLimit(section?.attemptLimit);
    const count = section ? counts.get(section.id) ?? 0 : 0;
    if (limit !== undefined && count >= limit) continue;
    counted.add(q.id);
    if (section) counts.set(section.id, count + 1);
  }
  return counted;
}

export function canAnswerQuestion(
  paper: Paper, session: TestSession, questionId: string, value: string | null,
): boolean {
  if (value === null || !value.trim() || hasAnswer(session, questionId)) return true;
  const question = paper.questions.find((q) => q.id === questionId);
  if (!question) return false;
  if (question.bonus) return true;
  const section = sectionForQuestion(question, paper.sections);
  const limit = validAttemptLimit(section?.attemptLimit);
  if (!section || limit === undefined) return true;
  const count = paper.questions.filter((q) =>
    sectionForQuestion(q, paper.sections)?.id === section.id && (q.bonus || hasAnswer(session, q.id)),
  ).length;
  return count < limit;
}
