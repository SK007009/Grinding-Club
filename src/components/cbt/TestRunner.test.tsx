import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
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
import { NumericKeypad } from "./NumericKeypad";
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
  fullscreen: { active: false },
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
  isFullscreen: () => mocks.fullscreen.active,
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

function renderPaper(paper: Paper) {
  return render(
    <MemoryRouter initialEntries={["/test/" + paper.paperId]}>
      <Routes>
        <Route
          path="/test/:testId"
          element={<CbtTestRunner paper={paper} candidateName="Aspirant" />}
        />
        <Route path="/analysis/:attemptId" element={<div>Analysis ready</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderRunner() {
  return renderPaper(PAPER);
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

describe("section tabs — only sections that carry questions", () => {
  afterEach(() => {
    cleanup();
  });

  it("hides the empty Numerical tab and still mounts the paper", async () => {
    renderPaper({ ...PAPER, paperId: "paper-physics-single-only" });

    expect(
      await screen.findByRole("button", { name: "Submit" }),
    ).toBeTruthy();
    expect(screen.queryByText("Physics Numerical")).toBeNull();
    expect(screen.queryByText("Chemistry Numerical")).toBeNull();
  });

  it("keeps the empty-paper fallback when no section has questions", async () => {
    renderPaper({ ...PAPER, paperId: "paper-empty", questions: [] });

    expect(
      await screen.findByText("This paper has no questions yet."),
    ).toBeTruthy();
  });
});

describe("marking strip and global Question No. parity", () => {
  afterEach(() => {
    cleanup();
  });

  function fixture(id: string, overrides: Partial<Question> = {}): Question {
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
      ...overrides,
    };
  }

  it("prints +4 and -1.0 on the numerical marking strip", async () => {
    renderPaper({
      ...PAPER,
      paperId: "paper-numerical",
      questions: [
        fixture("n1", {
          type: "numerical",
          options: undefined,
          correctAnswer: "36",
        }),
      ],
    });

    await screen.findByRole("button", { name: "Submit" });

    const strip = screen.getByText(/Marks for correct answer:/);
    expect(strip.textContent).toBe(
      "Marks for correct answer: +4 | Negative Marks: -1.0",
    );
  });

  it("numbers a cross-section question globally (Question No. 3)", async () => {
    renderPaper({
      ...PAPER,
      paperId: "paper-multi-subject",
      questions: [
        fixture("p1", { subject: "Physics" }),
        fixture("c1", { subject: "Chemistry" }),
        fixture("m1", { subject: "Mathematics" }),
      ],
    });

    await screen.findByRole("button", { name: "Submit" });
    fireEvent.click(screen.getByRole("button", { name: "Save & Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Save & Next" }));

    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading.textContent).toContain("Question No. 3");
    expect(heading.textContent).not.toContain("#q");
    expect(screen.queryByText(/#q\d/)).toBeNull();
  });

  it("uses the authored questionNumber when the paper carries one", async () => {
    renderPaper({
      ...PAPER,
      paperId: "paper-authored-number",
      questions: [fixture("a1", { questionNumber: 21 })],
    });

    await screen.findByRole("button", { name: "Submit" });

    expect(screen.getByRole("heading", { level: 2 }).textContent).toContain(
      "Question No. 21",
    );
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

describe("palette / keypad / full-screen regression lock (Task 1.14)", () => {
  beforeEach(() => {
    // Every test starts with no stored `cbt_active_*` resume slot.
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    mocks.fullscreen.active = false;
  });

  function fixture(id: string, overrides: Partial<Question> = {}): Question {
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
      ...overrides,
    };
  }

  const TWO_QUESTIONS: Paper = {
    ...PAPER,
    paperId: "paper-two-questions",
    questions: [fixture("r1"), fixture("r2")],
  };

  it("Save & Next keeps the selected option and advances", async () => {
    renderPaper(TWO_QUESTIONS);
    await screen.findByRole("button", { name: "Submit" });

    fireEvent.click(screen.getByRole("radio", { name: "2" }));
    fireEvent.click(screen.getByRole("button", { name: "Save & Next" }));

    expect(screen.getByRole("heading", { level: 2 }).textContent).toContain(
      "Question No. 2",
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Question 1: Answered/ }),
    );

    expect(
      (screen.getByRole("radio", { name: "2" }) as HTMLInputElement).checked,
    ).toBe(true);
  });

  it("Clear Response turns Answered into Not Answered", async () => {
    renderPaper(TWO_QUESTIONS);
    await screen.findByRole("button", { name: "Submit" });

    fireEvent.click(screen.getByRole("radio", { name: "2" }));
    expect(
      screen.getByRole("button", { name: /Question 1: Answered/ }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear Response" }));

    expect(
      screen.getByRole("button", { name: /Question 1: Not Answered/ }),
    ).toBeTruthy();
  });

  it("Clear Response turns Answered & Marked into Marked for Review", async () => {
    renderPaper(TWO_QUESTIONS);
    await screen.findByRole("button", { name: "Submit" });

    fireEvent.click(screen.getByRole("radio", { name: "2" }));
    fireEvent.click(screen.getByRole("button", { name: "Bookmark" }));
    expect(
      screen.getByRole("button", { name: /Question 1: Answered & Marked/ }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear Response" }));

    expect(
      screen.getByRole("button", { name: /Question 1: Marked for Review/ }),
    ).toBeTruthy();
  });

  it("rejects 1.2.3, accepts -1.5 and clears to null", () => {
    function KeypadHost() {
      const [value, setValue] = useState<string | null>(null);
      return (
        <>
          <NumericKeypad value={value} onChange={setValue} />
          <div data-testid="keypad-value">{value ?? "null"}</div>
        </>
      );
    }

    render(<KeypadHost />);
    const value = () => screen.getByTestId("keypad-value").textContent;
    const press = (key: string) =>
      fireEvent.click(screen.getByRole("button", { name: key }));

    for (const key of ["1", ".", "2", ".", "3"]) press(key);
    // The second decimal point is rejected; the digits still land.
    expect(value()).toBe("1.23");
    expect(value()).not.toContain("1.2.3");

    press("Clear");
    expect(value()).toBe("null");

    for (const key of ["-", "1", ".", "5"]) press(key);
    expect(value()).toBe("-1.5");
  });

  it("flips the Full Screen label when fullscreenchange fires", async () => {
    renderPaper(TWO_QUESTIONS);
    await screen.findByRole("button", { name: "Submit" });

    expect(
      screen.getByRole("button", { name: "Full Screen" }),
    ).toBeTruthy();

    act(() => {
      mocks.fullscreen.active = true;
      document.dispatchEvent(new Event("fullscreenchange"));
    });

    expect(
      screen.getByRole("button", { name: "Exit Full Screen" }),
    ).toBeTruthy();

    act(() => {
      mocks.fullscreen.active = false;
      document.dispatchEvent(new Event("fullscreenchange"));
    });

    expect(
      screen.getByRole("button", { name: "Full Screen" }),
    ).toBeTruthy();
  });
});
