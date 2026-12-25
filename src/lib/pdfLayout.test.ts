import { describe, expect, it } from "vitest";
import { expandVisualCrop, mergeLayoutFragments, normalizeRegion, regionPixels } from "./pdfLayout";

describe("PDF layout regions", () => {
  it("adds padding without changing source or option regions", () => {
    const result = expandVisualCrop({ x: 200, y: 200, width: 100, height: 100 }, 1000, 1000, () => false);
    expect(result).toEqual({ rect: { x: 192, y: 192, width: 116, height: 116 }, needsReview: false });
  });

  it("extends a crop when a line crosses its lower edge", () => {
    const original = { x: 200, y: 200, width: 100, height: 100 };
    const result = expandVisualCrop(original, 1000, 1000, (rect) =>
      rect.y <= 325 && rect.y + rect.height > 300 && rect.x <= 250 && rect.x + rect.width > 250,
    );
    expect(result.rect.y + result.rect.height).toBeGreaterThan(325);
    expect(result.needsReview).toBe(true);
  });

  it("bounds expansion and flags ink reaching the page or expansion limit", () => {
    const result = expandVisualCrop({ x: 0, y: 0, width: 100, height: 100 }, 1000, 1000, () => true);
    expect(result.rect).toEqual({ x: 0, y: 0, width: 145, height: 145 });
    expect(result.needsReview).toBe(true);
  });
  it("rejects invalid boxes and maps normalized coordinates onto the source", () => {
    expect(normalizeRegion({ page: 2, box: [100, 200, 400, 800] })).toEqual({
      page: 2, box: [100, 200, 400, 800],
    });
    expect(normalizeRegion({ page: 2, box: [400, 200, 100, 800] })).toBeNull();
    expect(normalizeRegion({ page: 0, box: [0, 0, 1000, 1000] })).toBeNull();
    expect(regionPixels([100, 200, 400, 800], 1000, 2000)).toEqual({
      x: 200, y: 200, width: 600, height: 600,
    });
  });

  it("joins explicitly continued questions across batches by option label", () => {
    const result = mergeLayoutFragments([
      { qNum: 1, sourceNumber: 7, type: "mcq", statementLatex: "Question",
        options: ["one", "two", "", ""], continuesOnNextPage: true },
      { qNum: 2, sourceNumber: 7, type: "mcq", statementLatex: "",
        options: ["", "", "three", "four"], continuesPrevious: true },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].options).toEqual(["one", "two", "three", "four"]);
    expect(result[0].continuesOnNextPage).toBe(false);
  });

  it("keeps conflicting continuations visible for review", () => {
    const result = mergeLayoutFragments([
      { qNum: 1, sourceNumber: 7, type: "mcq", statementLatex: "Question",
        options: ["one"], continuesOnNextPage: true },
      { qNum: 2, sourceNumber: 8, type: "mcq", statementLatex: "Other",
        options: ["different"], continuesPrevious: true },
    ]);
    expect(result).toHaveLength(2);
    expect(result[0].needsReview).toBe(true);
    expect(result[1].needsReview).toBe(true);
  });
});
