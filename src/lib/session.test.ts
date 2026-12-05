import { afterEach, describe, expect, it } from "vitest";
import type { Paper } from "../types";
import {
  INTERVAL_COUNT,
  bootExam,
  canTick,
  createSession,
  finalizeSession,
  flushActiveQuestion,
  hydrateSession,
  intervalBucket,
  loadSession,
  parseFreshFlag,
  saveSession,
  sessionKey,
  shouldAutoSubmit,
  shouldPersistSession,
  stripFreshFlag,
  totalTimeSpent,
  type TestSession,
} from "./session";

/**
 * Task 1.1 — pure session hydration. `hydrateSession` takes an already-parsed
 * payload so Vitest never has to fake localStorage, and `loadSession` is only
 * a thin storage + JSON wrapper around it.
 */

const PAPER: Paper = {
  paperId: "jee-main-2026-04-02-shift-1",
  title: "JEE Main 2026 - 2nd April Shift 1",
  durationMinutes: 180,
  marking: { correct: 4, incorrect: -1, unattempted: 0 },
  questions: [],
};

const ID = PAPER.paperId;
const NOW = 1_800_000_000_000;

function sixZeros(): number[] {
  return Array.from({ length: INTERVAL_COUNT }, () => 0);
}

const BASE = {
  version: 1 as const,
  paperId: ID,
  status: "active" as const,
};

describe("hydrateSession — rejects payloads that are not a live session", () => {
  it("rejects non-object payloads", () => {
    expect(hydrateSession(null, ID, NOW)).toBeNull();
    expect(hydrateSession(undefined, ID, NOW)).toBeNull();
    expect(hydrateSession("{}", ID, NOW)).toBeNull();
    expect(hydrateSession(42, ID, NOW)).toBeNull();
  });

  it("rejects a different version or a different paper", () => {
    expect(hydrateSession({ ...BASE, version: 2 }, ID, NOW)).toBeNull();
    expect(hydrateSession({ ...BASE, paperId: "other-paper" }, ID, NOW)).toBeNull();
  });

  it("rejects a submitted session so it can never resume", () => {
    expect(hydrateSession({ ...BASE, status: "submitted" }, ID, NOW)).toBeNull();
  });

  it("hydrates a minimal active payload", () => {
    expect(hydrateSession({ ...BASE }, ID, NOW)).not.toBeNull();
  });
});

describe("hydrateSession — defaults", () => {
  it("fills every collection and falls back to `now` for timestamps", () => {
    const session = hydrateSession({ ...BASE }, ID, NOW);

    expect(session).not.toBeNull();
    expect(session!.version).toBe(1);
    expect(session!.paperId).toBe(ID);
    expect(session!.status).toBe("active");
    expect(session!.startedAt).toBe(NOW);
    expect(session!.endsAt).toBe(NOW);
    expect(session!.submittedAt).toBeNull();
    expect(session!.remainingSeconds).toBe(0);
    expect(session!.currentIndex).toBe(0);
    expect(session!.visited).toEqual({});
    expect(session!.marked).toEqual({});
    expect(session!.answers).toEqual({});
    expect(session!.timeSpent).toEqual({});
    expect(session!.intervalStats).toEqual({});
    expect(session!.visitCount).toEqual({});
    expect(session!.answeredAtElapsedSec).toEqual({});
    expect(session!.timeByBucket).toEqual({
      Physics: sixZeros(),
      Chemistry: sixZeros(),
      Mathematics: sixZeros(),
    });
  });

  it("clamps an invalid currentIndex to 0 and keeps a valid one", () => {
    expect(hydrateSession({ ...BASE, currentIndex: -3 }, ID, NOW)!.currentIndex).toBe(0);
    expect(hydrateSession({ ...BASE, currentIndex: 1.5 }, ID, NOW)!.currentIndex).toBe(0);
    expect(hydrateSession({ ...BASE, currentIndex: "4" }, ID, NOW)!.currentIndex).toBe(0);
    expect(hydrateSession({ ...BASE, currentIndex: 42 }, ID, NOW)!.currentIndex).toBe(42);
  });
});

