import { beforeEach, describe, expect, it } from "vitest";
import {
  OFFICIAL_2021_SHIFT_MATRICES,
  OFFICIAL_2022_SHIFT_MATRICES,
  OFFICIAL_2024_APR_SHIFT_MATRICES,
  OFFICIAL_2024_JAN_SHIFT_MATRICES,
  OFFICIAL_2025_APR_SHIFT_MATRICES,
  OFFICIAL_2025_JAN_SHIFT_MATRICES,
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
    expect(getOfficialShiftBenchmark("JEE Main 2023 - 5 April Shift 1")).toBeNull();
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
    expect(estimateShiftPercentile(175, "JEE Main 2023 - 5 April Shift 1")).toBeNull();
    expect(estimateShiftPercentile(175, "jee-main-2026-04-02-shift-1", 100)).toBeNull();
    expect(estimateShiftPercentile(Number.NaN, "jee-main-2026-04-02-shift-1")).toBeNull();
  });
});

describe("estimateShiftPercentile — JEE Main 2022 June table", () => {
  it("has all 12 June shifts and resolves exact band scores", () => {
    expect(Object.keys(OFFICIAL_2022_SHIFT_MATRICES)).toHaveLength(12);
    expect(estimateShiftPercentile(248, "jee-main-2022-06-24-shift-1")).toBe(99.9);
    expect(estimateShiftPercentile(194, "jee-main-2022-06-24-shift-1")).toBe(99.5);
    expect(estimateShiftPercentile(145, "jee-main-2022-06-24-shift-1")).toBe(98);
    expect(estimateShiftPercentile(100, "jee-main-2022-06-24-shift-1")).toBe(95);
    expect(estimateShiftPercentile(81, "jee-main-2022-06-24-shift-1")).toBe(92);
  });

  it("matches paper titles and interpolates between rows", () => {
    expect(estimateShiftPercentile(105, "JEE Main 2022 - 27 June Shift 2")).toBe(92);
    expect(estimateShiftPercentile(163.5, "jee-main-2022-06-24-shift-1")).toBe(98.75);
    expect(estimateShiftPercentile(33.5, "jee-main-2022-06-24-shift-1")).toBe(45);
    expect(estimateShiftPercentile(300, "jee-main-2022-06-24-shift-1")).toBe(99.99);
  });

  it("resolves the 2022 shift benchmark and bands", () => {
    const benchmark = getOfficialShiftBenchmark("JEE Main 2022 - 24 June Shift 1");
    expect(benchmark?.p99Score).toBe(172);
    expect(benchmark?.p95Score).toBe(100);
    expect(benchmark?.p90Score).toBe(67);
    expect(benchmark?.sourceTitle).toBe("JEE Main 2022 June Shift Matrix");
    expect(getOfficialShiftBands("jee-main-2022-06-29-shift-2")?.map((band) => band.marks))
      .toEqual([255, 205, 190, 174, 160, 151, 143, 138, 128, 121, 117, 109, 99, 92, 87, 81]);
  });

  it("returns null for 2022 shifts outside the June table", () => {
    expect(estimateShiftPercentile(150, "JEE Main 2022 - 1 July Shift 1")).toBeNull();
    expect(estimateShiftPercentile(183, "JEE Main 2022 - 25 July Shift 1")).toBe(99);
  });
});

