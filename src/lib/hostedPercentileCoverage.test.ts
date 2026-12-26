import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HOSTED_BANK } from "./hostedBank";
import { mapHostedPaper, type HostedPaperJson } from "./hostedPapers";
import { createSession } from "./session";
import { evaluate } from "./scoring";
import { estimateShiftPercentile, getOfficialShiftBands } from "./benchmarks";

describe("hosted JEE Main percentile coverage", () => {
  it("matches each available paper and keeps estimates monotonic", () => {
    const entries = HOSTED_BANK;
    const missing: string[] = [];
    for (const entry of entries) {
      const raw = JSON.parse(readFileSync(`public${entry.questionPath}`, "utf8")) as HostedPaperJson;
      const paper = mapHostedPaper(raw, entry.paperId);
      const maxScore = evaluate(paper, createSession(paper)).maxScore;
      expect(maxScore, entry.paperId).toBe(300);
      const bands = getOfficialShiftBands(paper.title, maxScore);
      expect(bands, entry.paperId).toEqual(getOfficialShiftBands(entry.paperId, maxScore));
      if (!bands) {
        missing.push(entry.paperId);
        continue;
      }
      let previous = -1;
      for (let score = 0; score <= maxScore; score++) {
        const percentile = estimateShiftPercentile(score, paper.title, maxScore);
        expect(percentile, `${entry.paperId}: ${score}`).not.toBeNull();
        expect(percentile!, `${entry.paperId}: ${score}`).toBeGreaterThanOrEqual(previous);
        expect(percentile!, `${entry.paperId}: ${score}`).toBeLessThanOrEqual(100);
        previous = percentile!;
      }
    }
    expect(missing.sort()).toEqual([
      "jee-main-2022-06-30-shift-1",
      "jee-main-2022-07-30-shift-2",
      "jee-main-2026-04-08-shift-2",
    ]);
  });
});