describe("hydrateSession — preserves saved progress", () => {
  it("keeps answers, marks, timings and the deadline", () => {
    const session = hydrateSession(
      {
        ...BASE,
        startedAt: NOW - 600_000,
        endsAt: NOW + 600_000,
        remainingSeconds: 600,
        currentIndex: 7,
        visited: { q1: true, q2: true },
        marked: { q2: true },
        answers: { q1: "B", q3: null },
        timeSpent: { q1: 42 },
        intervalStats: { q1: [1, 2, 3, 4, 5, 6] },
        visitCount: { q1: 3 },
        answeredAtElapsedSec: { q1: 300 },
        timeByBucket: {
          Physics: [10, 0, 0, 0, 0, 0],
          Chemistry: sixZeros(),
          Mathematics: sixZeros(),
        },
      },
      ID,
      NOW,
    );

    expect(session).not.toBeNull();
    expect(session!.startedAt).toBe(NOW - 600_000);
    expect(session!.endsAt).toBe(NOW + 600_000);
    expect(session!.remainingSeconds).toBe(600);
    expect(session!.currentIndex).toBe(7);
    expect(session!.answers).toEqual({ q1: "B", q3: null });
    expect(session!.marked).toEqual({ q2: true });
    expect(session!.timeSpent).toEqual({ q1: 42 });
    expect(session!.intervalStats).toEqual({ q1: [1, 2, 3, 4, 5, 6] });
    expect(session!.visitCount).toEqual({ q1: 3 });
    expect(session!.answeredAtElapsedSec).toEqual({ q1: 300 });
    expect(session!.timeByBucket.Physics).toEqual([10, 0, 0, 0, 0, 0]);
  });
});

describe("loadSession — storage wrapper", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("round-trips a live session through localStorage", () => {
    const created = { ...createSession(PAPER), answers: { q1: "A" } };
    saveSession(created);

    const loaded = loadSession(ID);

    expect(loaded).not.toBeNull();
    expect(loaded!.paperId).toBe(ID);
    expect(loaded!.answers).toEqual({ q1: "A" });
    expect(loaded!.remainingSeconds).toBe(created.remainingSeconds);
  });

  it("returns null when nothing is stored", () => {
    expect(loadSession(ID)).toBeNull();
  });

  it("ignores corrupt JSON instead of throwing", () => {
    localStorage.setItem(sessionKey(ID), "{not json");
    expect(loadSession(ID)).toBeNull();
  });

  it("returns null for a stored submitted session", () => {
    localStorage.setItem(
      sessionKey(ID),
      JSON.stringify({ ...createSession(PAPER), status: "submitted" }),
    );
    expect(loadSession(ID)).toBeNull();
  });
});

describe("parseFreshFlag — only the `fresh` key counts", () => {
  it("accepts `fresh=1` anywhere in the query and nothing else", () => {
    expect(parseFreshFlag("?fresh=1")).toBe(true);
    expect(parseFreshFlag("?x=1&fresh=1")).toBe(true);
    expect(parseFreshFlag("?fresh=0")).toBe(false);
    expect(parseFreshFlag("?fresh=2")).toBe(false);
    expect(parseFreshFlag("" )).toBe(false);
  });

  it("strips only the fresh key and keeps every other param", () => {
    expect(stripFreshFlag("?fresh=1")).toBe("");
    expect(stripFreshFlag("?fresh=1&ref=pyqs")).toBe("?ref=pyqs");
    expect(stripFreshFlag("?ref=pyqs")).toBe("?ref=pyqs");
    expect(stripFreshFlag("")).toBe("");
  });
});

describe("bootExam — `?fresh=1` wipes before any hydration", () => {
  const stored = { ...createSession(PAPER, NOW - 600_000), answers: { q1: "B" } };

  function boot(search: string, readSession: () => typeof stored | null) {
    return bootExam({ paper: PAPER, search, now: NOW, readSession });
  }

  it("returns a fresh running session and no resume candidate", () => {
    const result = boot("?fresh=1", () => stored);

    expect(result.wiped).toBe(true);
    expect(result.phase).toBe("running");
    expect(result.timeLeft).toBe(180 * 60);
    expect(result.resumeCandidate).toBeNull();
    expect(result.session).not.toBe(stored);
    expect(result.session.startedAt).toBe(NOW);
    expect(result.session.answers).toEqual({});
  });

  it("has nothing to wipe when storage is empty", () => {
    const result = boot("?fresh=1", () => null);

    expect(result.wiped).toBe(false);
    expect(result.phase).toBe("running");
    expect(result.resumeCandidate).toBeNull();
    expect(result.timeLeft).toBe(180 * 60);
  });
});

