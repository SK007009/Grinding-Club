import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Paper, Question, QuestionStatus } from "../../types";
import type { RunnerSection } from "../../lib/sections";
import { createSession } from "../../lib/session";
import { SubmitConfirmModal } from "./SubmitConfirmModal";

/**
 * Task 1.6 — a failed submit must be retryable. `submittingRef` is reset
 * ONLY in `catch` (never in `finally`), so a successful submit stays locked
 * while a throw gives the candidate their Submit button back.
 */

const mocks = vi.hoisted(() => ({
  buildAttemptRecord: vi.fn(),
  saveAttemptRecord: vi.fn(),
  saveMistakesFromAttempt: vi.fn(),
  saveTestAttempt: vi.fn(),
}));

vi.mock("../../lib/attempts", () => ({
  buildAttemptRecord: mocks.buildAttemptRecord,
  saveAttemptRecord: mocks.saveAttemptRecord,
  toNewTestAttempt: () => ({}),
  // Keep the real local-first contract so the retry test still exercises it.
  persistAttemptRecord: (
    record: unknown,
    writers: { local: (entry: unknown) => void },
  ) => {
    writers.local(record);
    return { local: true, indexedDb: Promise.resolve(true) };
  },
}));

vi.mock("../../lib/indexedDb", () => ({
  saveAttempt: async () => {},
}));

vi.mock("../../lib/supabase", () => ({
  saveTestAttempt: mocks.saveTestAttempt,
}));

vi.mock("../../lib/mistakesStore", () => ({
  saveMistakesFromAttempt: mocks.saveMistakesFromAttempt,
}));

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ profile: null, user: null }),
}));

vi.mock("../../lib/fullscreen", () => ({
  isFullscreen: () => false,
  exitFullscreen: async () => {},
  toggleFullscreen: async () => {},
}));

vi.mock("../../lib/tex", () => ({
  MathText: ({ text }: { text: string }) => <>{text}</>,
  InlineMathText: ({ text }: { text: string }) => <>{text}</>,
}));

import { CbtTestRunner } from "./TestRunner";


const PAPER: Paper = {
  paperId: "paper-1",
  title: "JEE Main 2026 - 2nd April Shift 1",
  durationMinutes: 180,
  marking: { correct: 4, incorrect: -1, unattempted: 0 },
  questions: [
    {
      id: "q1",
      subject: "Physics",
      type: "single",
      chapter: "Kinematics",
      difficulty: "Easy",
      question: "The SI unit of speed is",
      options: [
        { id: "A", text: "m/s" },
        { id: "B", text: "m/s^2" },
        { id: "C", text: "N" },
        { id: "D", text: "J" },
      ],
      correctAnswer: "A",
      solution: "Speed is distance over time.",
    },
  ],
};

function renderRunner() {
  return render(
    <MemoryRouter initialEntries={["/test/paper-1"]}>
      <Routes>
        <Route
          path="/test/:testId"
          element={<CbtTestRunner paper={PAPER} candidateName="Aspirant" />}
        />
        <Route path="/analysis/:attemptId" element={<div>Analysis ready</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function submitOnce() {
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Yes, Submit Test" }),
  );
}

describe("submitTest — a failed submit stays retryable (A3)", () => {
  beforeEach(() => {
    mocks.buildAttemptRecord.mockReset();
    mocks.buildAttemptRecord.mockReturnValue({ attemptId: "attempt-1" });
    mocks.saveAttemptRecord.mockReset();
    mocks.saveAttemptRecord.mockResolvedValue(undefined);
    mocks.saveMistakesFromAttempt.mockReset();
    mocks.saveMistakesFromAttempt.mockResolvedValue(undefined);
    mocks.saveTestAttempt.mockReset();
    mocks.saveTestAttempt.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
  });

  it("lets the candidate submit again after a persistence failure", async () => {
    mocks.saveAttemptRecord.mockImplementationOnce(() => {
      throw new Error("storage unavailable");
    });

    renderRunner();
    await screen.findByRole("button", { name: "Submit" });

    await submitOnce();
    await waitFor(() =>
      expect(mocks.saveAttemptRecord).toHaveBeenCalledTimes(1),
    );

    // The throw reset the runner instead of leaving it stuck on
    // "submitting", so the candidate can press Submit again.
    const retry = await screen.findByRole("button", { name: "Submit" });
    fireEvent.click(retry);
    fireEvent.click(
      await screen.findByRole("button", { name: "Yes, Submit Test" }),
    );

    await waitFor(() =>
      expect(mocks.saveAttemptRecord).toHaveBeenCalledTimes(2),
    );
    expect(await screen.findByText("Analysis ready")).toBeTruthy();
  });
});

describe("SubmitConfirmModal — per-section 5-state counts", () => {
  afterEach(() => {
    cleanup();
  });

  const questions: Question[] = [
    { ...PAPER.questions[0], id: "q1" },
    { ...PAPER.questions[0], id: "q2" },
    { ...PAPER.questions[0], id: "q3" },
    {
      ...PAPER.questions[0],
      id: "q4",
      subject: "Mathematics",
      type: "numerical",
      options: undefined,
    },
  ];

  const sections: RunnerSection[] = [
    {
      id: "physics-a",
      subject: "Physics",
      part: "A",
      label: "Physics Single Correct",
      type: "single",
      questions: questions.slice(0, 3),
      startIndex: 0,
      maxMarks: 12,
    },
    {
      id: "maths-b",
      subject: "Mathematics",
      part: "B",
      label: "Mathematics Numerical",
      type: "numerical",
      questions: questions.slice(3),
      startIndex: 3,
      maxMarks: 4,
    },
  ];

  const statuses: Record<string, QuestionStatus> = {
    q1: "answeredMarked",
    q2: "marked",
    q3: "notAnswered",
    q4: "answered",
  };

  function renderModal() {
    return render(
      <SubmitConfirmModal
        paperTitle="JEE Main Test"
        sections={sections}
        session={createSession({ ...PAPER, questions })}
        statuses={statuses}
        timeLeftSeconds={3600}
        onCancel={() => {}}
        onConfirm={() => {}}
      />,
    );
  }

  it("shows per-section Total / Answered / Ans & Marked / Not Answered / Marked / Not Visited", () => {
    renderModal();

    const physics = screen.getByRole("row", { name: /Physics/ });
    const cells = within(physics)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);

    expect(cells).toEqual([
      "Physics Single Correct",
      "3", // Total
      "0", // Answered
      "1", // Answered & Marked (q1)
      "1", // Not Answered (q3)
      "1", // Marked for Review (q2)
      "0", // Not Visited
    ]);

    const maths = screen.getByRole("row", { name: /Mathematics/ });
    const mathsCells = within(maths)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);

    expect(mathsCells).toEqual([
      "Mathematics Numerical",
      "1",
      "1", // q4 answered
      "0",
      "0",
      "0",
      "0",
    ]);
  });

  it("reconciles the five states with the section total", () => {
    renderModal();

    for (const row of [
      screen.getByRole("row", { name: /Physics/ }),
      screen.getByRole("row", { name: /Mathematics/ }),
    ]) {
      const values = within(row)
        .getAllByRole("cell")
        .slice(1)
        .map((cell) => Number(cell.textContent));
      const [total, ...states] = values;

      expect(states.reduce((sum, value) => sum + value, 0)).toBe(total);
    }
  });

  it("no longer stands the old Attempted / Unattempted row in for Not Answered", () => {
    renderModal();

    expect(screen.queryByText("Attempted")).toBeNull();
    expect(screen.queryByText("Unattempted")).toBeNull();
  });
});
