import { beforeEach, describe, expect, it } from "vitest";
import {
  OFFICIAL_2026_SHIFT_MATRICES,
  P99_CACHE_KEY,
  benchmarkFromPayload,
  benchmarkFromRow,
  clampP99,
  estimateShiftPercentile,
  getCachedBenchmark,
  getOfficialShiftBands,
  getOfficialShiftBenchmark,
  normalizeCachedBenchmark,
  normalizeShiftKey,
  saveCachedBenchmark,
  type ShiftBenchmark,
} from "./benchmarks";

/**
 * Task 2.15 — 99%ile bounds (REQ-5.4). A 300-mark paper keeps the literal
 * [100, 280] band; every other paper scales the same band proportionally, so a
 * 100-mark custom PDF clamps 60 cleanly instead of being rejected as "below 100".
 */
describe("clampP99 — literal band for 300 marks, proportional otherwise", () => {
  it("keeps [100, 280] for a 300-mark paper", () => {
    expect(clampP99(320, 300)).toBeNull();
    expect(clampP99(99, 300)).toBeNull();
    expect(clampP99(100, 300)).toBe(100);
    expect(clampP99(280, 300)).toBe(280);
    expect(clampP99(175, 300)).toBe(175);
  });

  it("scales the band proportionally for other papers", () => {
    // low = max(1, round(0.33 * max)), high = min(max, round(0.94 * max))
    expect(clampP99(60, 100)).toBe(60);
    expect(clampP99(30, 100)).toBeNull();
    expect(clampP99(95, 100)).toBeNull();
    expect(clampP99(33, 100)).toBe(33);
    expect(clampP99(94, 100)).toBe(94);

    expect(clampP99(40, 120)).toBe(40);
    expect(clampP99(113, 180)).toBe(113);
    expect(clampP99(235, 250)).toBe(235);
  });

  it("accepts the 0.63 × maxScore default estimate for every paper size", () => {
    for (const maxScore of [100, 120, 180, 250, 300]) {
      const estimate = Math.round(0.63 * maxScore);
      expect(clampP99(estimate, maxScore)).toBe(estimate);
    }
  });

  it("rejects non-finite scores and a non-positive max", () => {
    expect(clampP99(Number.NaN, 300)).toBeNull();
    expect(clampP99(Infinity, 300)).toBeNull();
    expect(clampP99(0, 0)).toBeNull();
  });
});

describe("benchmarkFromPayload — trust only an in-band score", () => {
  it("throws on a missing or zero p99", () => {
    expect(() => benchmarkFromPayload({ p99Score: 0 }, 300, "shift")).toThrow();
    expect(() => benchmarkFromPayload({}, 300, "shift")).toThrow();
    expect(() =>
      benchmarkFromPayload({ p99Score: 320 }, 300, "shift"),
    ).toThrow();
  });

  it("nulls an inverted p95 and trims the source title", () => {
    const benchmark = benchmarkFromPayload(
      {
        p99Score: 200,
        p95Score: 250,
        p90Score: 180,
        sourceTitle: "  Gemini Search  ",
        sourceUrl: "  https://example.com  ",
        isEstimated: false,
        cached: true,
      },
      300,
      "shift",
    );

    expect(benchmark).toEqual({
      shiftKey: "shift",
      p99Score: 200,
      p95Score: null,
      p90Score: 180,
      sourceTitle: "Gemini Search",
      sourceUrl: "https://example.com",
      isEstimated: false,
      cached: true,
    });
  });

  it("clamps an out-of-band cached row through `benchmarkFromRow`", () => {
    const row = { p99_score: 320, p95_score: 260, p90_score: null };

    expect(benchmarkFromRow(row, 300, "shift")).toBeNull();
    expect(
      benchmarkFromRow({ ...row, p99_score: 250 }, 300, "shift")?.p99Score,
    ).toBe(250);
    expect(benchmarkFromRow({ p99_score: 60 }, 100, "shift")?.p99Score).toBe(
      60,
    );
  });

  it("normalizes a cached entry and drops a corrupt one", () => {
    expect(
      normalizeCachedBenchmark(
        {
          p99Score: 189,
          p95Score: 210,
          p90Score: 160,
          sourceTitle: "  NTA  ",
          isEstimated: 1,
        },
        "shift",
      ),
    ).toEqual({
      shiftKey: "shift",
      p99Score: 189,
      p95Score: null,
      p90Score: 160,
      sourceTitle: "NTA",
      sourceUrl: null,
      isEstimated: true,
      cached: true,
    });

    expect(normalizeCachedBenchmark(null, "shift")).toBeNull();
    expect(normalizeCachedBenchmark({ p99Score: "nope" }, "shift")).toBeNull();
    expect(
      normalizeCachedBenchmark({ p99Score: Number.NaN }, "shift"),
    ).toBeNull();
  });
});

