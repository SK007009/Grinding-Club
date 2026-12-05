import { describe, expect, it } from "vitest";
import {
  DASHBOARD_TAB_IDS,
  analysisScoreIdentityHolds,
  buildAnalysis,
  parseTabId,
  percentOrZero,
  scoreSplit,
} from "./analytics";
import type { AttemptRecord, QuestionMetric } from "./attempts";
import { buildIntervalMarks } from "./attempts";
import { createSession } from "./session";
import type { Paper, Question } from "../types";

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
