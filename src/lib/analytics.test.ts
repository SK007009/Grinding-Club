import { describe, expect, it } from "vitest";
import {
  DASHBOARD_TAB_IDS,
  IDEAL_SECONDS,
  INTERVAL_LABELS,
  TIMING_CATEGORIES,
  analysisScoreIdentityHolds,
  buildAnalysis,
  classifyTiming,
  formatTileDuration,
  intervalRows,
  painfulSwing,
  parseTabId,
  percentOrZero,
  defaultTrendMode,
  scoreSplit,
  solutionBlocks,
  timingRows,
  trendBenchmarkValue,
  trendMax,
  trendSeries,
  trendValue,
  trendWindow,
  type AnalysisQuestion,
} from "./analytics";
import type {
  AttemptRecord,
  IntervalMarkBucket,
  IntervalMarks,
  QuestionMetric,
} from "./attempts";
import { buildIntervalMarks } from "./attempts";
import { createSession } from "./session";
import type { Paper, Question, Subject } from "../types";

/**
 * Task 2.1 — `?tab=` whitelist (REQ-3.3). The dashboard used a bare
 * `as TabId` cast, so `/analysis/:id?tab=foo` matched no panel and rendered a
 * blank tab body instead of defaulting to Overview.
 */
describe("parseTabId — the ?tab= whitelist", () => {
  it("keeps every known tab id unchanged", () => {
    expect(DASHBOARD_TAB_IDS).toEqual([
      "overview",
      "difficulty",
      "pacing",
      "reattempt",
      "solutions",
    ]);

    for (const id of DASHBOARD_TAB_IDS) {
      expect(parseTabId(id)).toBe(id);
    }
  });

  it("defaults unknown, empty and differently-cased values to overview", () => {
    for (const value of [
      null,
      undefined,
      "",
      "nope",
      "overview ",
      "Overview",
      "pacing ",
      "0",
      "tab",
    ]) {
      expect(parseTabId(value)).toBe("overview");
    }
  });
});

/** Small fixture: one paper, one attempt, N question verdicts. */
function question(id: string): Question {
  return {
    id,
    subject: "Physics",
    type: "single",
    chapter: "Kinematics",
    difficulty: "Easy",
    question: `Statement ${id}`,
    options: [
      { id: "A", text: "1" },
      { id: "B", text: "2" },
      { id: "C", text: "3" },
      { id: "D", text: "4" },
    ],
    correctAnswer: "A",
    solution: "",
  };
}

function makePaper(): Paper {
  return {
    paperId: "paper-split",
    title: "JEE Main 2026 - Test A",
    durationMinutes: 180,
    marking: { correct: 4, incorrect: -1, unattempted: 0 },
    questions: [question("q1"), question("q2")],
  };
}

function attemptFor(
  paper: Paper,
  statuses: Array<QuestionMetric["status"]>,
): AttemptRecord {
  const metrics: QuestionMetric[] = paper.questions.map((row, index) => ({
    qId: row.id,
    questionNumber: index + 1,
    subject: row.subject,
    chapter: row.chapter,
    difficulty: row.difficulty,
    type: row.type,
    selectedAnswer: "A",
    correctAnswer: "A",
    status: statuses[index],
    timeSec: 300,
    answeredBucket: 0,
    bookmarked: false,
  }));

  const correct = metrics.filter((row) => row.status === "correct").length;
  const incorrect = metrics.filter((row) => row.status === "incorrect").length;

  return {
    version: 1,
    attemptId: "attempt-split",
    testId: paper.paperId,
    testSource: "pyq",
    testTitle: paper.title,
    submittedAt: Date.now(),
    durationMinutes: paper.durationMinutes ?? 180,
    score: correct * 4 - incorrect,
    maxScore: 300,
    accuracy: 0,
    attempted: correct + incorrect,
    correct,
    incorrect,
    unattempted: metrics.length - correct - incorrect,
    timeSeconds: 600,
    durationSec: 600,
    responses: [],
    timings: {},
    session: createSession(paper),
    intervalJourney: {
      Physics: [0, 0, 0, 0, 0, 0],
      Chemistry: [0, 0, 0, 0, 0, 0],
      Mathematics: [0, 0, 0, 0, 0, 0],
    },
    intervalMarks: buildIntervalMarks(metrics),
    subjectSplit: {} as AttemptRecord["subjectSplit"],
    questionMetrics: metrics,
    reattemptResults: {},
  };
}