describe("normalizeShiftKey — stable paper title → shift key", () => {
  it("recognises the day-month-shift pattern", () => {
    expect(normalizeShiftKey("JEE Main 2026 January 24th Shift 2")).toBe(
      "jee-main-2026-01-24-shift-2",
    );
    expect(normalizeShiftKey("JEE Main 2026 - 2nd April Shift 1")).toBe(
      "jee-main-2026-04-02-shift-1",
    );
  });
});

/**
 * Task 2.19 — verified JEE Main 2026 shift matrices. `p99`/`p95`/`p90` are the
 * 99 / 95 / 90 rows of the official-style table.
 */
describe("official 2026 shift matrix — instant verified benchmarks", () => {
  const expected: Record<string, [number, number, number]> = {
    "jee-main-2026-01-21-shift-1": [158, 100, 74],
    "jee-main-2026-01-21-shift-2": [174, 121, 91],
    "jee-main-2026-01-22-shift-1": [186, 129, 97],
    "jee-main-2026-01-22-shift-2": [154, 97, 70],
    "jee-main-2026-01-23-shift-1": [166, 108, 78],
    "jee-main-2026-01-23-shift-2": [158, 100, 72],
    "jee-main-2026-01-24-shift-1": [174, 115, 87],
    "jee-main-2026-01-24-shift-2": [178, 119, 89],
    "jee-main-2026-01-28-shift-1": [188, 125, 94],
    "jee-main-2026-01-28-shift-2": [180, 119, 91],
    "jee-main-2026-04-02-shift-1": [175, 125, 95],
    "jee-main-2026-04-02-shift-2": [165, 118, 91],
    "jee-main-2026-04-04-shift-1": [175, 130, 98],
    "jee-main-2026-04-04-shift-2": [174, 124, 95],
    "jee-main-2026-04-05-shift-1": [190, 137, 103],
    "jee-main-2026-04-05-shift-2": [175, 125, 95],
    "jee-main-2026-04-06-shift-1": [160, 105, 80],
    "jee-main-2026-04-06-shift-2": [183, 131, 99],
  };

  it("has all 18 shifts and resolves exact p99/p95/p90", () => {
    expect(Object.keys(OFFICIAL_2026_SHIFT_MATRICES)).toHaveLength(18);

    for (const [key, [p99, p95, p90]] of Object.entries(expected)) {
      const benchmark = getOfficialShiftBenchmark(key);
      expect(benchmark, key).not.toBeNull();
      expect(benchmark?.p99Score, key).toBe(p99);
      expect(benchmark?.p95Score, key).toBe(p95);
      expect(benchmark?.p90Score, key).toBe(p90);
      expect(benchmark?.isEstimated).toBe(false);
      expect(benchmark?.sourceTitle).toBe("JEE Main 2026 Shift Matrix");
    }
  });

  it("normalizes titles and ignores custom papers", () => {
    expect(
      getOfficialShiftBenchmark("JEE Main 2026 - 2nd April Shift 1")?.p99Score,
    ).toBe(175);
    expect(
      getOfficialShiftBenchmark("JEE Main 2026 January 24th Shift 2")?.p99Score,
    ).toBe(178);
    expect(getOfficialShiftBenchmark("JEE Main 2025 - 2nd April Shift 1")).toBeNull();
    expect(getOfficialShiftBenchmark("jee-main-2026-04-02-shift-1", 100)).toBeNull();
    expect(getOfficialShiftBands("jee-main-2026-04-02-shift-1", 100)).toBeNull();
  });

  it("serves the official row before the local cache", () => {
    localStorage.clear();
    expect(getCachedBenchmark("jee-main-2026-04-05-shift-1")?.p99Score).toBe(190);
    expect(getCachedBenchmark("jee-main-2026-04-05-shift-1", 100)).toBeNull();
  });
});

