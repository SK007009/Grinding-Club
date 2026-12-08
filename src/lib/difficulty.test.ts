import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Paper } from "../types";
import {
  MIN_AUDIT_SOLUTION_COVERAGE,
  checkAuditSolutionCoverage,
  fetchPyqDifficultyAudit,
  isOfficialPyqPaper,
  mergeDifficultyMaps,
  normalizeAuditTags,
  runPyqDifficultyAudit,
} from "./difficulty";

function makePaper(overrides: Partial<Paper> = {}): Paper {
  return {
    paperId: "jee-main-2026-04-02-shift-1",
    title: "JEE Main 2026 - 2nd April Shift 1 (Actual Paper)",
    durationMinutes: 180,
    marking: { correct: 4, incorrect: -1, unattempted: 0 },
    questions: [
      {
        id: "q1",
        subject: "Physics",
        type: "single",
        chapter: "Kinematics",
        difficulty: "Easy",
        questionNumber: 1,
        question: "Statement q1",
        options: [],
        correctAnswer: "A",
        solution: "inline solution 1",
      },
      {
        id: "q2",
        subject: "Chemistry",
        type: "numerical",
        chapter: "Mole concept",
        difficulty: "Medium",
        questionNumber: 2,
        question: "Statement q2",
        correctAnswer: "4",
        solution: "",
      },
    ],
    ...overrides,
  };
}

function jsonResponse(payload: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => payload,
  } as Response;
}

const fetchMock = vi.fn();

describe("isOfficialPyqPaper", () => {
  it("accepts hosted and bundled official PYQ ids", () => {
    expect(isOfficialPyqPaper({ paperId: "jee-main-2026-04-02-shift-1", title: "JEE Main 2026" })).toBe(
      true,
    );
    expect(isOfficialPyqPaper({ paperId: "jee-main-2024-s1-sample", title: "Sample PYQ" })).toBe(
      true,
    );
    expect(
      isOfficialPyqPaper({
        paperId: "anything",
        title: "Some paper",
        source: "pyq",
      }),
    ).toBe(true);
  });

  it("rejects custom uploaded PDF papers", () => {
    expect(isOfficialPyqPaper({ paperId: "pdf-2f1c", title: "Custom PDF Test" })).toBe(false);
    expect(
      isOfficialPyqPaper({
        paperId: "jee-main-2026-04-02-shift-1",
        title: "JEE Main 2026",
        source: "custom_pdf",
      }),
    ).toBe(false);
    expect(isOfficialPyqPaper({ paperId: "", title: "" })).toBe(false);
  });
});

describe("normalizeAuditTags", () => {
  it("keeps only Easy / Medium / Hard values", () => {
    expect(normalizeAuditTags({ q1: "Easy", q2: "Hard" })).toEqual({
      q1: "Easy",
      q2: "Hard",
    });
    expect(normalizeAuditTags({ q1: "Tough" })).toBeNull();
    expect(normalizeAuditTags({ q1: "easy" })).toBeNull();
    expect(normalizeAuditTags(null)).toBeNull();
    expect(normalizeAuditTags([])).toBeNull();
    expect(normalizeAuditTags({})).toBeNull();
  });

  it("rejects an incomplete set when valid question ids are supplied", () => {
    expect(normalizeAuditTags({ q1: "Easy" }, ["q1", "q2"])).toBeNull();
    expect(normalizeAuditTags({ q1: "Easy", q2: "Medium" }, ["q1", "q2"])).toEqual({
      q1: "Easy",
      q2: "Medium",
    });
  });

  it("drops unknown ids instead of locking unrelated questions", () => {
    expect(
      normalizeAuditTags({ q1: "Easy", q2: "Hard", ghost: "Easy" }, ["q1", "q2"]),
    ).toEqual({ q1: "Easy", q2: "Hard" });
  });
});

