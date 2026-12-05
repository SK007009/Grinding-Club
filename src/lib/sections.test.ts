import { describe, expect, it } from "vitest";
import type { Question } from "../types";
import { globalQuestionNumbers } from "./sections";

/**
 * Task 1.13 — one global 1..N number per question id (REQ-4.7). Hosted PYQ
 * papers already carry authored `questionNumber` values; bundled/custom PDFs
 * and `samplePyq.json` fall back to the section-ordered position.
 */

function question(id: string, questionNumber?: number): Question {
  return {
    id,
    subject: "Physics",
    type: "single",
    chapter: "Kinematics",
    difficulty: "Easy",
    ...(questionNumber === undefined ? {} : { questionNumber }),
    question: `Statement ${id}`,
    options: [
      { id: "A", text: "1" },
      { id: "B", text: "2" },
    ],
    correctAnswer: "A",
    solution: "",
  };
}

describe("globalQuestionNumbers — authored numbers win, position is the fallback", () => {
  it("prefers the authored questionNumber", () => {
    const numbers = globalQuestionNumbers([
      question("a", 21),
      question("b", 22),
      question("c", 23),
    ]);

    expect([...numbers.entries()]).toEqual([
      ["a", 21],
      ["b", 22],
      ["c", 23],
    ]);
  });

  it("numbers from 1..N for papers without authored numbers", () => {
    const numbers = globalQuestionNumbers([
      question("a"),
      question("b"),
      question("c"),
    ]);

    expect([...numbers.entries()]).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
  });

  it("keeps a single entry per question id", () => {
    const numbers = globalQuestionNumbers([
      question("a", 21),
      question("b"),
      question("c", 40),
    ]);

    expect(numbers.size).toBe(3);
    expect(numbers.get("b")).toBe(2);
    expect(numbers.get("c")).toBe(40);
  });

  it("returns an empty map for an empty paper", () => {
    expect(globalQuestionNumbers([]).size).toBe(0);
  });
});
