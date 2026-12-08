import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { AttemptRecord, QuestionMetric } from "../lib/attempts";
import { buildIntervalMarks } from "../lib/attempts";
import { createSession } from "../lib/session";
import type { Paper, Question } from "../types";

/**
 * Analysis Dashboard component tests. Every storage/network module is mocked so
 * the dashboard renders from a fixture attempt only (no localStorage, no
 * Supabase, no IndexedDB, no live 99%ile fetch).
 */
const mocks = vi.hoisted(() => ({
  getAttemptRecord: vi.fn(),
  getPaperById: vi.fn(),
  getTestAttempt: vi.fn(),
  getMistake: vi.fn(),
  updateMistake: vi.fn(),
  addToRevisionNotebook: vi.fn(),
  notebookEntries: new Map<string, { id: string; notebookIds: string[] }>(),
  loadPaperSolutions: vi.fn(),
  fetchPyqDifficultyAudit: vi.fn(),
  runPyqDifficultyAudit: vi.fn(),
}));

vi.mock("../lib/attempts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/attempts")>();
  return { ...actual, getAttemptRecord: mocks.getAttemptRecord };
});

vi.mock("../lib/papers", () => ({
  getPaperById: mocks.getPaperById,
  loadPaperById: async () => null,
}));

vi.mock("../lib/indexedDb", () => ({ getPaper: async () => undefined }));

vi.mock("../lib/hostedPapers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/hostedPapers")>();
  return { ...actual, loadPaperSolutions: mocks.loadPaperSolutions };
});

vi.mock("../lib/supabase", () => ({
  getTestAttempt: mocks.getTestAttempt,
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: null, profile: null }),
}));

vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({ theme: "light" }),
}));

vi.mock("../lib/tex", () => ({
  MathText: ({ text }: { text: string }) => (
    <span data-math={text}>{text}</span>
  ),
  InlineMathText: ({ text }: { text: string }) => (
    <span data-math={text}>{text}</span>
  ),
}));

vi.mock("../lib/mistakesStore", () => ({
  DEFAULT_REVISION_NOTEBOOK: "revision",
  mistakeId: (testId: string, questionId: string) => `${testId}::${questionId}`,
  getMistake: mocks.getMistake,
  updateMistake: mocks.updateMistake,
  addToRevisionNotebook: mocks.addToRevisionNotebook,
}));

vi.mock("../lib/difficulty", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/difficulty")>();
  return {
    ...actual,
    fetchPyqDifficultyAudit: mocks.fetchPyqDifficultyAudit,
    runPyqDifficultyAudit: mocks.runPyqDifficultyAudit,
  };
});

vi.mock("../lib/fullscreen", () => ({
  enterFullscreen: async () => {},
}));

vi.mock("../components/layout/SiteHeader", () => ({
  SiteHeader: () => <header />,
}));

vi.mock("../components/account/AccountQuotaCard", () => ({
  AccountQuotaCard: () => null,
}));

vi.mock("../components/analysis/ScoreTrendChart", () => ({
  ScoreTrendChart: () => null,
}));

import AnalysisDashboard from "./AnalysisDashboard";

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
    paperId: "paper-1",
    title: "JEE Main 2026 - Test A",
    durationMinutes: 180,
    // A custom-PDF marking: the hero must use the shared split (+4 / -1), not
    // `marking.correct × correctCount` (which would read +5 here).
    marking: { correct: 5, incorrect: -2, unattempted: 0 },
    questions: [question("q1"), question("q2")],
  };
}

