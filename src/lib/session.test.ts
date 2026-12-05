import { afterEach, describe, expect, it } from "vitest";
import type { Paper } from "../types";
import {
  INTERVAL_COUNT,
  bootExam,
  canTick,
  createSession,
  hydrateSession,
  loadSession,
  parseFreshFlag,
  saveSession,
  sessionKey,
  shouldAutoSubmit,
  stripFreshFlag,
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
