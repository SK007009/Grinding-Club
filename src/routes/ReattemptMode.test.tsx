import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { AttemptRecord } from "../lib/attempts";
import { buildAttemptRecord } from "../lib/attempts";
import { evaluate } from "../lib/scoring";
import { createSession } from "../lib/session";
import type { Paper, Question } from "../types";

/**
 * Clean Re-Attempt Mode tests. `lib/attempts` is mocked only for the record
 * lookup, so the route can be asserted to go through `getAttemptRecord`
 * instead of parsing `cbt_attempts_history` itself.
 */
const mocks = vi.hoisted(() => ({
  getAttemptRecord: vi.fn(),
  getPaperById: vi.fn(),
  getDifficultyOverrides: vi.fn(),
  recordReattemptOutcome: vi.fn(),
  addToRevisionNotebook: vi.fn(),
  getMistake: vi.fn(),
  loadPaperSolutions: vi.fn(),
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

vi.mock("../lib/difficulty", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/difficulty")>();
  return { ...actual, getDifficultyOverrides: mocks.getDifficultyOverrides };
});

vi.mock("../lib/mistakesStore", () => ({
  DEFAULT_REVISION_NOTEBOOK: "revision",
  mistakeId: (testId: string, questionId: string) => `${testId}::${questionId}`,
  addToRevisionNotebook: mocks.addToRevisionNotebook,
  recordReattemptOutcome: mocks.recordReattemptOutcome,
  getMistake: mocks.getMistake,
}));

vi.mock("../lib/hostedPapers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/hostedPapers")>();
  return { ...actual, loadPaperSolutions: mocks.loadPaperSolutions };
});

vi.mock("../lib/tex", () => ({
  MathText: ({ text }: { text: string }) => <>{text}</>,
  InlineMathText: ({ text }: { text: string }) => <>{text}</>,
}));

vi.mock("../components/layout/SiteHeader", () => ({
  SiteHeader: () => <header />,
}));

import ReattemptMode from "./ReattemptMode";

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
    solution: "Because A.",
  };
}

function makePaper(): Paper {
  return {
    paperId: "paper-1",
    title: "JEE Main 2026 - Test A",
    durationMinutes: 180,
    marking: { correct: 4, incorrect: -1, unattempted: 0 },
    questions: [question("q1"), question("q2")],
  };
}

function makeAttempt(paper: Paper): AttemptRecord {
  const session = createSession(paper, 1_000_000);
  return buildAttemptRecord(paper, session, evaluate(paper, session));
}

