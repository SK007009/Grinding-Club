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
  mistakeId: (testId: string, questionId: string) => `${testId}::${questionId}`,
  getMistake: mocks.getMistake,
  updateMistake: mocks.updateMistake,
  addToRevisionNotebook: async () => null,
}));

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
