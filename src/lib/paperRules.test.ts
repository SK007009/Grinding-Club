import { describe, expect, it } from "vitest";
import type { Paper, Question } from "../types";
import { buildSections } from "./sections";
import { evaluate } from "./scoring";
import { createSession } from "./session";
import { canAnswerQuestion } from "./paperRules";
import { mapHostedPaper, type HostedPaperJson } from "./hostedPapers";

const questions: Question[] = Array.from({ length: 3 }, (_, i) => ({
  id: `q${i}`, subject: "Physics", type: "numerical", chapter: "Test",
  difficulty: "Easy", question: "Test", correctAnswer: "1", solution: "",
}));
const paper: Paper = {
  paperId: "rules", title: "Rules", durationMinutes: 180,
  marking: { correct: 4, incorrect: -1, unattempted: 0 }, questions,
  sections: [{ id: "p-b", subject: "Physics", part: "B", label: "Physics B",
    type: "numerical", questionCount: 3, attemptLimit: 2,
    marking: { correct: 3, incorrect: -2, unattempted: 0 } }],
};

describe("paper-specific rules", () => {
  it("grades multiple accepted answers and awards dropped-question credit", () => {
    const special: Paper = { ...paper, sections: undefined, questions: [
      { ...questions[0], acceptedAnswers: ["2"] },
      { ...questions[1], bonus: true },
      questions[2],
    ] };
    const session = createSession(special);
    session.answers = { q0: "2" };
    const result = evaluate(special, session);
    expect(result.totalScore).toBe(8);
    expect(result.attempted).toBe(1);
    expect(result.results[1].verdict).toBe("unattempted");
  });
  it("accepts only non-negative integers when the final key specifies them", () => {
    const special: Paper = { ...paper, sections: undefined,
      questions: [{ ...questions[0], acceptsNonNegativeInteger: true }] };
    for (const [answer, score] of [["0", 4], ["12", 4], ["-1", -1], ["1.5", -1]] as const) {
      const session = createSession(special);
      session.answers = { q0: answer };
      expect(evaluate(special, session).totalScore).toBe(score);
    }
  });
  it("applies the 2024 optional numerical pattern to a 90-question paper", () => {
    const rows = ["Physics", "Chemistry", "Mathematics"].flatMap((subject) =>
      Array.from({ length: 30 }, (_, i) => ({
        id: `${subject}-${i}`, questionNumber: i + 1, subject,
        section: i < 20 ? "Section A" : "Section B",
        type: i < 20 ? "mcq" : "numerical", statement: "Test",
        options: null, correctAnswer: "1", hasDiagram: false, diagramRef: null,
      })),
    );
    const raw = { id: "2024", title: "JEE Main", exam: "JEE Main", year: 2024,
      durationMinutes: 180, questions: rows } as HostedPaperJson;
    const mapped = mapHostedPaper(raw);
    expect(mapped.sections?.filter((s) => s.type === "numerical").map((s) => s.attemptLimit))
      .toEqual([5, 5, 5]);
    expect(evaluate(mapped, createSession(mapped)).maxScore).toBe(300);
    const prior = mapHostedPaper({ ...raw, year: 2021 });
    expect(prior.sections?.find((s) => s.type === "numerical")?.marking?.incorrect).toBe(0);
  });
  it("limits section marks and uses authored marking", () => {
    expect(buildSections(questions, paper.sections, paper.marking)[0].maxMarks).toBe(6);
    const session = createSession(paper);
    session.answers = { q0: "1", q1: "2" };
    const result = evaluate(paper, session);
    expect(result.totalScore).toBe(1);
    expect(result.maxScore).toBe(6);
    expect(result.bySubject.find((s) => s.subject === "Physics")?.maxScore).toBe(6);
  });

  it("allows editing existing answers and clearing them at the limit", () => {
    const session = createSession(paper);
    session.answers = { q0: "1", q1: "2" };
    expect(canAnswerQuestion(paper, session, "q2", "1")).toBe(false);
    expect(canAnswerQuestion(paper, session, "q0", "2")).toBe(true);
    expect(canAnswerQuestion(paper, session, "q0", null)).toBe(true);
  });
});
