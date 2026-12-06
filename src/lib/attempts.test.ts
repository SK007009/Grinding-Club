import { describe, expect, it, vi } from "vitest";
import type { Paper, Question, Subject } from "../types";
import {
  buildAttemptRecord,
  buildIntervalMarks,
  buildQuestionMetrics,
  findAttemptRecord,
  getAttemptRecord,
  listAttemptRecords,
  normalizeAttemptRecord,
  parseAttemptHistory,
  persistAttemptRecord,
  type AttemptRecord,
  type AttemptWriters,
  type QuestionMetric,
} from "./attempts";
import { evaluate } from "./scoring";
import { createSession } from "./session";

/**
 * Task 1.8 — per-bucket marks for the six 30-minute windows (REQ-7.2).
 * `buildIntervalMarks` buckets each answer by the window in which it was
 * locked, and every bucket (plus the total row) must keep
 * `netScore === positiveScore - marksLost`.
 */

function mcq(
  id: string,
  correctAnswer: string,
  subject: Subject = "Physics",
): Question {
  return {
    id,
    subject,
    type: "single",
    chapter: "Kinematics",
    difficulty: "Medium",
    question: "Pick the correct option.",
    options: [
      { id: "A", text: "1" },
      { id: "B", text: "2" },
      { id: "C", text: "3" },
      { id: "D", text: "4" },
    ],
    correctAnswer,
    solution: "",
  };
}

function makePaper(questions: Question[]): Paper {
  return {
    paperId: "jee-main-test-paper",
    title: "JEE Main Test Paper",
    durationMinutes: 180,
    marking: { correct: 4, incorrect: -1, unattempted: 0 },
    questions,
  };
}

const PAPER = makePaper([mcq("q1", "A"), mcq("q2", "A"), mcq("q3", "A")]);

/** Runs the real pipeline: paper + answers → attempt question metrics. */
function metricsFor(
  answers: Record<string, string | null>,
  answeredAtElapsedSec: Record<string, number>,
): QuestionMetric[] {
  const session = {
    ...createSession(PAPER, 1_000_000),
    answers,
    answeredAtElapsedSec,
  };

  return buildQuestionMetrics(PAPER, session, evaluate(PAPER, session));
}

