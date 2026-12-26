import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  normalizePaperSolutions,
  normalizeSolutionDiagramPath,
  resolveQuestionSolution,
  type QuestionSolution,
} from "./hostedPapers";

/**
 * Task 2.17 — external Solutions JSON. Hosted papers may ship a sidecar
 * (`/papers/solutions/<shift>.json`) whose diagram screenshots live under
 * `/diagrams/<shift>/`; a missing file must fall back to inline solutions.
 */

const BASE = "/diagrams/2026-04-02-s1";

describe("normalizeSolutionDiagramPath", () => {
  it("prefixes a bare filename with the paper's diagram base", () => {
    expect(normalizeSolutionDiagramPath("q32_sol.webp", BASE)).toBe(
      "/diagrams/2026-04-02-s1/q32_sol.webp",
    );
    expect(normalizeSolutionDiagramPath("q32_sol.webp", `${BASE}/`)).toBe(
      "/diagrams/2026-04-02-s1/q32_sol.webp",
    );
  });

  it("keeps an already root-relative path unchanged", () => {
    expect(normalizeSolutionDiagramPath("/diagrams/other/q1.webp", BASE)).toBe(
      "/diagrams/other/q1.webp",
    );
    expect(normalizeSolutionDiagramPath("/diagrams/other/q1.webp")).toBe(
      "/diagrams/other/q1.webp",
    );
  });

  it("rejects empty strings", () => {
    expect(normalizeSolutionDiagramPath("", BASE)).toBe("");
    expect(normalizeSolutionDiagramPath("   ", BASE)).toBe("");
  });

  it("makes a bare path root-relative when no base is given", () => {
    expect(normalizeSolutionDiagramPath("solutions/q1.webp")).toBe(
      "/solutions/q1.webp",
    );
  });
});

describe("normalizePaperSolutions", () => {
  it("reads a keyed map with string and object entries", () => {
    const map = normalizePaperSolutions({
      diagramBasePath: BASE,
      solutions: {
        jm_q1: {
          solution: "Step 1",
          keyConcept: "Impulse",
          diagramRef: "q1_sol.webp",
        },
        "32": "Just text",
        broken: 42,
      },
    });

    expect(map.jm_q1).toEqual({
      solution: "Step 1",
      solutionDiagrams: ["/diagrams/2026-04-02-s1/q1_sol.webp"],
      keyConcept: "Impulse",
    });
    expect(map["32"]).toEqual({ solution: "Just text", solutionDiagrams: [] });
    expect(map.broken).toBeUndefined();
  });

  it("reads an array under `questions` and keys it by id and number", () => {
    const map = normalizePaperSolutions(
      {
        questions: [
          {
            id: "jm_q1",
            questionNumber: 1,
            solution: "A",
            diagramRefs: ["a.webp", "/diagrams/b.webp"],
          },
          { questionNumber: 3, solution: "C" },
        ],
      },
      BASE,
    );

    expect(map.jm_q1).toEqual({
      solution: "A",
      solutionDiagrams: ["/diagrams/2026-04-02-s1/a.webp", "/diagrams/b.webp"],
    });
    expect(map["1"]).toEqual(map.jm_q1);
    expect(map["3"]).toEqual({ solution: "C", solutionDiagrams: [] });
  });

  it("reads an array under `solutions`", () => {
    const map = normalizePaperSolutions({
      solutions: [{ id: "q7", solution: "Seven" }],
    });

    expect(map.q7.solution).toBe("Seven");
  });

  it("never throws on malformed JSON shapes", () => {
    for (const raw of [null, undefined, "bad", 5, { solutions: 5 }, { solutions: [null, 1] }]) {
      expect(normalizePaperSolutions(raw)).toEqual({});
    }
  });
});

describe("resolveQuestionSolution", () => {
  const byId: QuestionSolution = {
    solution: "by id",
    solutionDiagrams: [],
  };
  const byNumber: QuestionSolution = {
    solution: "by number",
    solutionDiagrams: ["/diagrams/x.webp"],
  };
  const map = { jm_q1: byId, "1": byNumber };

  it("prefers the question id over its number", () => {
    expect(
      resolveQuestionSolution(map, {
        id: "jm_q1",
        questionNumber: 1,
        solution: "inline",
      }),
    ).toBe(byId);
  });

  it("falls back to the stringified question number", () => {
    expect(
      resolveQuestionSolution(map, {
        id: "missing",
        questionNumber: 1,
        solution: "inline",
      }),
    ).toBe(byNumber);
  });

  it("falls back to the inline solution with no diagrams", () => {
    expect(
      resolveQuestionSolution(null, {
        id: "jm_q9",
        questionNumber: 9,
        solution: "inline",
      }),
    ).toEqual({ solution: "inline", solutionDiagrams: [] });
  });
});

describe("loadPaperSolutions", () => {
  const paperId = "jee-main-2026-04-02-shift-1";

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function loadModule() {
    return import("./hostedPapers");
  }

  it("fetches the manifest path once and normalizes the payload", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        solutions: {
          jm_q1: { solution: "Loaded", diagramRef: "q1_sol.webp" },
        },
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const { loadPaperSolutions } = await loadModule();
    const first = await loadPaperSolutions(paperId);
    const second = await loadPaperSolutions(paperId);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/solutions/2026-apr-02-s1-solutions.json",
      { cache: "no-cache" },
    );
    expect(first?.jm_q1).toEqual({
      solution: "Loaded",
      solutionDiagrams: ["/diagrams/2026-apr-02-s1/q1_sol.webp"],
    });
    expect(second).toBe(first);
  });

  it("shares concurrent requests and permits retry after failure", async () => {
    let resolveFetch!: (value: { ok: boolean; json: () => Promise<unknown> }) => void;
    const fetchMock = vi.fn(() => new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve) => { resolveFetch = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    const { loadPaperSolutions } = await loadModule();
    const first = loadPaperSolutions(paperId);
    const second = loadPaperSolutions(paperId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveFetch({ ok: false, json: async () => ({}) });
    expect(await Promise.all([first, second])).toEqual([null, null]);
    const retry = loadPaperSolutions(paperId);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    resolveFetch({ ok: true, json: async () => ({ solutions: { jm_q1: { solution: "Loaded" } } }) });
    expect((await retry)?.jm_q1.solution).toBe("Loaded");
  });

  it("returns null for a 404 and a network failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, json: async () => ({}) })),
    );
    const { loadPaperSolutions } = await loadModule();
    expect(await loadPaperSolutions(paperId)).toBeNull();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    expect(await loadPaperSolutions(paperId)).toBeNull();
  });

  it("returns null without fetching for a paper with no solutions file", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { loadPaperSolutions } = await loadModule();
    expect(await loadPaperSolutions("samplePyq")).toBeNull();
    expect(await loadPaperSolutions("custom-pdf-123")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