/**
 * Task 2.2 — the shared split (REQ-2.2). `positiveScore - marksLost ===
 * netScore` must hold for any marking, including a custom PDF whose `marking`
 * is not literally +4/-1, so the hero can never drift from the score.
 */
describe("scoreSplit — shared positive / lost / net split", () => {
  it("splits a mixed row set into +8 / -2 / net 6", () => {
    expect(
      scoreSplit([
        { marks: 4 },
        { marks: 4 },
        { marks: -1 },
        { marks: -1 },
        { marks: 0 },
      ]),
    ).toEqual({ positiveScore: 8, marksLost: 2, netScore: 6 });
  });

  it("splits a +5/-2 custom marking into 5 / 2 / 3", () => {
    expect(scoreSplit([{ marks: 5 }, { marks: -2 }])).toEqual({
      positiveScore: 5,
      marksLost: 2,
      netScore: 3,
    });
  });

  it("returns a zero split for an empty row set", () => {
    expect(scoreSplit([])).toEqual({
      positiveScore: 0,
      marksLost: 0,
      netScore: 0,
    });
  });

  it("holds the identity for a built analysis and fails on a tampered score", () => {
    const paper = makePaper();
    const analysis = buildAnalysis(
      paper,
      attemptFor(paper, ["correct", "incorrect"]),
      {},
    );

    expect(analysis.scoreSplit).toEqual({
      positiveScore: 4,
      marksLost: 1,
      netScore: 3,
    });
    expect(analysisScoreIdentityHolds(analysis)).toBe(true);
    expect(
      analysisScoreIdentityHolds({ ...analysis, score: analysis.score + 1 }),
    ).toBe(false);
  });
});

/**
 * Task 2.3 — zero-safe percentages (REQ-2.3): a zero denominator must be
 * `0` / `0.00%`, never `NaN` or `Infinity`, and a zero-question attempt must
 * still build a finite analysis.
 */
describe("percentOrZero — zero-safe percentages", () => {
  it("returns 0 for a zero or negative denominator", () => {
    expect(percentOrZero(3, 0)).toBe(0);
    expect(percentOrZero(0, 0)).toBe(0);
    expect(percentOrZero(5, -2)).toBe(0);
  });

  it("rounds to one decimal", () => {
    expect(percentOrZero(1, 3)).toBe(33.3);
    expect(percentOrZero(2, 2)).toBe(100);
    expect(percentOrZero(0, 7)).toBe(0);
  });
});

/** An `AnalysisQuestion` fixture; `marks` follows the +4 / -1 / 0 verdict. */
let fixtureSeq = 0;
function analysisRow(
  overrides: Partial<AnalysisQuestion> & Pick<AnalysisQuestion, "status">,
): AnalysisQuestion {
  fixtureSeq += 1;
  const status = overrides.status;
  return {
    qId: `row-${fixtureSeq}`,
    number: fixtureSeq,
    subject: "Physics",
    chapter: "Kinematics",
    difficulty: "Medium",
    selectedAnswer: "A",
    timeSec: 60,
    marks: status === "correct" ? 4 : status === "incorrect" ? -1 : 0,
    answeredBucket: 0,
    bookmarked: false,
    ...overrides,
  };
}

/**
 * Task 2.7 — timing classification belongs in `analytics.ts`, not the chart
 * component, so every threshold is pinned (REQ-6.1).
 */