describe("estimateShiftPercentile — JEE Main 2021 February table", () => {
  it("has all 6 February shifts and resolves exact band scores", () => {
    expect(Object.keys(OFFICIAL_2021_SHIFT_MATRICES)).toHaveLength(6);
    expect(estimateShiftPercentile(264, "jee-main-2021-02-24-shift-1")).toBe(99.9);
    expect(estimateShiftPercentile(220, "jee-main-2021-02-24-shift-1")).toBe(99);
    expect(estimateShiftPercentile(109, "jee-main-2021-02-24-shift-1")).toBe(90);
    expect(estimateShiftPercentile(83, "JEE Main 2021 - 26 February Shift 2")).toBe(90);
  });

  it("uses every supplied February 2021 row for all six shifts", () => {
    const rows = [
      [220, 192, 174, 160, 147, 138, 130, 120, 115, 109],
      [204, 176, 154, 146, 133, 120, 116, 106, 103, 100],
      [184, 158, 142, 130, 117, 110, 102, 95, 89, 84],
      [196, 174, 158, 139, 126, 118, 106, 102, 97, 93],
      [216, 198, 174, 162, 150, 137, 126, 120, 112, 108],
      [175, 150, 134, 126, 112, 104, 98, 91, 86, 83],
    ];
    rows.forEach((marks, index) => {
      const key = `jee-main-2021-02-${24 + Math.floor(index / 2)}-shift-${index % 2 + 1}`;
      marks.forEach((score, band) => expect(estimateShiftPercentile(score, key)).toBe(99 - band));
    });
  });

  it("interpolates, extrapolates and resolves the shift benchmark", () => {
    expect(estimateShiftPercentile(206, "jee-main-2021-02-24-shift-1")).toBe(98.5);
    expect(estimateShiftPercentile(54.5, "jee-main-2021-02-24-shift-1")).toBe(45);
    expect(estimateShiftPercentile(300, "jee-main-2021-02-24-shift-1")).toBe(99.99);

    const benchmark = getOfficialShiftBenchmark("JEE Main 2021 - 26 February Shift 1");
    expect(benchmark?.p99Score).toBe(216);
    expect(benchmark?.p95Score).toBe(150);
    expect(benchmark?.p90Score).toBe(108);
    expect(benchmark?.sourceTitle).toBe("JEE Main 2021 February Shift Matrix");
  });

  it("returns null for 2021 shifts outside the February table", () => {
    expect(estimateShiftPercentile(150, "JEE Main 2021 - 25 February Shift 3")).toBeNull();
    expect(estimateShiftPercentile(150, "JEE Main 2021 - 18 March Shift 1")).toBeNull();
  });
});

describe("estimateShiftPercentile — JEE Main 2025 January and April tables", () => {
  it("has 10 January shifts and 9 April shifts with exact band scores", () => {
    expect(Object.keys(OFFICIAL_2025_JAN_SHIFT_MATRICES)).toHaveLength(10);
    expect(Object.keys(OFFICIAL_2025_APR_SHIFT_MATRICES)).toHaveLength(9);
    expect(estimateShiftPercentile(158, "jee-main-2025-01-22-shift-1")).toBe(99);
    expect(estimateShiftPercentile(142, "jee-main-2025-01-24-shift-2")).toBe(95);
    expect(estimateShiftPercentile(74, "jee-main-2025-01-22-shift-1")).toBe(90);
    expect(estimateShiftPercentile(107, "jee-main-2025-04-02-shift-1")).toBe(93.1);
    expect(estimateShiftPercentile(100, "jee-main-2025-04-02-shift-1")).toBe(92);
  });

  it("matches paper titles and tapers above the 99 row to 99.9", () => {
    expect(estimateShiftPercentile(177, "JEE Main 2025 - 7 April Shift 1")).toBe(99);
    expect(estimateShiftPercentile(300, "jee-main-2025-01-22-shift-1")).toBe(99.9);
    expect(estimateShiftPercentile(73.6, "jee-main-2025-01-22-shift-1")).toBe(89.51);

    const benchmark = getOfficialShiftBenchmark("JEE Main 2025 - 7 April Shift 1");
    expect(benchmark?.p99Score).toBe(177);
    expect(benchmark?.p95Score).toBe(128);
    expect(benchmark?.p90Score).toBe(109);
    expect(benchmark?.sourceTitle).toBe("JEE Main 2025 April Shift Matrix");

    const jan = getOfficialShiftBenchmark("JEE Main 2025 - 24 January Shift 1");
    expect(jan?.p99Score).toBe(183);
    expect(jan?.p95Score).toBe(121);
    expect(jan?.p90Score).toBe(85);
  });

  it("returns null for 2025 shifts outside the two tables", () => {
    expect(estimateShiftPercentile(150, "JEE Main 2025 - 8 April Shift 1")).toBeNull();
    expect(estimateShiftPercentile(150, "JEE Main 2025 - 9 April Shift 1")).toBeNull();
  });
});