describe("bootExam — resume only a live record", () => {
  it("offers a live stored attempt as a resume candidate", () => {
    const stored = { ...createSession(PAPER, NOW - 600_000), answers: { q1: "B" } };

    const result = bootExam({
      paper: PAPER,
      search: "",
      now: NOW,
      readSession: () => stored,
    });

    expect(result.phase).toBe("ready");
    expect(result.wiped).toBe(false);
    expect(result.timeLeft).toBe(10_800 - 600);
    expect(result.resumeCandidate).not.toBeNull();
    expect(result.resumeCandidate!.answers).toEqual({ q1: "B" });
    expect(result.session.remainingSeconds).toBe(10_800 - 600);
  });

  it("starts a fresh running attempt when the stored one expired", () => {
    const expired = { ...createSession(PAPER, NOW - 4 * 3_600_000), endsAt: NOW - 1_000 };

    const result = bootExam({
      paper: PAPER,
      search: "",
      now: NOW,
      readSession: () => expired,
    });

    expect(result.wiped).toBe(false);
    expect(result.phase).toBe("running");
    expect(result.resumeCandidate).toBeNull();
    expect(result.session.startedAt).toBe(NOW);
    expect(result.timeLeft).toBe(10_800);
  });

  it("starts fresh when storage is empty", () => {
    const result = bootExam({
      paper: PAPER,
      search: "",
      now: NOW,
      readSession: () => null,
    });

    expect(result.phase).toBe("running");
    expect(result.wiped).toBe(false);
    expect(result.timeLeft).toBe(10_800);
  });
});

describe("canTick — countdown only for a live, loaded run", () => {
  const live = createSession(PAPER, NOW);

  it("is false for every non-running phase", () => {
    for (const phase of [
      "loading",
      "ready",
      "submitting",
      "submitted",
    ] as const) {
      expect(
        canTick({ phase, session: live, timeLeft: 10, questionCount: 5 }),
      ).toBe(false);
    }
  });

  it("is false without a session, a clock or a paper", () => {
    expect(
      canTick({ phase: "running", session: null, timeLeft: 10, questionCount: 5 }),
    ).toBe(false);
    expect(
      canTick({ phase: "running", session: live, timeLeft: null, questionCount: 5 }),
    ).toBe(false);
    expect(
      canTick({ phase: "running", session: live, timeLeft: 10, questionCount: 0 }),
    ).toBe(false);
  });

  it("is false once the clock reaches zero", () => {
    expect(
      canTick({ phase: "running", session: live, timeLeft: 0, questionCount: 5 }),
    ).toBe(false);
  });

  it("is true for a running, loaded run with time left", () => {
    expect(
      canTick({ phase: "running", session: live, timeLeft: 1, questionCount: 5 }),
    ).toBe(true);
  });
});

describe("shouldAutoSubmit — exactly once, at zero", () => {
  it("is true only for running + zero clock + questions present", () => {
    expect(
      shouldAutoSubmit({ phase: "running", timeLeft: 0, questionCount: 5 }),
    ).toBe(true);
  });

  it("is false once submitting/submitted, while time remains, or on an empty paper", () => {
    expect(
      shouldAutoSubmit({ phase: "submitting", timeLeft: 0, questionCount: 5 }),
    ).toBe(false);
    expect(
      shouldAutoSubmit({ phase: "submitted", timeLeft: 0, questionCount: 5 }),
    ).toBe(false);
    expect(
      shouldAutoSubmit({ phase: "ready", timeLeft: 0, questionCount: 5 }),
    ).toBe(false);
    expect(
      shouldAutoSubmit({ phase: "running", timeLeft: 1, questionCount: 5 }),
    ).toBe(false);
    expect(
      shouldAutoSubmit({ phase: "running", timeLeft: null, questionCount: 5 }),
    ).toBe(false);
    expect(
      shouldAutoSubmit({ phase: "running", timeLeft: 0, questionCount: 0 }),
    ).toBe(false);
  });
});