describe("mergeDifficultyMaps", () => {
  it("lets a user override beat the frozen AI tag and fills the rest from AI", () => {
    expect(
      mergeDifficultyMaps(
        { q1: "Hard", q2: "Easy" },
        { q1: "Medium", q3: "Easy" },
      ),
    ).toEqual({ q1: "Medium", q2: "Easy", q3: "Easy" });
  });

  it("handles a missing AI audit or missing overrides", () => {
    expect(mergeDifficultyMaps(null, { q1: "Hard" })).toEqual({ q1: "Hard" });
    expect(mergeDifficultyMaps({ q1: "Hard" }, null)).toEqual({ q1: "Hard" });
    expect(mergeDifficultyMaps(undefined, undefined)).toEqual({});
  });
});

describe("checkAuditSolutionCoverage", () => {
  it("is never ready for a paper with no questions", () => {
    expect(checkAuditSolutionCoverage([])).toEqual({
      ready: false,
      coveredCount: 0,
      totalCount: 0,
      ratio: 0,
    });
  });

  it("requires at least 80% non-empty trimmed solutions", () => {
    const questions = [1, 2, 3, 4, 5].map((number) => ({
      id: `q${number}`,
      questionNumber: number,
      solution: "",
    }));

    expect(checkAuditSolutionCoverage(questions)).toMatchObject({
      ready: false,
      coveredCount: 0,
      totalCount: 5,
    });

    const three = questions.map((question, index) => ({
      ...question,
      solution: index < 3 ? " x " : "   ",
    }));
    expect(checkAuditSolutionCoverage(three)).toEqual({
      ready: false,
      coveredCount: 3,
      totalCount: 5,
      ratio: 0.6,
    });

    // Exact boundary: 4/5 = 0.8 is enough, and whitespace never counts.
    const four = questions.map((question, index) => ({
      ...question,
      solution: index < 4 ? "x" : "   ",
    }));
    expect(MIN_AUDIT_SOLUTION_COVERAGE).toBe(0.8);
    expect(checkAuditSolutionCoverage(four)).toEqual({
      ready: true,
      coveredCount: 4,
      totalCount: 5,
      ratio: 0.8,
    });
  });

  it("counts external solutions keyed by questionNumber or id", () => {
    const questions = [1, 2, 3, 4].map((number) => ({
      id: `q${number}`,
      questionNumber: number,
      solution: "",
    }));

    const byNumber = {
      "1": { solution: "a" },
      "2": { solution: " b " },
      "3": { solution: "c" },
      "4": { solution: "d" },
    };
    expect(checkAuditSolutionCoverage(questions, byNumber)).toMatchObject({
      ready: true,
      coveredCount: 4,
      totalCount: 4,
    });

    const byId = {
      q1: { solution: "a" },
      q2: { solution: "b" },
      q3: { solution: "c" },
    };
    expect(checkAuditSolutionCoverage(questions, byId)).toMatchObject({
      ready: false,
      coveredCount: 3,
      ratio: 0.75,
    });
  });
});

describe("fetchPyqDifficultyAudit", () => {
  beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns a locked audit from the API and caches it locally", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        locked: true,
        paperId: "jee-main-2026-04-02-shift-1",
        tags: { q1: "Hard", q2: "Medium" },
        auditedAt: "2026-12-07T10:00:00.000Z",
      }),
    );

    const first = await fetchPyqDifficultyAudit("jee-main-2026-04-02-shift-1");

    expect(first).toEqual({
      paperId: "jee-main-2026-04-02-shift-1",
      locked: true,
      tags: { q1: "Hard", q2: "Medium" },
      auditedAt: "2026-12-07T10:00:00.000Z",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/audit-difficulty?paperId=jee-main-2026-04-02-shift-1",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );

    const second = await fetchPyqDifficultyAudit("jee-main-2026-04-02-shift-1");
    expect(second).toEqual(first);
    // A locked audit never flickers on repeat visits: no second request.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports an unaudited paper without caching it", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        locked: false,
        paperId: "jee-main-2026-04-02-shift-1",
        tags: null,
      }),
    );

    const audit = await fetchPyqDifficultyAudit("jee-main-2026-04-02-shift-1");

    expect(audit).toEqual({
      paperId: "jee-main-2026-04-02-shift-1",
      locked: false,
      tags: {},
    });

    await fetchPyqDifficultyAudit("jee-main-2026-04-02-shift-1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns null for a malformed or failed response", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ locked: true, tags: { q1: "Impossible" } }),
    );
    expect(await fetchPyqDifficultyAudit("paper-x")).toBeNull();

    fetchMock.mockResolvedValue(jsonResponse({ error: "boom" }, false, 500));
    expect(await fetchPyqDifficultyAudit("paper-x")).toBeNull();

    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await fetchPyqDifficultyAudit("paper-x")).toBeNull();
  });
});