describe("classifyTiming / timingRows — pure timing classification (REQ-6.1)", () => {
  it("uses Chemistry ≤90 / Physics ≤120 / Mathematics ≤150 for correct answers", () => {
    expect(IDEAL_SECONDS).toEqual({
      Chemistry: 90,
      Physics: 120,
      Mathematics: 150,
    });

    const at = (subject: Subject, timeSec: number) =>
      classifyTiming({ subject, status: "correct", timeSec });

    expect(at("Chemistry", 90)).toBe("perfect");
    expect(at("Chemistry", 91)).toBe("overtimeCorrect");
    expect(at("Physics", 120)).toBe("perfect");
    expect(at("Physics", 121)).toBe("overtimeCorrect");
    expect(at("Mathematics", 150)).toBe("perfect");
    expect(at("Mathematics", 151)).toBe("overtimeCorrect");
  });

  it("falls back to the 120s default for an unknown subject", () => {
    const unknown = "Biology" as Subject;

    expect(
      classifyTiming({ subject: unknown, status: "correct", timeSec: 120 }),
    ).toBe("perfect");
    expect(
      classifyTiming({ subject: unknown, status: "correct", timeSec: 121 }),
    ).toBe("overtimeCorrect");
  });

  it("separates rushed (<30s) misses from on-pace misses", () => {
    expect(
      classifyTiming({ subject: "Physics", status: "incorrect", timeSec: 29 }),
    ).toBe("rushedWrong");
    expect(
      classifyTiming({ subject: "Physics", status: "incorrect", timeSec: 30 }),
    ).toBe("onPace");
    expect(
      classifyTiming({ subject: "Physics", status: "unattempted", timeSec: 29 }),
    ).toBe("smartSkip");
    expect(
      classifyTiming({ subject: "Physics", status: "unattempted", timeSec: 30 }),
    ).toBe("onPace");
  });

  it("books a slow miss to overtimeMiss at >120s", () => {
    expect(
      classifyTiming({ subject: "Physics", status: "unattempted", timeSec: 121 }),
    ).toBe("overtimeMiss");
    expect(
      classifyTiming({ subject: "Physics", status: "incorrect", timeSec: 121 }),
    ).toBe("overtimeMiss");
    expect(
      classifyTiming({ subject: "Physics", status: "incorrect", timeSec: 120 }),
    ).toBe("onPace");
  });

  it("timingRows counts every question exactly once across six rows", () => {
    const rows = [
      analysisRow({ status: "correct", subject: "Physics", timeSec: 60 }),
      analysisRow({ status: "correct", subject: "Physics", timeSec: 200 }),
      analysisRow({ status: "incorrect", timeSec: 10 }),
      analysisRow({ status: "unattempted", timeSec: 10 }),
      analysisRow({ status: "unattempted", timeSec: 200 }),
      analysisRow({ status: "incorrect", timeSec: 60 }),
    ];

    const counts = timingRows(rows);

    expect(counts.map((row) => row.key)).toEqual(
      TIMING_CATEGORIES.map((category) => category.key),
    );
    expect(counts).toHaveLength(6);
    expect(counts.reduce((total, row) => total + row.count, 0)).toBe(
      rows.length,
    );
    expect(counts.every((row) => row.count === 1)).toBe(true);
  });

  it("exposes the six rows on the analysis snapshot", () => {
    const paper = makePaper();
    const analysis = buildAnalysis(
      paper,
      attemptFor(paper, ["correct", "unattempted"]),
      {},
    );

    expect(analysis.timing).toHaveLength(6);
    expect(
      analysis.timing.reduce((total, row) => total + row.count, 0),
    ).toBe(analysis.questions.length);
  });
});

/** Six zeroed windows plus a zeroed total, the shape `buildIntervalMarks` returns. */
function emptyMarkBucket(bucket: number): IntervalMarkBucket {
  return {
    bucket,
    attempted: 0,
    correct: 0,
    incorrect: 0,
    positiveScore: 0,
    marksLost: 0,
    netScore: 0,
  };
}

function emptyMarks(): IntervalMarks {
  return {
    buckets: Array.from({ length: 6 }, (_, index) => emptyMarkBucket(index)),
    total: emptyMarkBucket(-1),
  };
}

/**
 * Task 2.8 — the 30-minute journey merges real per-window time with the marks
 * `intervalMarks` already recorded (REQ-6.3); a legacy attempt without marks
 * still gets its time and a count-based fallback.
 */
