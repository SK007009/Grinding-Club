import { describe, expect, it } from "vitest";
import type { Paper, Question, Subject } from "../types";
import {
  QUESTION_MARKING,
  evaluate,
  scoreIdentityHolds,
  splitScore,
} from "./scoring";
import { createSession, type TestSession } from "./session";

/**
 * Baseline harness test. It pins the NTA marking contract that every other
 * feature (analysis, mistakes hub, re-attempt) depends on:
 *   +4 correct, -1 incorrect, 0 unattempted, never NaN.
 */

function mcq(
  id: string,
  correctAnswer: string,
  subject: Subject = "Physics",
): Question {
  return {
    id,
    subject,
    type: "single",
    chapter: "Kinematics",
    difficulty: "Medium",
    question: "Pick the correct option.",
    options: [
      { id: "A", text: "1" },
      { id: "B", text: "2" },
      { id: "C", text: "3" },
      { id: "D", text: "4" },
    ],
    correctAnswer,
    solution: "",
  };
}

function numerical(
  id: string,
  correctAnswer: string,
  subject: Subject = "Mathematics",
): Question {
  return {
    id,
    subject,
    type: "numerical",
    chapter: "Integers",
    difficulty: "Medium",
    question: "Enter the integer answer.",
    correctAnswer,
    solution: "",
  };
}

function makePaper(questions: Question[]): Paper {
  return {
    paperId: "jee-main-test-paper",
    title: "JEE Main Test Paper",
    durationMinutes: 180,
    marking: { correct: 4, incorrect: -1, unattempted: 0 },
    questions,
  };
}

function sessionFor(
  paper: Paper,
  answers: Record<string, string | null>,
): TestSession {
  const session = createSession(paper);
  return { ...session, answers };
}

/** Positive (correct) marks and lost (incorrect) marks, both as magnitudes. */
function splitMarks(paper: Paper, session: TestSession) {
  const result = evaluate(paper, session);
  const positiveScore = result.results
    .filter((row) => row.marks > 0)
    .reduce((sum, row) => sum + row.marks, 0);
  const marksLost = result.results
    .filter((row) => row.marks < 0)
    .reduce((sum, row) => sum - row.marks, 0);

  return { result, positiveScore, marksLost };
}

describe("QUESTION_MARKING", () => {
  it("uses the exact NTA +4 / -1 pattern for both question types", () => {
    expect(QUESTION_MARKING.single).toEqual({ correct: 4, incorrect: -1 });
    expect(QUESTION_MARKING.numerical).toEqual({ correct: 4, incorrect: -1 });
  });
});

describe("evaluate — exact +4 / -1 / 0 marking", () => {
  it("scores MCQ correct +4, incorrect -1, unattempted 0", () => {
    const paper = makePaper([mcq("q1", "B"), mcq("q2", "B"), mcq("q3", "B")]);

    const result = evaluate(paper, sessionFor(paper, { q1: "B", q2: "C" }));

    expect(result.results.map((row) => row.marks)).toEqual([4, -1, 0]);
    expect(result.results.map((row) => row.verdict)).toEqual([
      "correct",
      "incorrect",
      "unattempted",
    ]);
    expect(result.totalScore).toBe(3); // 4 - 1 + 0
    expect(result.correct).toBe(1);
    expect(result.incorrect).toBe(1);
    expect(result.unattempted).toBe(1);
  });

  it("scores Numerical correct +4, incorrect -1, unattempted 0", () => {
    const paper = makePaper([
      numerical("n1", "12"),
      numerical("n2", "12"),
      numerical("n3", "12"),
    ]);

    const result = evaluate(
      paper,
      // Numeric equivalence: "12.0" must count as the answer "12".
      sessionFor(paper, { n1: "12.0", n2: "13" }),
    );

    expect(result.results.map((row) => row.marks)).toEqual([4, -1, 0]);
    expect(result.results.map((row) => row.verdict)).toEqual([
      "correct",
      "incorrect",
      "unattempted",
    ]);
    expect(result.totalScore).toBe(3);
  });

  it("treats a whitespace-only answer as unattempted, not wrong", () => {
    const paper = makePaper([mcq("q1", "A")]);

    const result = evaluate(paper, sessionFor(paper, { q1: "   " }));

    expect(result.results[0].verdict).toBe("unattempted");
    expect(result.results[0].marks).toBe(0);
    expect(result.totalScore).toBe(0);
  });
});

