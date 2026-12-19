import { describe, expect, it } from "vitest";
import { normaliseQuestions } from "./parse-pdf.js";

describe("PDF model response normalization", () => {
  it("keeps partial options and flags a conflicting numerical classification", () => {
    const [question] = normaliseQuestions({ questions: [{
      statementLatex: "Choose", type: "numerical", options: ["one", "two"],
      sourceRegions: [{ page: 1, box: [10, 20, 300, 450] }],
    }] });
    expect(question.type).toBe("mcq");
    expect(question.options).toEqual(["one", "two", "", ""]);
    expect(question.needsReview).toBe(true);
    expect(question.sourceRegions).toHaveLength(1);
  });

  it("retains an option-only continuation", () => {
    const [fragment] = normaliseQuestions([{
      statementLatex: "", type: "mcq", options: ["", "", "three", "four"],
      continuesPrevious: true, sourceNumber: 7,
    }]);
    expect(fragment.continuesPrevious).toBe(true);
    expect(fragment.options).toEqual(["", "", "three", "four"]);
  });
});
