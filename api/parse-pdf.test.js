import { describe, expect, it } from "vitest";
import { normaliseQuestions, readImages, resolvePdfQuota } from "./parse-pdf.js";

it("enforces effective PDF tier limits and expiration", () => {
  const now = Date.parse("2028-01-01T00:00:00Z");
  const future = "2028-02-01T00:00:00Z";
  const past = "2027-12-01T00:00:00Z";
  expect(resolvePdfQuota({ plan_tier: "pro", trial_ends_at: future, pdf_parses_used: 10 }, now)).toMatchObject({ tier: "pro", limit: 10, allowed: false });
  expect(resolvePdfQuota({ plan_tier: "pro", trial_ends_at: past, pdf_parses_used: 3 }, now)).toMatchObject({ tier: "starter", limit: 3, allowed: false });
  expect(resolvePdfQuota({ plan_tier: "pro_plus", plan_expires_at: future, pdf_parses_used: 29 }, now)).toMatchObject({ tier: "pro_plus", limit: 30, allowed: true });
  expect(resolvePdfQuota({ plan_tier: "ultra", plan_expires_at: past, pdf_parses_used: 3 }, now)).toMatchObject({ tier: "starter", allowed: false });
  expect(resolvePdfQuota({ plan_tier: "ultra", plan_expires_at: null, pdf_parses_used: 100 }, now)).toMatchObject({ tier: "ultra", allowed: true });
});

it("grants free Pro quota until the India deadline", () => {
  expect(resolvePdfQuota({ plan_tier: "free", pdf_parses_used: 3 }, Date.parse("2027-02-16T18:29:59Z"))).toMatchObject({ tier: "pro", limit: 10, allowed: true });
  expect(resolvePdfQuota({ plan_tier: "free", pdf_parses_used: 3 }, Date.parse("2027-02-16T18:30:00Z"))).toMatchObject({ tier: "starter", limit: 3, allowed: false });
});

it("rejects an oversized page before trying to decode it", () => {
  expect(() => readImages({ images: [{ page: 1, data: "a".repeat(4_000_001) }] }))
    .toThrow(/too large/i);
});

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