describe("intervalRows — per-window time merged with marks (REQ-6.3)", () => {
  it("puts window time and window marks in the same row", () => {
    const marks = emptyMarks();
    marks.buckets[1] = {
      bucket: 1,
      attempted: 2,
      correct: 1,
      incorrect: 1,
      positiveScore: 4,
      marksLost: 1,
      netScore: 3,
    };

    const rows = intervalRows(
      marks,
      { a: [0, 100, 0, 0, 0, 0], b: [0, 50, 0, 0, 0, 0] },
      [
        analysisRow({ qId: "a", status: "correct", answeredBucket: 1 }),
        analysisRow({ qId: "b", status: "incorrect", answeredBucket: 1 }),
      ],
    );

    expect(rows).toHaveLength(6);
    expect(rows[1].label).toBe(INTERVAL_LABELS[1]);
    expect(rows[1]).toMatchObject({
      index: 1,
      timeSec: 150,
      attempted: 2,
      correct: 1,
      incorrect: 1,
      positiveScore: 4,
      marksLost: 1,
      netScore: 3,
    });
    expect(rows[0].timeSec).toBe(0);
    expect(rows[1].netScore).toBe(
      rows[1].positiveScore - rows[1].marksLost,
    );
  });

  it("falls back to answeredBucket counts while keeping the time", () => {
    const rows = intervalRows(
      null,
      { a: [0, 100, 0, 0, 0, 0] },
      [analysisRow({ qId: "a", status: "correct", answeredBucket: 1 })],
    );

    expect(rows[1].timeSec).toBe(100);
    expect(rows[1]).toMatchObject({
      attempted: 1,
      correct: 1,
      incorrect: 0,
      positiveScore: 4,
      marksLost: 0,
      netScore: 4,
    });
  });

  it("ignores an out-of-range bucket and never throws", () => {
    const marks = emptyMarks();

    const rows = intervalRows(marks, undefined, [
      analysisRow({ status: "correct", answeredBucket: 9 }),
      analysisRow({ status: "incorrect", answeredBucket: -2 }),
      analysisRow({ status: "correct" }),
    ]);

    expect(rows).toHaveLength(6);
    expect(rows.every((row) => row.timeSec === 0)).toBe(true);
    expect(rows.reduce((total, row) => total + row.attempted, 0)).toBe(0);
  });

  it("keeps marks when session.intervalStats is empty", () => {
    const marks = emptyMarks();
    marks.buckets[4] = {
      bucket: 4,
      attempted: 1,
      correct: 1,
      incorrect: 0,
      positiveScore: 4,
      marksLost: 0,
      netScore: 4,
    };

    const rows = intervalRows(marks, {}, []);

    expect(rows.every((row) => row.timeSec === 0)).toBe(true);
    expect(rows[4].netScore).toBe(4);
    expect(rows[4].attempted).toBe(1);
  });

  it("feeds buildPacing from attempt.intervalMarks", () => {
    const paper = makePaper();
    const base = attemptFor(paper, ["correct", "incorrect"]);
    const marks = emptyMarks();
    marks.buckets[2] = {
      bucket: 2,
      attempted: 2,
      correct: 1,
      incorrect: 1,
      positiveScore: 4,
      marksLost: 1,
      netScore: 3,
    };
    const attempt: AttemptRecord = {
      ...base,
      intervalMarks: marks,
      session: {
        ...base.session,
        intervalStats: {
          q1: [0, 0, 200, 0, 0, 0],
          q2: [0, 0, 100, 0, 0, 0],
        },
      },
    };

    const analysis = buildAnalysis(paper, attempt, {});
    const row = analysis.pacing.intervals[2];

    expect(row.timeSec).toBe(300);
    expect(row.positiveScore).toBe(4);
    expect(row.marksLost).toBe(1);
    expect(row.netScore).toBe(3);
  });
});

/**
 * Task 2.9 — the recoverable swing (REQ-7.2): every painful question is worth
 * `correctMark - marks`, i.e. +5 for a wrong answer and +4 for a skip, and the
 * three groups never double-count the same question.
 */