describe("estimateShiftPercentile — exact, monotonic interpolation", () => {
  it("returns the exact band percentile", () => {
    expect(estimateShiftPercentile(175, "jee-main-2026-04-02-shift-1")).toBe(99);
    expect(estimateShiftPercentile(186, "jee-main-2026-01-22-shift-1")).toBe(99);
    expect(estimateShiftPercentile(95, "jee-main-2026-04-02-shift-1")).toBe(90);
    expect(estimateShiftPercentile(132, "jee-main-2026-04-02-shift-1")).toBe(96.5);
    expect(estimateShiftPercentile(133, "jee-main-2026-04-02-shift-1")).toBe(96.6);
  });

  it("never jumps backward across the April 4 flat/inverted rows", () => {
    const key = "jee-main-2026-04-04-shift-1";
    expect(estimateShiftPercentile(130, key)).toBe(96);
    expect(estimateShiftPercentile(130.5, key)).toBe(96.05);
    expect(estimateShiftPercentile(131, key)).toBe(96.1);

    const scores = [230, 200, 175, 164, 153, 146, 140, 135, 131, 130.5, 130, 129, 121, 114, 108, 103, 98, 90];
    const percentiles = scores.map(
      (score) => estimateShiftPercentile(score, key) ?? -1,
    );
    for (let index = 1; index < percentiles.length; index += 1) {
      expect(percentiles[index]).toBeLessThanOrEqual(percentiles[index - 1]);
    }
  });

  it("extrapolates below 90 and above 99.9, and returns null when unknown", () => {
    expect(
      estimateShiftPercentile(47.5, "jee-main-2026-04-02-shift-1"),
    ).toBe(45);
    expect(
      estimateShiftPercentile(240, "jee-main-2026-04-02-shift-1"),
    ).toBe(99.91);
    expect(estimateShiftPercentile(175, "JEE Main 2025 - 2nd April Shift 1")).toBeNull();
    expect(estimateShiftPercentile(175, "jee-main-2026-04-02-shift-1", 100)).toBeNull();
    expect(estimateShiftPercentile(Number.NaN, "jee-main-2026-04-02-shift-1")).toBeNull();
  });
});

describe("benchmark cache — local round-trip", () => {
  const benchmark: ShiftBenchmark = {
    // A non-2026 key, so the official matrix does not shadow the cache row.
    shiftKey: "jee-main-2025-01-24-shift-2",
    p99Score: 189,
    p95Score: null,
    p90Score: null,
    sourceTitle: null,
    sourceUrl: null,
    isEstimated: true,
    cached: false,
  };

  beforeEach(() => {
    localStorage.clear();
  });

  it("round-trips a saved benchmark as cached", () => {
    saveCachedBenchmark(benchmark);

    expect(getCachedBenchmark(benchmark.shiftKey)).toEqual({
      ...benchmark,
      cached: true,
    });
    expect(getCachedBenchmark("missing")).toBeNull();
  });

  it("ignores a corrupt cache entry", () => {
    localStorage.setItem(P99_CACHE_KEY, "{not json");

    expect(getCachedBenchmark(benchmark.shiftKey)).toBeNull();
  });
});