describe("runPyqDifficultyAudit", () => {
  beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts every question with its resolved solution and locks the result", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        locked: true,
        alreadyAudited: false,
        paperId: "jee-main-2026-04-02-shift-1",
        tags: { q1: "Hard", q2: "Easy" },
        auditedAt: "2026-12-07T10:00:00.000Z",
      }),
    );

    const paper = makePaper();
    const audit = await runPyqDifficultyAudit(paper, {
      q1: { solution: "external solution 1" },
    });

    expect(audit).toEqual({
      paperId: "jee-main-2026-04-02-shift-1",
      locked: true,
      tags: { q1: "Hard", q2: "Easy" },
      auditedAt: "2026-12-07T10:00:00.000Z",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/audit-difficulty");
    expect(init.method).toBe("POST");
    const body = JSON.parse(String(init.body));
    expect(body.paperId).toBe("jee-main-2026-04-02-shift-1");
    expect(body.isPyq).toBe(true);
    expect(body.questions).toEqual([
      expect.objectContaining({
        id: "q1",
        subject: "Physics",
        type: "single",
        prompt: "Statement q1",
        solution: "external solution 1",
      }),
      expect.objectContaining({
        id: "q2",
        prompt: "Statement q2",
        solution: "",
      }),
    ]);
  });

  it("accepts an idempotent alreadyAudited response and caches it", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        locked: true,
        alreadyAudited: true,
        paperId: "jee-main-2026-04-02-shift-1",
        tags: { q1: "Medium", q2: "Hard" },
        auditedAt: "2026-01-01T00:00:00.000Z",
      }),
    );

    const audit = await runPyqDifficultyAudit(makePaper());
    expect(audit.locked).toBe(true);
    expect(audit.tags).toEqual({ q1: "Medium", q2: "Hard" });

    // The freshly locked audit is served from the local cache afterwards.
    const cached = await fetchPyqDifficultyAudit("jee-main-2026-04-02-shift-1");
    expect(cached?.tags).toEqual({ q1: "Medium", q2: "Hard" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws and never locks when the audit is partial or fails", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        locked: true,
        paperId: "jee-main-2026-04-02-shift-1",
        tags: { q1: "Hard" },
      }),
    );
    await expect(runPyqDifficultyAudit(makePaper())).rejects.toThrow(/incomplete/i);

    fetchMock.mockResolvedValue(
      jsonResponse({ error: "Gemini batch failed." }, false, 502),
    );
    await expect(runPyqDifficultyAudit(makePaper())).rejects.toThrow(
      /Gemini batch failed/,
    );

    fetchMock.mockRejectedValue(new Error("offline"));
    await expect(runPyqDifficultyAudit(makePaper())).rejects.toThrow(/offline/);

    // Nothing locked: a later fetch still asks the API.
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      jsonResponse({ locked: false, paperId: "jee-main-2026-04-02-shift-1", tags: null }),
    );
    const audit = await fetchPyqDifficultyAudit("jee-main-2026-04-02-shift-1");
    expect(audit?.locked).toBe(false);
  });
});