describe("buildIntervalMarks — six 30-minute windows plus a total", () => {
  it("always returns exactly six buckets in order", () => {
    const marks = buildIntervalMarks([]);

    expect(marks.buckets).toHaveLength(6);
    expect(marks.buckets.map((bucket) => bucket.bucket)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(marks.buckets.every((bucket) => bucket.netScore === 0)).toBe(true);
  });

  it("files a correct answer answered at 1 900 s into window 1", () => {
    const marks = buildIntervalMarks(metricsFor({ q1: "A" }, { q1: 1900 }));

    expect(marks.buckets[1]).toEqual({
      bucket: 1,
      attempted: 1,
      correct: 1,
      incorrect: 0,
      positiveScore: 4,
      marksLost: 0,
      netScore: 4,
    });
    expect(marks.buckets[0].attempted).toBe(0);
    expect(marks.total.correct).toBe(1);
  });

  it("books an incorrect answer in window 0 as 1 mark lost", () => {
    const marks = buildIntervalMarks(metricsFor({ q2: "B" }, { q2: 100 }));

    expect(marks.buckets[0]).toEqual({
      bucket: 0,
      attempted: 1,
      correct: 0,
      incorrect: 1,
      positiveScore: 0,
      marksLost: 1,
      netScore: -1,
    });
  });

  it("counts an untimed answer in the total only", () => {
    // Answered correctly, but the answer timestamp was never recorded.
    const marks = buildIntervalMarks(metricsFor({ q1: "A" }, {}));

    expect(marks.buckets.every((bucket) => bucket.attempted === 0)).toBe(true);
    expect(marks.total.attempted).toBe(1);
    expect(marks.total.correct).toBe(1);
    expect(marks.total.positiveScore).toBe(4);
  });

  it("keeps `netScore === positiveScore - marksLost` everywhere", () => {
    const marks = buildIntervalMarks(
      metricsFor(
        { q1: "A", q2: "B", q3: "C" }, // correct, incorrect, incorrect
        { q1: 100, q2: 1900, q3: 3700 },
      ),
    );

    for (const bucket of [...marks.buckets, marks.total]) {
      expect(bucket.netScore).toBe(bucket.positiveScore - bucket.marksLost);
    }

    expect(marks.buckets[0].netScore).toBe(4);
    expect(marks.buckets[1].netScore).toBe(-1);
    expect(marks.buckets[2].netScore).toBe(-1);
    expect(marks.total.netScore).toBe(2);
  });
});

describe("buildAttemptRecord — interval marks next to the journey", () => {
  it("persists `intervalMarks` on the record", () => {
    const session = {
      ...createSession(PAPER, 1_000_000),
      answers: { q1: "A" },
      answeredAtElapsedSec: { q1: 1900 },
    };
    const record = buildAttemptRecord(
      PAPER,
      session,
      evaluate(PAPER, session),
    );

    expect(record.intervalJourney.Physics).toHaveLength(6);
    expect(record.intervalMarks.buckets).toHaveLength(6);
    expect(record.intervalMarks.buckets[1].correct).toBe(1);
    expect(record.intervalMarks.total.positiveScore).toBe(4);
  });
});

/**
 * Task 2.4 — one attempt-read path (REQ-1.1): the registry parses the stored
 * history once, and both routes look attempts up through this module.
 */
describe("parseAttemptHistory / findAttemptRecord — one read path", () => {
  function recordAt(submittedAt: number): AttemptRecord {
    const session = createSession(PAPER, 1_000_000);
    const record = buildAttemptRecord(
      PAPER,
      session,
      evaluate(PAPER, session),
    );
    return { ...record, submittedAt };
  }

  it("tolerates null, bad JSON and non-array payloads", () => {
    expect(parseAttemptHistory(null)).toEqual([]);
    expect(parseAttemptHistory(undefined)).toEqual([]);
    expect(parseAttemptHistory("")).toEqual([]);
    expect(parseAttemptHistory("not json")).toEqual([]);
    expect(parseAttemptHistory("{}")).toEqual([]);
    expect(parseAttemptHistory("null")).toEqual([]);
  });

  it("keeps only valid records, newest first", () => {
    const older = recordAt(1_000);
    const newer = recordAt(2_000);
    const broken = { ...older, attemptId: undefined };

    const parsed = parseAttemptHistory(
      JSON.stringify([older, broken, newer]),
    );

    expect(parsed.map((record) => record.submittedAt)).toEqual([2_000, 1_000]);
  });

  it("finds one record by id and returns null for a miss", () => {
    const records = [recordAt(2_000), recordAt(1_000)];
    const target = records[1].attemptId;

    expect(findAttemptRecord(records, target)?.submittedAt).toBe(1_000);
    expect(findAttemptRecord(records, "missing")).toBeNull();
    expect(findAttemptRecord(records, undefined)).toBeNull();
  });

  it("reads the registry through localStorage and finds the stored attempt", () => {
    localStorage.clear();
    const record = recordAt(3_000);
    localStorage.setItem("cbt_attempts_history", JSON.stringify([record]));

    expect(listAttemptRecords()).toHaveLength(1);
    expect(getAttemptRecord(record.attemptId)?.submittedAt).toBe(3_000);
    expect(getAttemptRecord("missing")).toBeNull();

    localStorage.clear();
  });
});

/**
 * Task 2.6 — legacy attempt normalization (REQ-1.4): a record saved before
 * Slice 1 has no `intervalMarks`, so the parser must derive six zero buckets
 * plus a total from `questionMetrics` instead of leaving the field undefined.
 */
describe("normalizeAttemptRecord — legacy fallbacks", () => {
  function record(): AttemptRecord {
    const session = {
      ...createSession(PAPER, 1_000_000),
      answers: { q1: "A" },
      answeredAtElapsedSec: { q1: 1900 },
    };
    return buildAttemptRecord(PAPER, session, evaluate(PAPER, session));
  }

  function withoutMarks(source: AttemptRecord): AttemptRecord {
    const legacy: Partial<AttemptRecord> = { ...source };
    delete legacy.intervalMarks;
    return legacy as AttemptRecord;
  }

  it("fills a missing `intervalMarks` from the question metrics", () => {
    const normalized = normalizeAttemptRecord(withoutMarks(record()));

    expect(normalized.intervalMarks.buckets).toHaveLength(6);
    expect(normalized.intervalMarks.buckets.map((bucket) => bucket.bucket)).toEqual(
      [0, 1, 2, 3, 4, 5],
    );
    expect(normalized.intervalMarks.buckets[1].correct).toBe(1);
    expect(normalized.intervalMarks.total.positiveScore).toBe(4);
    expect(normalized.intervalMarks.buckets[0].netScore).toBe(0);
  });

  it("keeps the existing `intervalMarks` reference", () => {
    const source = record();
    const normalized = normalizeAttemptRecord(source);

    expect(normalized.intervalMarks).toBe(source.intervalMarks);
  });

  it("coerces absent 99%ile fields to null", () => {
    const normalized = normalizeAttemptRecord(record());

    expect(normalized.p99Score).toBeNull();
    expect(normalized.p95Score).toBeNull();
    expect(normalized.p90Score).toBeNull();
  });

  it("is applied by `parseAttemptHistory`", () => {
    localStorage.clear();
    localStorage.setItem(
      "cbt_attempts_history",
      JSON.stringify([withoutMarks(record())]),
    );

    const [parsed] = listAttemptRecords();

    expect(parsed.intervalMarks.buckets).toHaveLength(6);
    expect(parsed.intervalMarks.total.positiveScore).toBe(4);

    localStorage.clear();
  });
});

describe("persistAttemptRecord — local first, IndexedDB best-effort", () => {
  const record = { attemptId: "attempt-1" } as AttemptRecord;

  function spies(overrides: Partial<AttemptWriters> = {}) {
    const calls: string[] = [];
    const writers: AttemptWriters = {
      local: () => {
        calls.push("local");
      },
      indexedDb: async () => {
        calls.push("indexedDb");
      },
      ...overrides,
    };
    return { writers, calls };
  }

  it("writes local before IndexedDB and resolves both", async () => {
    const { writers, calls } = spies();
    const result = persistAttemptRecord(record, writers);

    expect(result.local).toBe(true);
    await expect(result.indexedDb).resolves.toBe(true);
    expect(calls).toEqual(["local", "indexedDb"]);
  });

  it("resolves false when IndexedDB rejects, without throwing", async () => {
    const { writers } = spies({
      indexedDb: async () => {
        throw new Error("IndexedDB is not available in this browser.");
      },
    });

    const result = persistAttemptRecord(record, writers);

    expect(result.local).toBe(true);
    await expect(result.indexedDb).resolves.toBe(false);
  });

  it("propagates a local throw and never starts IndexedDB", () => {
    const indexedDb = vi.fn<AttemptWriters["indexedDb"]>();
    const writers: AttemptWriters = {
      local: () => {
        throw new Error("quota exceeded");
      },
      indexedDb,
    };

    expect(() => persistAttemptRecord(record, writers)).toThrow("quota exceeded");
    expect(indexedDb).not.toHaveBeenCalled();
  });
});
