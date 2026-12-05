import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Paper } from "../../types";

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