describe("painfulSwing — exact recoverable marks (REQ-7.2)", () => {
  it("sums +5 per wrong and +4 per skip, across Easy and High-Effort", () => {
    const swing = painfulSwing([
      analysisRow({ status: "incorrect", difficulty: "Easy", timeSec: 60 }),
      analysisRow({ status: "incorrect", difficulty: "Easy", timeSec: 90 }),
      analysisRow({ status: "unattempted", difficulty: "Easy", timeSec: 60 }),
      analysisRow({ status: "incorrect", difficulty: "Medium", timeSec: 200 }),
    ]);

    // A wrong answer is worth `4 - (-1) = +5`, a skip `4 - 0 = +4`: the same
    // formula in every group, so the slow wrong question recovers 5, not 4.
    expect(swing).toEqual({
      easyIncorrect: 10,
      easyUnattempted: 4,
      highEffort: 5,
      total: 19,
    });
  });

  it("keeps groups disjoint when an Easy wrong ran past two minutes", () => {
    const swing = painfulSwing([
      analysisRow({ status: "incorrect", difficulty: "Easy", timeSec: 300 }),
    ]);

    expect(swing).toEqual({
      easyIncorrect: 5,
      easyUnattempted: 0,
      highEffort: 0,
      total: 5,
    });
  });

  it("charges nothing for correct work or fast non-Easy misses", () => {
    const swing = painfulSwing([
      analysisRow({ status: "correct", difficulty: "Easy", timeSec: 300 }),
      analysisRow({ status: "incorrect", difficulty: "Medium", timeSec: 60 }),
      analysisRow({ status: "correct", difficulty: "Hard", timeSec: 200 }),
      analysisRow({ status: "unattempted", difficulty: "Hard", timeSec: 60 }),
    ]);

    expect(swing).toEqual({
      easyIncorrect: 0,
      easyUnattempted: 0,
      highEffort: 0,
      total: 0,
    });
  });

  it("is exposed on the snapshot while easyMarksLeft stays the Easy-only +4 figure", () => {
    const paper: Paper = {
      ...makePaper(),
      questions: [
        question("q1"),
        question("q2"),
        { ...question("q3"), difficulty: "Medium" },
      ],
    };
    const analysis = buildAnalysis(
      paper,
      attemptFor(paper, ["incorrect", "unattempted", "incorrect"]),
      {},
    );

    expect(analysis.swing).toEqual({
      easyIncorrect: 5,
      easyUnattempted: 4,
      highEffort: 5,
      total: 14,
    });
    expect(analysis.easyMarksLeft).toBe(8);
    expect(analysis.painful.map((group) => group.label)).toEqual([
      "Easy questions marked incorrect",
      "Easy questions left unattempted",
      "High-effort failures",
    ]);
    expect(analysis.painful[0].note).toContain("+5");
  });
});

/**
 * Task 2.11 — solutions render real Markdown tables, and a `|` inside a math
 * span (`$|x - 1|$`, `$\vert{}x\vert{}$`) must never become a column break.
 */
describe("solutionBlocks — pipe tables that survive KaTeX", () => {
  it("splits an intro paragraph from a pipe table", () => {
    const blocks = solutionBlocks(
      "Intro line\n\n| Step | Value |\n| --- | --- |\n| $x$ | 4 |",
    );

    expect(blocks).toEqual([
      { kind: "text", text: "Intro line" },
      {
        kind: "table",
        head: ["Step", "Value"],
        rows: [["$x$", "4"]],
      },
    ]);
  });

  it("keeps empty cells", () => {
    const blocks = solutionBlocks("| a | b | c |\n| --- | --- | --- |\n| 1 | | 3 |");

    expect(blocks).toEqual([
      {
        kind: "table",
        head: ["a", "b", "c"],
        rows: [["1", "", "3"]],
      },
    ]);
  });

  it("ignores pipes inside `$...$` spans", () => {
    const absolute = solutionBlocks("| $|x - 1|$ | 4 |\n| --- | --- |");
    expect(absolute).toEqual([
      { kind: "table", head: ["$|x - 1|$", "4"], rows: [] },
    ]);

    const vert = solutionBlocks(
      "| $\\vert{}x\\vert{}$ | 4 |\n| --- | --- |",
    );
    expect(vert).toEqual([
      {
        kind: "table",
        head: ["$\\vert{}x\\vert{}$", "4"],
        rows: [],
      },
    ]);
  });

  it("falls back to text for a malformed table", () => {
    const text = "| a | b |\n| 1 |";

    expect(solutionBlocks(text)).toEqual([{ kind: "text", text }]);
  });

  it("returns one text block when there is no table", () => {
    expect(solutionBlocks("Just words")).toEqual([
      { kind: "text", text: "Just words" },
    ]);
  });
});

/**
 * Task 2.13 — the score trend's two modes (REQ-5.1): `full` keeps 300-mark
 * papers only, `percent` keeps everything and normalizes score and 99%ile onto
 * one 0–100 axis.
 */