function officialPaper(): Paper {
  return {
    ...makePaper(),
    paperId: "jee-main-2026-04-02-shift-1",
    title: "JEE Main 2026 - 2nd April Shift 1 (Actual Paper)",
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
  const unattempted = metrics.filter((row) => row.status === "unattempted").length;
  const attempted = correct + incorrect;

  return {
    version: 1,
    attemptId: "attempt-1",
    testId: paper.paperId,
    testSource: "pyq",
    testTitle: paper.title,
    submittedAt: Date.now(),
    durationMinutes: paper.durationMinutes ?? 180,
    score: correct * 4 - incorrect,
    maxScore: 300,
    accuracy: attempted === 0 ? 0 : Math.round((correct / attempted) * 100),
    attempted,
    correct,
    incorrect,
    unattempted,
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
    subjectSplit: {
      Physics: {
        total: metrics.length,
        attempted,
        correct,
        incorrect,
        unattempted,
        timeSec: 600,
        maxScore: metrics.length * 4,
        score: correct * 4 - incorrect,
      },
      Chemistry: {
        total: 0,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        unattempted: 0,
        timeSec: 0,
        maxScore: 0,
        score: 0,
      },
      Mathematics: {
        total: 0,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        unattempted: 0,
        timeSec: 0,
        maxScore: 0,
        score: 0,
      },
    },
    questionMetrics: metrics,
    reattemptResults: {},
  };
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/analysis/:attemptId" element={<AnalysisDashboard />} />
        <Route path="/pyqs" element={<div>PYQ bank</div>} />
        <Route path="/analytics" element={<div>Analytics</div>} />
        <Route path="/dashboard" element={<div>Dashboard</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("AnalysisDashboard — URL tab routing (REQ-3.3)", () => {
  beforeEach(() => {
    const paper = makePaper();
    mocks.getAttemptRecord.mockReset();
    mocks.getAttemptRecord.mockReturnValue(
      attemptFor(paper, ["correct", "incorrect"]),
    );
    mocks.getPaperById.mockReset();
    mocks.getPaperById.mockReturnValue(paper);
    mocks.getTestAttempt.mockReset();
    mocks.getTestAttempt.mockResolvedValue(null);
    mocks.getMistake.mockReset();
    mocks.getMistake.mockResolvedValue(undefined);
    mocks.updateMistake.mockReset();
    mocks.updateMistake.mockResolvedValue(null);
    mocks.notebookEntries.clear();
    mocks.addToRevisionNotebook.mockReset();
    mocks.addToRevisionNotebook.mockImplementation(
      async (id: string) => {
        const entry = { id, notebookIds: ["revision"] };
        mocks.notebookEntries.set(id, entry);
        return entry;
      },
    );
    mocks.loadPaperSolutions.mockReset();
    mocks.loadPaperSolutions.mockResolvedValue(null);
    mocks.fetchPyqDifficultyAudit.mockReset();
    mocks.fetchPyqDifficultyAudit.mockResolvedValue(null);
    mocks.runPyqDifficultyAudit.mockReset();
    mocks.runPyqDifficultyAudit.mockResolvedValue({
      paperId: "paper-1",
      locked: true,
      tags: {},
      auditedAt: "2026-12-07T10:00:00.000Z",
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("falls back to the Overview panel for an unknown ?tab=", async () => {
    renderAt("/analysis/attempt-1?tab=foo");

    expect(await screen.findByText("Section Performance")).toBeTruthy();
    // Before the fix the body was blank: no panel guard matched "foo".
    expect(screen.queryByText("Question Timing Classification")).toBeNull();
  });

  it("renders the panel named by a valid ?tab=", async () => {
    renderAt("/analysis/attempt-1?tab=pacing");

    expect(await screen.findByText("Question Timing Classification")).toBeTruthy();
    expect(screen.queryByText("Section Performance")).toBeNull();
  });

  it("renders the hero split from scoreSplit, not from the paper marking", async () => {
    renderAt("/analysis/attempt-1");

    // 1 correct + 1 incorrect on a +4/-1 engine: positive +4, lost -1.
    expect(await screen.findByText("Positive: +4 | Lost: -1")).toBeTruthy();
  });

  it("labels the section toggle for the sections this paper actually has", async () => {
    renderAt("/analysis/attempt-1");

    expect(await screen.findByText("All Present Sections")).toBeTruthy();
    expect(screen.queryByText("All 6 Sections")).toBeNull();
  });

  it("exposes both gauge readings", async () => {
    renderAt("/analysis/attempt-1");

    expect((await screen.findAllByText("Productive Time")).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Accuracy" }));

    expect(await screen.findByText("Overall Accuracy")).toBeTruthy();
  });

  it("labels every heatmap tile Q<number> with no raw ids", async () => {
    renderAt("/analysis/attempt-1");

    expect(await screen.findByText("Time per Question")).toBeTruthy();

    const tiles = screen
      .getAllByRole("button")
      .filter((button) => /^Q\d+ \(/.test(button.getAttribute("title") ?? ""));

    expect(tiles).toHaveLength(2);
    for (const tile of tiles) {
      expect(tile.querySelector("span")?.textContent ?? "").toMatch(/^Q\d+$/);
    }
    expect(screen.queryByText(/jm_/)).toBeNull();
  });

  it("shows exact seconds on spacious heatmap tiles and still opens the solution", async () => {
    const paper = makePaper();
    paper.questions = [...paper.questions, question("q3")];
    const attempt = attemptFor(paper, ["correct", "incorrect", "unattempted"]);
    const times = [42, 75, 0];
    attempt.questionMetrics = attempt.questionMetrics.map((metric, index) => ({
      ...metric,
      timeSec: times[index],
    }));
    mocks.getPaperById.mockReturnValue(paper);
    mocks.getAttemptRecord.mockReturnValue(attempt);

    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn();
    try {
      renderAt("/analysis/attempt-1");

      expect(await screen.findByText("Time per Question")).toBeTruthy();

      const tiles = screen
        .getAllByRole("button")
        .filter((button) => /^Q\d+ \(/.test(button.getAttribute("title") ?? ""));
      expect(tiles).toHaveLength(3);

      const texts = tiles.map((tile) => (tile.textContent ?? "").replace(/\s+/g, ""));
      expect(texts[0]).toContain("Q1");
      expect(texts[0]).toContain("42s");
      expect(texts[1]).toContain("Q2");
      expect(texts[1]).toContain("1m15s");
      expect(texts[2]).toContain("0s");
      expect(tiles[0].getAttribute("title")).toContain("42s");
      expect(tiles[1].getAttribute("title")).toContain("1m 15s");
      expect(screen.queryByText("0m")).toBeNull();

      for (const tile of tiles) {
        expect(tile.className).toContain("overflow-hidden");
        expect(tile.className).toContain("min-h-[68px]");
      }
      const grid = tiles[0].parentElement;
      expect(grid?.className).toContain("lg:grid-cols-10");
      expect(grid?.className).toContain("gap-2.5");
      const questionLabel = tiles[0].querySelector("span") as HTMLElement | null;
      expect(questionLabel?.className).toContain("text-sm");
      expect(questionLabel?.className).toContain("sm:text-base");

      fireEvent.click(tiles[0]);
      expect(await screen.findByText("Question 1")).toBeTruthy();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("renders a Markdown solution table with every cell through MathText", async () => {
    const paper = makePaper();
    paper.questions[0] = {
      ...paper.questions[0],
      solution: "| Step | Value |\n| --- | --- |\n| $x$ | 4 |",
    };
    mocks.getPaperById.mockReturnValue(paper);
    mocks.getAttemptRecord.mockReturnValue(
      attemptFor(paper, ["correct", "incorrect"]),
    );

    renderAt("/analysis/attempt-1?tab=solutions");

    expect(await screen.findByRole("table")).toBeTruthy();
    for (const header of screen.getAllByRole("columnheader")) {
      expect(header.querySelector("[data-math]")).not.toBeNull();
    }

    const cell = screen.getByText("$x$").closest("td");
    expect(cell?.querySelector("[data-math]")?.getAttribute("data-math")).toBe(
      "$x$",
    );
  });

  it("renders an external solution with its key concept and diagram", async () => {
    mocks.loadPaperSolutions.mockResolvedValue({
      q1: {
        solution: "| Step | Value |\n| --- | --- |\n| $x$ | 4 |",
        solutionDiagrams: [
          "/diagrams/2026-04-02-s1/q1_sol.webp",
          "/diagrams/2026-04-02-s1/q1_sol_2.webp",
        ],
        keyConcept: "Impulse–momentum theorem",
      },
    });

    renderAt("/analysis/attempt-1?tab=solutions");

    expect(await screen.findByRole("table")).toBeTruthy();
    expect(screen.getByText(/Impulse–momentum theorem/)).toBeTruthy();

    const images = screen.getAllByRole("img") as HTMLImageElement[];
    const diagram = images.find(
      (image) => image.getAttribute("src") === "/diagrams/2026-04-02-s1/q1_sol.webp",
    );
    expect(diagram).toBeTruthy();
    expect(diagram?.getAttribute("loading")).toBe("lazy");
    expect(mocks.loadPaperSolutions).toHaveBeenCalledWith("paper-1");
  });

  it("falls back to the inline solution when no solutions file exists", async () => {
    const paper = makePaper();
    paper.questions[0] = {
      ...paper.questions[0],
      solution: "Inline worked solution",
    };
    mocks.getPaperById.mockReturnValue(paper);
    mocks.getAttemptRecord.mockReturnValue(
      attemptFor(paper, ["correct", "incorrect"]),
    );
    mocks.loadPaperSolutions.mockResolvedValue(null);

    renderAt("/analysis/attempt-1?tab=solutions");

    expect(await screen.findByText(/Inline worked solution/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("persists an error-tag click through updateMistake", async () => {
    renderAt("/analysis/attempt-1?tab=solutions");

    const tag = (
      await screen.findAllByRole("button", { name: "Conceptual Gap" })
    )[0];
    fireEvent.click(tag);

    expect(mocks.updateMistake).toHaveBeenCalledWith("paper-1::q1", {
      errorTag: "Conceptual Gap",
    });
  });

  it("hydrates an already-saved error tag on mount", async () => {
    mocks.getMistake.mockImplementation(async (id: string) =>
      id === "paper-1::q1" ? { errorTag: "Conceptual Gap" } : undefined,
    );

    renderAt("/analysis/attempt-1?tab=solutions");

    await waitFor(() => {
      expect(
        screen
          .getAllByRole("button", { name: "Conceptual Gap" })[0]
          .getAttribute("aria-pressed"),
      ).toBe("true");
    });
  });

  it("adds an unstored question to the revision notebook and stays hydrated", async () => {
    // A correct question has no Mistakes Hub record yet: getMistake is null.
    mocks.getMistake.mockImplementation(
      async (id: string) => mocks.notebookEntries.get(id),
    );

    const view = renderAt("/analysis/attempt-1?tab=solutions");
    const button = (
      await screen.findAllByRole("button", { name: "+ Add to Revision Notebook" })
    )[0];

    fireEvent.click(button);

    expect(
      await screen.findByRole("button", { name: "Added to Revision Notebook" }),
    ).toBeTruthy();
    expect(mocks.notebookEntries.get("paper-1::q1")?.notebookIds).toEqual([
      "revision",
    ]);
    expect(mocks.addToRevisionNotebook).toHaveBeenCalledWith(
      "paper-1::q1",
      expect.objectContaining({ questionId: "q1", testId: "paper-1" }),
    );
    const seed = mocks.addToRevisionNotebook.mock.calls[0]?.[1] as {
      questionSnapshot?: { questionNumber?: number; solution?: string };
    };
    expect(seed.questionSnapshot?.questionNumber).toBe(1);
    expect(seed.questionSnapshot?.solution).toBe("");

    view.unmount();
    renderAt("/analysis/attempt-1?tab=solutions");

    expect(
      await screen.findByRole("button", { name: "Added to Revision Notebook" }),
    ).toBeTruthy();
  });

  it("renders exactly one progress bar per timing category", async () => {
    renderAt("/analysis/attempt-1?tab=pacing");

    expect(await screen.findByText("Question Timing Classification")).toBeTruthy();

    for (const label of ["Rushed Wrong", "On-Pace Miss"]) {
      const row = screen.getByRole("button", { name: new RegExp(label) });
      expect(
        row.querySelectorAll('[data-testid="timing-progress"]'),
      ).toHaveLength(1);
    }
  });

  it("renders trophy-free multi-stop hero cards with large type", async () => {
    renderAt("/analysis/attempt-1");

    const scoreTitle = await screen.findByText("Total Score");
    const scoreCard = scoreTitle.closest("article");
    const percentileCard = screen.getByText("Est. Percentile").closest("article");

    expect(scoreCard?.className).toContain("bg-gradient-to-br");
    expect(percentileCard?.className).toContain("bg-gradient-to-br");
    expect(scoreCard?.className).toContain("from-blue-600");
    expect(percentileCard?.className).toContain("from-indigo-600");
    expect(scoreCard?.innerHTML).not.toContain("🏆");
    expect(document.body.textContent ?? "").not.toContain("🏆");

    const score = scoreCard?.querySelector(".text-5xl") as HTMLElement;
    expect(score.className).toContain("font-extrabold");
    expect(score.className).toContain("sm:text-6xl");
  });

  it("draws a green/red horseshoe and sub-minute mini-tiles", async () => {
    const paper = makePaper();
    const attempt = attemptFor(paper, ["correct", "incorrect"]);
    attempt.questionMetrics = attempt.questionMetrics.map((metric) => ({
      ...metric,
      timeSec: 25,
    }));
    attempt.timeSeconds = 50;
    attempt.durationSec = 50;
    mocks.getAttemptRecord.mockReturnValue(attempt);

    renderAt("/analysis/attempt-1");

    expect((await screen.findAllByText("25s")).length).toBeGreaterThanOrEqual(2);
    const gaugeCard = screen
      .getAllByText("Productive Time")[0]
      .closest("div.rounded-2xl");
    expect(gaugeCard?.textContent ?? "").not.toContain("0m");

    const ticks = screen
      .getAllByTestId("gauge-tick")
      .map((tick) => tick as unknown as SVGLineElement);
    const active = ticks.filter((tick) => tick.getAttribute("data-active") === "true");
    const remaining = ticks.filter(
      (tick) => tick.getAttribute("data-active") === "false",
    );

    expect(active.length).toBeGreaterThan(0);
    expect(remaining.length).toBeGreaterThan(0);
    for (const tick of active) expect(tick.getAttribute("stroke")).toBe("#10B981");
    for (const tick of remaining) expect(tick.getAttribute("stroke")).toBe("#EF4444");
    for (const tick of ticks) expect(tick.getAttribute("stroke")).not.toBe("#38BDF8");
  });

  it("removes the pacing flags banner from Time Analysis", async () => {
    renderAt("/analysis/attempt-1?tab=pacing");

    expect(await screen.findByText("Question Timing Classification")).toBeTruthy();
    expect(screen.queryByText(/pacing flags/i)).toBeNull();
  });

  it("hides Tag Questions for a custom uploaded PDF paper", async () => {
    const paper = makePaper();
    paper.paperId = "pdf-2f1c8a";
    paper.title = "Custom PDF Test";
    mocks.getPaperById.mockReturnValue(paper);
    mocks.getAttemptRecord.mockReturnValue(
      attemptFor(paper, ["correct", "incorrect"]),
    );

    renderAt("/analysis/attempt-1?tab=difficulty");

    expect(await screen.findByText("Difficulty Analysis")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Tag Questions|Tags Locked/ }),
    ).toBeNull();
    expect(mocks.fetchPyqDifficultyAudit).not.toHaveBeenCalled();
  });

  it("audits an official PYQ once, recomputes the split and freezes the button", async () => {
    const paper = officialPaper();
    mocks.getPaperById.mockReturnValue(paper);
    mocks.getAttemptRecord.mockReturnValue(
      attemptFor(paper, ["correct", "incorrect"]),
    );
    mocks.fetchPyqDifficultyAudit.mockResolvedValue({
      paperId: paper.paperId,
      locked: false,
      tags: {},
    });
    mocks.loadPaperSolutions.mockResolvedValue({
      q1: { solution: "Worked q1", solutionDiagrams: [] },
      q2: { solution: "Worked q2", solutionDiagrams: [] },
    });
    mocks.runPyqDifficultyAudit.mockResolvedValue({
      paperId: paper.paperId,
      locked: true,
      tags: { q1: "Hard", q2: "Hard" },
      auditedAt: "2026-12-07T10:00:00.000Z",
    });

    renderAt("/analysis/attempt-1?tab=difficulty");

    const tagButton = await screen.findByRole("button", { name: "Tag Questions" });
    fireEvent.click(tagButton);

    const locked = await screen.findByRole("button", { name: "Tags Locked" });
    expect((locked as HTMLButtonElement).disabled).toBe(true);
    expect(locked.getAttribute("aria-disabled")).toBe("true");
    expect(mocks.runPyqDifficultyAudit).toHaveBeenCalledWith(paper, {
      q1: { solution: "Worked q1", solutionDiagrams: [] },
      q2: { solution: "Worked q2", solutionDiagrams: [] },
    });

    // Both Easy questions are now frozen as Hard: the table recomputes at once.
    const hardRow = screen.getByText("Hard").closest("tr");
    expect((hardRow?.textContent ?? "").replace(/\s+/g, "")).toContain("Hard2");

    fireEvent.click(locked);
    expect(mocks.runPyqDifficultyAudit).toHaveBeenCalledTimes(1);
  });

  it("blocks Tag Questions until solutions cover at least 80% of the paper", async () => {
    const paper = officialPaper();
    mocks.getPaperById.mockReturnValue(paper);
    mocks.getAttemptRecord.mockReturnValue(
      attemptFor(paper, ["correct", "incorrect"]),
    );
    mocks.fetchPyqDifficultyAudit.mockResolvedValue({
      paperId: paper.paperId,
      locked: false,
      tags: {},
    });
    mocks.loadPaperSolutions.mockResolvedValue(null);

    renderAt("/analysis/attempt-1?tab=difficulty");

    const blocked = await screen.findByRole("button", {
      name: "Solutions Required to Tag",
    });
    expect((blocked as HTMLButtonElement).disabled).toBe(true);
    expect(blocked.getAttribute("title")).toContain("0/2 available");
    expect(
      screen.getByText("Upload solutions first (0/2 available)"),
    ).toBeTruthy();

    fireEvent.click(blocked);
    expect(mocks.runPyqDifficultyAudit).not.toHaveBeenCalled();
  });

  it("mounts an already-audited PYQ with frozen tags and no extra API call", async () => {
    const paper = officialPaper();
    mocks.getPaperById.mockReturnValue(paper);
    mocks.getAttemptRecord.mockReturnValue(
      attemptFor(paper, ["correct", "incorrect"]),
    );
    mocks.fetchPyqDifficultyAudit.mockResolvedValue({
      paperId: paper.paperId,
      locked: true,
      tags: { q1: "Hard", q2: "Hard" },
      auditedAt: "2026-12-07T10:00:00.000Z",
    });
    mocks.loadPaperSolutions.mockResolvedValue(null);

    renderAt("/analysis/attempt-1?tab=difficulty");

    const locked = await screen.findByRole("button", { name: "Tags Locked" });
    expect((locked as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.fetchPyqDifficultyAudit).toHaveBeenCalledWith(paper.paperId);

    const hardRow = screen.getByText("Hard").closest("tr");
    expect((hardRow?.textContent ?? "").replace(/\s+/g, "")).toContain("Hard2");

    fireEvent.click(locked);
    expect(mocks.runPyqDifficultyAudit).not.toHaveBeenCalled();
  });

  it("links the recovery card to the PYQ bank and analytics", async () => {
    mocks.getAttemptRecord.mockReturnValue(null);
    mocks.getTestAttempt.mockResolvedValue(null);

    renderAt("/analysis/missing");

    expect(await screen.findByText("Analysis unavailable")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Browse PYQ bank" }).getAttribute("href"),
    ).toBe("/pyqs");
    expect(
      screen.getByRole("link", { name: "Open analytics" }).getAttribute("href"),
    ).toBe("/analytics");
  });
});