describe("estimateShiftPercentile — JEE Main 2024 January and April tables", () => {
  it("has 10 January shifts and 10 April shifts with exact band scores", () => {
    expect(Object.keys(OFFICIAL_2024_JAN_SHIFT_MATRICES)).toHaveLength(10);
    expect(Object.keys(OFFICIAL_2024_APR_SHIFT_MATRICES)).toHaveLength(10);
    expect(estimateShiftPercentile(236, "jee-main-2024-01-27-shift-1")).toBe(99);
    expect(estimateShiftPercentile(174, "jee-main-2024-01-27-shift-1")).toBe(95);
    expect(estimateShiftPercentile(139, "jee-main-2024-01-27-shift-1")).toBe(90);
    expect(estimateShiftPercentile(192, "JEE Main 2024 - 4 April Shift 1")).toBe(99);
    expect(estimateShiftPercentile(124, "JEE Main 2024 - 4 April Shift 1")).toBe(93);
    expect(estimateShiftPercentile(108, "JEE Main 2024 - 4 April Shift 1")).toBe(90);
  });

  it("skips the blank 98.5 cell on 1 February Shift 2 and interpolates", () => {
    const key = "JEE Main 2024 - 1 February Shift 2";
    expect(getOfficialShiftBands(key)?.map((band) => band.percentile)).toEqual([
      99, 98, 97, 96, 95, 93, 90,
    ]);
    expect(estimateShiftPercentile(150, key)).toBe(98);
    expect(estimateShiftPercentile(162, key)).toBe(98.5);
    expect(estimateShiftPercentile(300, "jee-main-2024-01-27-shift-1")).toBe(99.9);
  });

  it("resolves the 2024 shift benchmarks", () => {
    const april = getOfficialShiftBenchmark("JEE Main 2024 - 4 April Shift 1");
    expect(april?.p99Score).toBe(192);
    expect(april?.p95Score).toBe(136);
    expect(april?.p90Score).toBe(108);
    expect(april?.sourceTitle).toBe("JEE Main 2024 April Shift Matrix");

    const jan = getOfficialShiftBenchmark("JEE Main 2024 - 27 January Shift 1");
    expect(jan?.p99Score).toBe(236);
    expect(jan?.p95Score).toBe(174);
    expect(jan?.p90Score).toBe(139);
    expect(jan?.sourceTitle).toBe("JEE Main 2024 January Shift Matrix");
  });

  it("returns null for 2024 shifts outside the two tables", () => {
    expect(estimateShiftPercentile(150, "JEE Main 2024 - 27 February Shift 1")).toBeNull();
    expect(estimateShiftPercentile(150, "JEE Main 2024 - 10 April Shift 1")).toBeNull();
  });
});

describe("benchmark cache — local round-trip", () => {
  const benchmark: ShiftBenchmark = {
    // A key outside every official table, so the cache row is not shadowed.
    shiftKey: "jee-main-2023-01-26-shift-2",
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


describe("supplied 2023 shift tables", () => {
  it("resolves January and February papers, including the higher percentile bands", () => {
    expect(estimateShiftPercentile(245, "JEE Main 2023 - 24 January Shift 1")).toBe(99.9);
    expect(estimateShiftPercentile(192, "JEE Main 2023 - 1 February Shift 1")).toBe(99);
    expect(estimateShiftPercentile(193, "JEE Main 2023 - 24 January Shift 1")).toBe(99.5);
  });
  it("resolves April shift-specific marks and interpolates", () => {
    expect(estimateShiftPercentile(190, "JEE Main 2023 - 6 April Shift 1")).toBe(99);
    expect(estimateShiftPercentile(175, "JEE Main 2023 - 6 April Shift 2")).toBe(99);
    expect(estimateShiftPercentile(183.5, "JEE Main 2023 - 6 April Shift 1")).toBe(98.75);
  });
});


describe("new shift and session-average percentile data", () => {
  it("uses both supplied April 8, 2026 tables", () => {
    const title = "JEE Main 2026 - 8 April Shift 2";
    expect(estimateShiftPercentile(225, title)).toBe(99.9);
    expect(estimateShiftPercentile(210, title)).toBe(99.8);
    expect(estimateShiftPercentile(165, title)).toBe(99);
    expect(estimateShiftPercentile(154, title)).toBe(98.5);
    expect(estimateShiftPercentile(91, title)).toBe(90);
    expect(getOfficialShiftBenchmark(title)?.isEstimated).toBe(false);
  });

  it("averages earlier shifts within each 2022 session and labels them estimated", () => {
    const june = "JEE Main 2022 - 30 June Shift 1";
    const july = "JEE Main 2022 - 30 July Shift 2";
    expect(getOfficialShiftBands(june)?.find((row) => row.percentile === 99)?.marks).toBe(184.17);
    expect(getOfficialShiftBands(june)?.find((row) => row.percentile === 95)?.marks).toBe(116.42);
    expect(getOfficialShiftBands(july)?.find((row) => row.percentile === 99)?.marks).toBe(193.3);
    expect(getOfficialShiftBands(july)?.find((row) => row.percentile === 90)?.marks).toBe(105.5);
    expect(estimateShiftPercentile(184.17, june)).toBe(99);
    expect(estimateShiftPercentile(193.3, july)).toBe(99);
    expect(getOfficialShiftBenchmark(june)?.isEstimated).toBe(true);
    expect(getOfficialShiftBenchmark(july)?.isEstimated).toBe(true);
  });
});