describe("trend helpers — Full Mocks (300) vs All Tests (%)", () => {
  function trendAttempt(
    attemptId: string,
    score: number,
    maxScore: number,
    submittedAt: number,
  ): AttemptRecord {
    const paper = makePaper();
    return {
      ...attemptFor(paper, ["correct", "incorrect"]),
      attemptId,
      score,
      maxScore,
      submittedAt,
    };
  }

  it("keeps only 300-mark papers in full mode, everything in percent", () => {
    const full = trendAttempt("full", 189, 300, 1);
    const hundred = trendAttempt("hundred", 60, 100, 2);
    const legacy = { ...trendAttempt("legacy", 120, 0, 3) };
    const list = [full, hundred, legacy];

    expect(trendSeries(list, "full").map((row) => row.attemptId)).toEqual([
      "full",
      "legacy",
    ]);
    expect(trendSeries(list, "percent")).toEqual(list);
  });

  it("defaults to full only when the open attempt is a 300-mark paper", () => {
    expect(defaultTrendMode({ maxScore: 300 })).toBe("full");
    expect(defaultTrendMode({ maxScore: 100 })).toBe("percent");
    expect(defaultTrendMode(null)).toBe("percent");
    expect(defaultTrendMode(undefined)).toBe("percent");
  });

  it("normalizes score and 99%ile onto the same 0–100 axis", () => {
    expect(trendValue({ score: 189, maxScore: 300 }, "percent")).toBe(63);
    expect(trendValue({ score: 60, maxScore: 100 }, "percent")).toBe(60);
    expect(trendValue({ score: 189, maxScore: 300 }, "full")).toBe(189);

    expect(trendMax({ maxScore: 300 }, "percent")).toBe(100);
    expect(trendMax({ maxScore: 100 }, "percent")).toBe(100);
    expect(trendMax({ maxScore: 300 }, "full")).toBe(300);

    expect(trendBenchmarkValue(189, 300, "percent")).toBe(63);
    expect(trendBenchmarkValue(60, 100, "percent")).toBe(60);
    expect(trendBenchmarkValue(189, 300, "full")).toBe(189);
    expect(trendBenchmarkValue(null, 300, "percent")).toBeNull();
    expect(trendBenchmarkValue(undefined, 300, "full")).toBeNull();
  });

  it("keeps the newest ten in `last10` and everything in `all`", () => {
    const list = Array.from({ length: 12 }, (_, index) =>
      trendAttempt(`a${index}`, 100 + index, 300, index),
    );

    expect(trendWindow(list, "last10")).toHaveLength(10);
    expect(trendWindow(list, "last10").map((row) => row.attemptId)).toEqual(
      ["a0", "a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9"],
    );
    expect(trendWindow(list, "all")).toHaveLength(12);
    expect(trendWindow(list, "last10", 3)).toHaveLength(3);
  });
});

describe("buildAnalysis — zero-question safety (REQ-2.3)", () => {
  it("builds a zero-question analysis without NaN or Infinity", () => {
    const paper = makePaper();
    const empty = { ...paper, questions: [] };
    const analysis = buildAnalysis(empty, attemptFor(empty, []), {});

    const numbers = [
      analysis.score,
      analysis.accuracy,
      analysis.time.productivePct,
      analysis.time.negativePct,
      analysis.time.zeroPct,
      analysis.time.unproductivePct,
      ...analysis.difficulty.map((row) => row.accuracy),
      ...analysis.difficulty.map((row) => row.avgTimeSec),
      ...analysis.pacing.subjects.map((row) => row.pct),
      ...analysis.pacing.subjects.map((row) => row.marksPerMinute),
    ];

    for (const value of numbers) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(analysis.accuracy).toBe(0);
    expect(analysis.time.productivePct).toBe(0);
    expect(analysis.time.zeroPct).toBe(0);
  });
});

/**
 * Task 2.23 — the heatmap must show exact seconds, never floor a sub-minute
 * question to `0m`. `formatMinutes` is still used by the larger summaries.
 */
describe("formatTileDuration — exact per-question durations", () => {
  it("formats every duration class without losing seconds", () => {
    expect(formatTileDuration(0)).toBe("0s");
    expect(formatTileDuration(-5)).toBe("0s");
    expect(formatTileDuration(Number.NaN)).toBe("0s");
    expect(formatTileDuration(7)).toBe("7s");
    expect(formatTileDuration(59)).toBe("59s");
    expect(formatTileDuration(60)).toBe("1m");
    expect(formatTileDuration(75)).toBe("1m 15s");
    expect(formatTileDuration(125)).toBe("2m 5s");
  });

  it("rounds to the nearest whole second first", () => {
    expect(formatTileDuration(7.4)).toBe("7s");
    expect(formatTileDuration(59.6)).toBe("1m");
    expect(formatTileDuration(60.4)).toBe("1m");
  });
});