describe("flushActiveQuestion — real wall-clock seconds, never `+1 s`", () => {
  function live() {
    return {
      ...createSession(PAPER, NOW - 600_000),
      visited: { q1: true },
      timeSpent: { q1: 4 },
      intervalStats: { q1: [3, 1, 0, 0, 0, 0] },
    };
  }

  it("adds exactly `deltaSec` to the question and its 30-minute window", () => {
    const flushed = flushActiveQuestion(live(), "q1", 1, 600);

    expect(flushed.timeSpent.q1).toBe(5);
    expect(flushed.intervalStats.q1).toEqual([4, 1, 0, 0, 0, 0]);
  });

  it("returns the same session for a zero or negative delta (click storm)", () => {
    const session = live();

    expect(flushActiveQuestion(session, "q1", 0, 600)).toBe(session);
    expect(flushActiveQuestion(session, "q1", -2, 600)).toBe(session);
  });

  it("files the seconds into the window of the elapsed second", () => {
    const flushed = flushActiveQuestion(live(), "q1", 1, 1800);

    expect(flushed.intervalStats.q1).toEqual([3, 2, 0, 0, 0, 0]);
  });

  it("returns the same session for an unknown or missing question id", () => {
    const session = live();

    expect(flushActiveQuestion(session, "unknown", 5, 600)).toBe(session);
    expect(flushActiveQuestion(session, undefined, 5, 600)).toBe(session);
  });

  it("moves the question total and the window total by the same delta", () => {
    const session = {
      ...createSession(PAPER, NOW - 3_600_000),
      visited: { q1: true },
      intervalStats: {},
    };
    const flushed = flushActiveQuestion(session, "q1", 7, 3600);
    const bucket = intervalBucket(3600);

    expect(flushed.timeSpent.q1).toBe(7);
    expect(flushed.intervalStats.q1?.[bucket]).toBe(7);
    expect(totalTimeSpent(flushed)).toBe(7);
    expect(flushed.intervalStats.q1!.reduce((sum, s) => sum + s, 0)).toBe(7);
  });
});

describe("shouldPersistSession — 5 s throttle plus forced saves", () => {
  const base = {
    phase: "running" as const,
    timeLeft: 600,
    lastPersistedAt: 1_000,
    now: 5_999,
  };

  it("throttles periodic writes to every 5 000 ms", () => {
    expect(shouldPersistSession({ ...base, now: 5_999 })).toBe(false);
    expect(shouldPersistSession({ ...base, now: 5_500 })).toBe(false);
    expect(shouldPersistSession({ ...base, now: 6_000 })).toBe(true);
  });

  it("saves immediately when forced (answer, navigation, pagehide)", () => {
    expect(shouldPersistSession({ ...base, now: 1_001, force: true })).toBe(
      true,
    );
  });

  it("never saves outside a live, unexpired run", () => {
    expect(
      shouldPersistSession({ ...base, now: 6_000, phase: "ready" }),
    ).toBe(false);
    expect(
      shouldPersistSession({ ...base, now: 6_000, phase: "submitting" }),
    ).toBe(false);
    expect(shouldPersistSession({ ...base, now: 6_000, timeLeft: 0 })).toBe(
      false,
    );
    expect(shouldPersistSession({ ...base, now: 6_000, timeLeft: null })).toBe(
      false,
    );
  });
});

describe("finalizeSession — submitted snapshot, idempotent", () => {
  function liveSession(overrides: Partial<TestSession> = {}): TestSession {
    return {
      ...createSession(PAPER, NOW - 600_000),
      startedAt: NOW - 600_000,
      endsAt: NOW + 600_000,
      remainingSeconds: 600,
      visited: { q1: true },
      ...overrides,
    };
  }

  it("stamps the snapshot and books the tail second on the active question", () => {
    const live = liveSession({ timeSpent: { q1: 599 } });
    const submitted = finalizeSession(live, NOW, 600, "q1");

    expect(submitted.status).toBe("submitted");
    expect(submitted.submittedAt).toBe(NOW);
    expect(submitted.remainingSeconds).toBe(600);
    expect(submitted.timeSpent.q1).toBe(600);
    expect(submitted.intervalStats.q1).toEqual([1, 0, 0, 0, 0, 0]);
    expect(totalTimeSpent(submitted)).toBe(600);
  });

  it("keeps the original snapshot when finalised again", () => {
    const submitted = finalizeSession(
      liveSession({ timeSpent: { q1: 599 } }),
      NOW,
      600,
      "q1",
    );

    expect(finalizeSession(submitted, NOW + 5_000, 605, "q1")).toBe(submitted);
    const later = finalizeSession(submitted, NOW + 9_000, 609, "q1");
    expect(later.submittedAt).toBe(NOW);
    expect(later.remainingSeconds).toBe(600);
    expect(later.timeSpent.q1).toBe(600);
  });

  it("clamps the remaining time at zero after the deadline", () => {
    const submitted = finalizeSession(
      liveSession({ endsAt: NOW - 1_000 }),
      NOW,
      605,
    );

    expect(submitted.status).toBe("submitted");
    expect(submitted.remainingSeconds).toBe(0);
  });

  it("only stamps the snapshot without a question id", () => {
    const submitted = finalizeSession(
      liveSession({ timeSpent: { q1: 599 } }),
      NOW,
      600,
    );

    expect(submitted.submittedAt).toBe(NOW);
    expect(submitted.timeSpent.q1).toBe(599);
    expect(submitted.intervalStats).toEqual({});
  });
});