function revealedAttempt(paper: Paper): AttemptRecord {
  const base = makeAttempt(paper);
  return {
    ...base,
    reattemptResults: {
      [base.attemptId]: {
        attemptId: base.attemptId,
        submittedAt: Date.now(),
        score: 0,
        maxScore: 300,
        correct: 0,
        incorrect: 0,
        unattempted: paper.questions.length,
        timeSeconds: 0,
        marksGained: 0,
        answers: {
          q1: {
            answer: null,
            status: "unattempted",
            timeSec: 0,
            errorTag: null,
          },
        },
      },
    },
  };
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/analysis/:attemptId/reattempt"
          element={<ReattemptMode />}
        />
        <Route path="/analysis/:attemptId" element={<div>Analysis</div>} />
        <Route path="/test/:testId" element={<div>Runner</div>} />
        <Route path="/pyqs" element={<div>PYQ bank</div>} />
        <Route path="/dashboard" element={<div>Dashboard</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ReattemptMode — attempt hydration (REQ-1.1)", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.getAttemptRecord.mockReset();
    mocks.getPaperById.mockReset();
    mocks.getDifficultyOverrides.mockReset();
    mocks.getDifficultyOverrides.mockReturnValue({});
    mocks.recordReattemptOutcome.mockReset();
    mocks.recordReattemptOutcome.mockResolvedValue(null);
    mocks.addToRevisionNotebook.mockReset();
    mocks.addToRevisionNotebook.mockResolvedValue(null);
    mocks.getMistake.mockReset();
    mocks.getMistake.mockResolvedValue(undefined);
    mocks.loadPaperSolutions.mockReset();
    mocks.loadPaperSolutions.mockResolvedValue(null);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("resolves the attempt through getAttemptRecord, never raw storage", async () => {
    const paper = makePaper();
    const attempt = makeAttempt(paper);
    mocks.getAttemptRecord.mockReturnValue(attempt);
    mocks.getPaperById.mockReturnValue(paper);

    const getItem = vi.spyOn(Storage.prototype, "getItem");
    renderAt(`/analysis/${attempt.attemptId}/reattempt`);

    expect(
      await screen.findByText("JEE Main 2026 - Test A"),
    ).toBeTruthy();
    expect(mocks.getAttemptRecord).toHaveBeenCalledWith(attempt.attemptId);
    expect(
      getItem.mock.calls.filter(([key]) => key === "cbt_attempts_history"),
    ).toHaveLength(0);
  });

  it("keeps the external solution hidden until Reveal, then shows text and diagram", async () => {
    const paper = makePaper();
    const attempt = makeAttempt(paper);
    mocks.getAttemptRecord.mockReturnValue(attempt);
    mocks.getPaperById.mockReturnValue(paper);
    mocks.loadPaperSolutions.mockResolvedValue({
      q1: {
        solution: "External reattempt solution",
        solutionDiagrams: ["/diagrams/2026-04-02-s1/q1_sol.webp"],
      },
    });

    renderAt(`/analysis/${attempt.attemptId}/reattempt`);

    expect(await screen.findByText("JEE Main 2026 - Test A")).toBeTruthy();
    expect(screen.queryByText(/External reattempt solution/)).toBeNull();
    expect(
      document.querySelector('img[src="/diagrams/2026-04-02-s1/q1_sol.webp"]'),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Skip / Reveal" }));

    expect(await screen.findByText(/External reattempt solution/)).toBeTruthy();
    expect(
      document.querySelector('img[src="/diagrams/2026-04-02-s1/q1_sol.webp"]'),
    ).not.toBeNull();
  });

  it("restores a saved revision-notebook flag as disabled", async () => {
    const paper = makePaper();
    const attempt = revealedAttempt(paper);
    mocks.getAttemptRecord.mockReturnValue(attempt);
    mocks.getPaperById.mockReturnValue(paper);
    mocks.getMistake.mockImplementation(async (id: string) =>
      id === "paper-1::q1" ? { notebookIds: ["revision"] } : undefined,
    );

    renderAt(`/analysis/${attempt.attemptId}/reattempt`);

    const button = await screen.findByRole("button", {
      name: "Added to Revision Notebook",
    });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(mocks.getMistake).toHaveBeenCalledWith("paper-1::q1");
  });

  it("leaves the notebook button enabled without a saved flag", async () => {
    const paper = makePaper();
    const attempt = revealedAttempt(paper);
    mocks.getAttemptRecord.mockReturnValue(attempt);
    mocks.getPaperById.mockReturnValue(paper);

    renderAt(`/analysis/${attempt.attemptId}/reattempt`);

    const button = await screen.findByRole("button", {
      name: "+ Add to Revision Notebook",
    });
    expect(button.hasAttribute("disabled")).toBe(false);
  });

  it("shows the recovery card for an unknown attempt id", async () => {
    mocks.getAttemptRecord.mockReturnValue(null);

    renderAt("/analysis/missing/reattempt");

    expect(await screen.findByText("Re-attempt unavailable")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Back to analysis" }).getAttribute("href"),
    ).toBe("/analysis/missing");
    expect(
      screen.getByRole("link", { name: "Browse PYQ bank" }).getAttribute("href"),
    ).toBe("/pyqs");
  });
});