describe("evaluate — zero-attempt paper", () => {
  it("returns 0 score and 0 accuracy without NaN", () => {
    const paper = makePaper([
      mcq("q1", "A"),
      mcq("q2", "B"),
      numerical("q3", "7"),
    ]);

    const result = evaluate(paper, sessionFor(paper, {}));

    expect(result.totalScore).toBe(0);
    expect(result.accuracy).toBe(0);
    expect(Number.isNaN(result.accuracy)).toBe(false);
    expect(result.attempted).toBe(0);
    expect(result.correct).toBe(0);
    expect(result.incorrect).toBe(0);
    expect(result.unattempted).toBe(3);
    expect(result.maxScore).toBe(12); // 3 × 4, independent of attempts
  });

  it("handles an empty paper without NaN", () => {
    const paper = makePaper([]);

    const result = evaluate(paper, sessionFor(paper, {}));

    expect(result.totalScore).toBe(0);
    expect(result.maxScore).toBe(0);
    expect(result.accuracy).toBe(0);
    expect(Number.isNaN(result.accuracy)).toBe(false);
  });
});

describe("evaluate — score identity", () => {
  it("keeps positiveScore - marksLost === totalScore on mixed responses", () => {
    const paper = makePaper([
      mcq("q1", "B"),
      mcq("q2", "B"),
      mcq("q3", "B"),
      numerical("q4", "40"),
      numerical("q5", "40"),
      numerical("q6", "40"),
    ]);

    const session = sessionFor(paper, {
      q1: "B", // correct  +4
      q2: "C", // incorrect -1
      q3: null, // unattempted 0
      q4: "40", // correct  +4
      q5: "41", // incorrect -1
      q6: "", // unattempted 0
    });
    const { result, positiveScore, marksLost } = splitMarks(paper, session);

    expect(positiveScore).toBe(8);
    expect(marksLost).toBe(2);
    expect(result.totalScore).toBe(6);
    expect(positiveScore - marksLost).toBe(result.totalScore);
    expect(result.correct).toBe(2);
    expect(result.incorrect).toBe(2);
    expect(result.unattempted).toBe(2);
    expect(result.accuracy).toBe(50); // 2 of 4 attempted
  });

  it("keeps the identity for an all-correct and an all-wrong paper", () => {
    const allCorrect = makePaper([mcq("a1", "A"), mcq("a2", "B")]);
    const correctRun = splitMarks(
      allCorrect,
      sessionFor(allCorrect, { a1: "A", a2: "B" }),
    );
    expect(correctRun.result.totalScore).toBe(8);
    expect(correctRun.positiveScore - correctRun.marksLost).toBe(8);

    const allWrong = makePaper([mcq("b1", "A"), mcq("b2", "B")]);
    const wrongRun = splitMarks(
      allWrong,
      sessionFor(allWrong, { b1: "B", b2: "C" }),
    );
    expect(wrongRun.result.totalScore).toBe(-2);
    expect(wrongRun.positiveScore - wrongRun.marksLost).toBe(-2);
  });
});

describe("splitScore — production positive / lost / net split", () => {
  function mixedResult() {
    const paper = makePaper([
      mcq("q1", "B"),
      mcq("q2", "B"),
      mcq("q3", "B"),
      numerical("q4", "40"),
      numerical("q5", "40"),
      numerical("q6", "40"),
    ]);

    return evaluate(
      paper,
      sessionFor(paper, {
        q1: "B", // correct    +4
        q2: "C", // incorrect  -1
        q3: null, // unattempted 0
        q4: "40", // correct    +4
        q5: "41", // incorrect  -1
        q6: "", // unattempted 0
      }),
    );
  }

  it("splits a mixed paper into 8 positive / 2 lost / 6 net", () => {
    const split = splitScore(mixedResult());

    expect(split.positiveScore).toBe(8);
    expect(split.marksLost).toBe(2);
    expect(split.netScore).toBe(6);
    expect(scoreIdentityHolds(mixedResult())).toBe(true);
  });

  it("holds for an all-correct and an all-wrong paper", () => {
    const allCorrect = makePaper([mcq("a1", "A"), mcq("a2", "B")]);
    const correctResult = evaluate(
      allCorrect,
      sessionFor(allCorrect, { a1: "A", a2: "B" }),
    );

    expect(splitScore(correctResult)).toEqual({
      positiveScore: 8,
      marksLost: 0,
      netScore: 8,
    });
    expect(scoreIdentityHolds(correctResult)).toBe(true);

    const allWrong = makePaper([mcq("b1", "A"), mcq("b2", "B")]);
    const wrongResult = evaluate(
      allWrong,
      sessionFor(allWrong, { b1: "B", b2: "C" }),
    );

    expect(splitScore(wrongResult)).toEqual({
      positiveScore: 0,
      marksLost: 2,
      netScore: -2,
    });
    expect(scoreIdentityHolds(wrongResult)).toBe(true);
  });

  it("returns 0/0/0 for a zero-attempt paper and still holds", () => {
    const paper = makePaper([mcq("q1", "A"), numerical("q2", "7")]);
    const result = evaluate(paper, sessionFor(paper, {}));

    expect(splitScore(result)).toEqual({
      positiveScore: 0,
      marksLost: 0,
      netScore: 0,
    });
    expect(scoreIdentityHolds(result)).toBe(true);
  });
});
