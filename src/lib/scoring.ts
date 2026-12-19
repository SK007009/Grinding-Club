import type { Paper, Question, QuestionType, Subject } from "../types";
import type { TestSession } from "./session";
import { hasAnswer } from "./session";
import { countedQuestionIds, sectionForQuestion, sectionMarking, validAttemptLimit } from "./paperRules";

/** Current NTA pattern: +4 correct / −1 incorrect for both Section A and B. */
export const QUESTION_MARKING: Record<
  QuestionType,
  { correct: number; incorrect: number }
> = {
  single: { correct: 4, incorrect: -1 },
  numerical: { correct: 4, incorrect: -1 },
};

export const SUBJECTS: Subject[] = ["Physics", "Chemistry", "Mathematics"];

export type AnswerVerdict = "correct" | "incorrect" | "unattempted";

export interface QuestionResult {
  question: Question;
  answer: string | null;
  verdict: AnswerVerdict;
  marks: number;
  timeSpentSeconds: number;
  marked: boolean;
  excludedByLimit?: boolean;
}

export interface SubjectBreakdown {
  subject: Subject;
  total: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  score: number;
  maxScore: number;
  timeSeconds: number;
}

export interface TestResult {
  results: QuestionResult[];
  totalScore: number;
  maxScore: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  accuracy: number;
  timeSeconds: number;
  bySubject: SubjectBreakdown[];
}

function normalise(value: string): string {
  return value.trim().replace(/\s+/g, "");
}

function isCorrect(question: Question, answer: string | null): boolean {
  if (answer === null || normalise(answer) === "") return false;
  if (question.bonus) return true;
  if (question.acceptsNonNegativeInteger) return /^\d+(?:\.0+)?$/.test(normalise(answer));

  const given = normalise(answer);
  return [question.correctAnswer, ...(question.acceptedAnswers ?? [])].some((answer) => {
    const expected = normalise(answer);
    if (!expected) return false;
    if (given === expected) return true;
    return question.type === "numerical" && Number.isFinite(Number(given)) &&
      Number.isFinite(Number(expected)) && Number(given) === Number(expected);
  });
}

/** Shared by Clean Re-Attempt Mode so both paths grade identically. */
export function isCorrectAnswer(
  question: Question,
  answer: string | null,
): boolean {
  return isCorrect(question, answer);
}

export function evaluate(paper: Paper, session: TestSession): TestResult {
  const counted = countedQuestionIds(paper, session);
  const maxCounts = new Map<string, number>();
  const maxBySubject = new Map<Subject, number>();
  const results: QuestionResult[] = paper.questions.map((question) => {
    const answer = session.answers[question.id] ?? null;
    const answered = hasAnswer(session, question.id);
    const attempted = answered && counted.has(question.id);
    const correct = attempted && (Boolean(question.bonus) || isCorrect(question, answer));
    const section = sectionForQuestion(question, paper.sections);
    const marking = sectionMarking(section, paper.marking);
    const limit = validAttemptLimit(section?.attemptLimit);
    const count = section ? maxCounts.get(section.id) ?? 0 : 0;
    if (limit === undefined || count < limit) {
      maxBySubject.set(question.subject, (maxBySubject.get(question.subject) ?? 0) + marking.correct);
      if (section) maxCounts.set(section.id, count + 1);
    }

    return {
      question,
      answer,
      verdict: !attempted ? "unattempted" : correct ? "correct" : "incorrect",
      marks: question.bonus ? marking.correct : !attempted ? marking.unattempted : correct ? marking.correct : marking.incorrect,
      ...(answered && !attempted ? { excludedByLimit: true } : {}),
      timeSpentSeconds: session.timeSpent[question.id] ?? 0,
      marked: Boolean(session.marked[question.id]),
    };
  });

  const bySubject = SUBJECTS.map<SubjectBreakdown>((subject) => {
    const rows = results.filter((row) => row.question.subject === subject);
    const correct = rows.filter((row) => row.verdict === "correct").length;
    const incorrect = rows.filter((row) => row.verdict === "incorrect").length;
    const attempted = correct + incorrect;
    return {
      subject,
      total: rows.length,
      attempted,
      correct,
      incorrect,
      unattempted: rows.length - attempted,
      score: rows.reduce((sum, row) => sum + row.marks, 0),
      maxScore: maxBySubject.get(subject) ?? 0,
      timeSeconds: rows.reduce((sum, row) => sum + row.timeSpentSeconds, 0),
    };
  });

  const correct = results.filter((row) => row.verdict === "correct").length;
  const incorrect = results.filter((row) => row.verdict === "incorrect").length;
  const attempted = correct + incorrect;

  return {
    results,
    totalScore: results.reduce((sum, row) => sum + row.marks, 0),
    maxScore: [...maxBySubject.values()].reduce((sum, value) => sum + value, 0),
    attempted,
    correct,
    incorrect,
    unattempted: results.length - attempted,
    accuracy: attempted === 0 ? 0 : Math.round((correct / attempted) * 100),
    timeSeconds: results.reduce((sum, row) => sum + row.timeSpentSeconds, 0),
    bySubject,
  };
}

/**
 * The three score views every result screen shows (REQ-6.2): positive marks,
 * lost marks as a magnitude (always `>= 0`) and the net marks.
 */
export interface ScoreSplit {
  positiveScore: number;
  marksLost: number;
  netScore: number;
}

/** Sums `+4` rows and `-1` rows separately; net is their difference. */
export function splitScore(result: TestResult): ScoreSplit {
  let positiveScore = 0;
  let marksLost = 0;

  for (const row of result.results) {
    if (row.marks > 0) positiveScore += row.marks;
    else if (row.marks < 0) marksLost -= row.marks;
  }

  return { positiveScore, marksLost, netScore: positiveScore - marksLost };
}

/** `positiveScore - marksLost === totalScore` by construction, always. */
export function scoreIdentityHolds(result: TestResult): boolean {
  const split = splitScore(result);
  return split.netScore === result.totalScore;
}

/** A question is "fast" if it was solved in under 90 seconds. */
export const FAST_SECONDS = 90;

export type TimeBucket =
  | "fastRight"
  | "slowRight"
  | "fastWrong"
  | "slowWrong"
  | "unattempted";

export function timeBucket(row: QuestionResult, fastSeconds = FAST_SECONDS): TimeBucket {
  if (row.verdict === "unattempted") return "unattempted";
  const fast = row.timeSpentSeconds <= fastSeconds;
  if (row.verdict === "correct") return fast ? "fastRight" : "slowRight";
  return fast ? "fastWrong" : "slowWrong";
}
