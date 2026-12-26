import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { MistakeEntry } from "../lib/mistakesStore";

const mocks = vi.hoisted(() => ({
  listMistakes: vi.fn(),
  updateMistake: vi.fn(),
  deleteMistake: vi.fn(),
  restoreDeletedMistake: vi.fn(),
  syncMistakeEntries: vi.fn(),
  listNotebooks: vi.fn(),
  createCustomNotebook: vi.fn(),
  deleteCustomNotebook: vi.fn(),
  recordReattemptOutcome: vi.fn(),
  loadPaperSolutions: vi.fn(),
  theme: "dark" as "dark" | "light",
  profile: null as null | {
    id: string;
    email: string | null;
    full_name: string | null;
    plan_tier: "free" | "pro";
    pdf_parses_used: number;
    pdf_parse_limit: number;
    created_at: string;
  },
}));

vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: false,
  isProProfile: (profile: { plan_tier?: string } | null) =>
    profile?.plan_tier === "pro",
  supabase: {},
}));

vi.mock("../lib/mistakesStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/mistakesStore")>();
  return {
    ...actual,
    listMistakes: mocks.listMistakes,
    updateMistake: mocks.updateMistake,
    deleteMistake: mocks.deleteMistake,
    restoreDeletedMistake: mocks.restoreDeletedMistake,
    syncMistakeEntries: mocks.syncMistakeEntries,
    listNotebooks: mocks.listNotebooks,
    createCustomNotebook: mocks.createCustomNotebook,
    deleteCustomNotebook: mocks.deleteCustomNotebook,
    recordReattemptOutcome: mocks.recordReattemptOutcome,
  };
});

vi.mock("../lib/hostedPapers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/hostedPapers")>();
  return { ...actual, loadPaperSolutions: mocks.loadPaperSolutions };
});

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    session: null,
    profile: mocks.profile,
    loading: false,
    signOut: vi.fn(),
    refreshProfile: vi.fn(),
    openAuthModal: vi.fn(),
    closeAuthModal: vi.fn(),
  }),
}));

vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: mocks.theme,
    setTheme: vi.fn(),
    toggleTheme: vi.fn(),
  }),
}));

vi.mock("../components/paywall/PaywallProvider", () => ({
  usePaywall: () => ({ showPaywall: vi.fn(), hidePaywall: vi.fn() }),
}));

vi.mock("../lib/tex", () => ({
  MathText: ({ text }: { text: string }) => (
    <span data-testid="math-text">{text}</span>
  ),
  InlineMathText: ({ text }: { text: string }) => <span>{text}</span>,
}));

import MistakesHub from "./MistakesHub";

function makeEntry(overrides: Partial<MistakeEntry> = {}): MistakeEntry {
  return {
    id: "paper::q1",
    questionId: "jm_2026_04_02_s1_q01",
    testId: "paper",
    testTitle: "Mechanics Paper",
    subject: "Physics",
    chapter: "Kinematics",
    difficulty: "Medium",
    questionNumber: 1,
    questionSnapshot: {
      statement: "A body moves",
      options: [],
      correctAnswer: "B",
      diagramRef: null,
      questionNumber: 1,
      solution: "",
    },
    wrongCount: 1,
    lastStatus: "incorrect",
    errorTag: null,
    masteryStatus: "active",
    notebookIds: [],
    personalNote: "",
    updatedAt: 100,
    ...overrides,
  };
}

function renderHub() {
  return render(
    <MemoryRouter initialEntries={["/mistakes"]}>
      <MistakesHub />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.profile = null;
  mocks.listMistakes.mockResolvedValue([]);
  mocks.listNotebooks.mockReturnValue([]);
  mocks.updateMistake.mockResolvedValue(null);
  mocks.deleteMistake.mockResolvedValue(true);
  mocks.restoreDeletedMistake.mockImplementation(async (entry) => entry);
  mocks.syncMistakeEntries.mockResolvedValue(undefined);
  mocks.recordReattemptOutcome.mockResolvedValue(null);
  mocks.loadPaperSolutions.mockResolvedValue(null);
  mocks.theme = "dark";
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Task 4.7 — /mistakes shell, summary and empty state", () => {
  it("renders the brand and live summary counts", async () => {
    mocks.listMistakes.mockResolvedValue([
      makeEntry({
        id: "a",
        errorTag: "Conceptual Gap",
        notebookIds: ["revision"],
      }),
      makeEntry({ id: "b", errorTag: null, masteryStatus: "mastered" }),
      makeEntry({ id: "c", errorTag: "Conceptual Gap" }),
    ]);

    renderHub();

    expect(screen.getByLabelText("Protests")).toBeTruthy();
    expect(
      (await screen.findByTestId("summary-total")).textContent,
    ).toBe("3");
    expect(screen.getByTestId("summary-mastered").textContent).toBe("1");
    expect(screen.getByTestId("summary-pending").textContent).toBe("2");
    expect(screen.getByTestId("summary-notebook").textContent).toBe("1");
    expect(screen.getByTestId("summary-top-tag").textContent).toBe(
      "Conceptual Gap",
    );
  });

  it("shows zeroed metrics and the actionable empty state with no mistakes", async () => {
    renderHub();

    expect(await screen.findByText(/No mistakes yet/i)).toBeTruthy();
    expect(screen.getByTestId("summary-total").textContent).toBe("0");

    expect(
      screen.getByRole("link", { name: /Browse PYQ papers/i }).getAttribute("href"),
    ).toBe("/pyqs");
    expect(
      screen
        .getByRole("link", { name: /Upload a PDF/i })
        .getAttribute("href"),
    ).toBe("/upload-pdf");
  });

  it("reports a storage failure and retries instead of showing an empty workspace", async () => {
    mocks.listMistakes.mockRejectedValueOnce(new Error("IndexedDB is not available in this browser."))
      .mockResolvedValueOnce([makeEntry()]);

    renderHub();
    expect(await screen.findByText(/Could not load mistakes from this device/i)).toBeTruthy();
    expect(screen.queryByText(/No mistakes yet/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry loading mistakes" }));
    expect(await screen.findByTestId("mistake-row")).toBeTruthy();
  });

  it("restores a deleted mistake, including its saved notes", async () => {
    const entry = makeEntry({ personalNote: "Review this" });
    mocks.listMistakes.mockResolvedValue([entry]);
    renderHub();
    await screen.findByTestId("mistake-row");
    fireEvent.click(screen.getByRole("button", { name: "Delete Q1" }));
    const undo = await screen.findByRole("button", { name: "Undo" });
    expect(screen.queryByTestId("mistake-row")).toBeNull();
    fireEvent.click(undo);
    await waitFor(() => expect(mocks.restoreDeletedMistake).toHaveBeenCalledWith(entry));
    expect(await screen.findByTestId("mistake-row")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

function select(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function rows() {
  return screen.queryAllByTestId("mistake-row");
}

describe("Task 4.8 — filter bar, custom notebooks and reset", () => {
  it("orders the subject selector canonically with All first", async () => {
    mocks.listMistakes.mockResolvedValue([makeEntry()]);

    renderHub();

    const subject = await screen.findByLabelText("Subject");
    expect(
      within(subject)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["All", "Mathematics", "Physics", "Chemistry"]);
  });

  it("applies subject, tag and search together and resets from a zero-match state", async () => {
    mocks.listMistakes.mockResolvedValue([
      makeEntry({
        id: "a",
        questionNumber: 1,
        subject: "Physics",
        errorTag: "Conceptual Gap",
        questionSnapshot: {
          ...makeEntry().questionSnapshot,
          statement: "A body moves with constant velocity",
        },
      }),
      makeEntry({
        id: "b",
        questionNumber: 2,
        subject: "Chemistry",
        errorTag: "Silly Mistake",
        questionSnapshot: {
          ...makeEntry().questionSnapshot,
          statement: "Benzene ring resonance",
        },
      }),
      makeEntry({
        id: "c",
        questionNumber: 3,
        subject: "Physics",
        errorTag: "Silly Mistake",
        personalNote: "sign error",
        questionSnapshot: {
          ...makeEntry().questionSnapshot,
          statement: "A body at rest stays at rest",
        },
      }),
    ]);

    renderHub();
    await waitFor(() => expect(rows().length).toBe(3));

    select("Subject", "Physics");
    select("Error Tag", "Conceptual Gap");
    fireEvent.change(screen.getByLabelText("Search mistakes"), {
      target: { value: "constant velocity" },
    });

    await waitFor(() => expect(rows().length).toBe(1));
    expect(rows()[0].textContent).toContain("Q1");

    select("Subject", "Mathematics");
    expect(
      await screen.findByText(/No mistakes match these filters/i),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reset Filters" }));

    await waitFor(() => expect(rows().length).toBe(3));
    expect((screen.getByLabelText("Subject") as HTMLSelectElement).value).toBe(
      "all",
    );
    expect(
      (screen.getByLabelText("Search mistakes") as HTMLInputElement).value,
    ).toBe("");
  });

  it("creates and deletes custom notebooks from the filter bar", async () => {
    mocks.listMistakes.mockResolvedValue([makeEntry()]);
    mocks.listNotebooks.mockReturnValue([]);
    mocks.createCustomNotebook.mockReturnValue({
      id: "nb-1",
      name: "Rotate",
      createdAt: 1,
    });
    mocks.deleteCustomNotebook.mockResolvedValue(true);

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    fireEvent.change(screen.getByLabelText("New notebook name"), {
      target: { value: "Rotate" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create notebook" }));

    expect(
      await screen.findByRole("option", { name: /Rotate \(0\)/ }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete notebook Rotate" }),
    );

    await waitFor(() =>
      expect(mocks.deleteCustomNotebook).toHaveBeenCalledWith("nb-1"),
    );
    await waitFor(() =>
      expect(screen.queryByRole("option", { name: /Rotate/ })).toBeNull(),
    );
  });
});

const proProfile = {
  id: "user-1",
  email: "a@example.com",
  full_name: "A",
  plan_tier: "pro" as const,
  pdf_parses_used: 0,
  pdf_parse_limit: 10,
  created_at: "2026-01-01T00:00:00Z",
};

describe("Task 4.9 — mistake cards and persisted mutations", () => {
  it("renders Q numbers, metadata and counters without raw question ids", async () => {
    mocks.listMistakes.mockResolvedValue([
      makeEntry({ wrongCount: 3, correctStreak: 2 }),
    ]);

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    const text = rows()[0].textContent ?? "";
    expect(text).toContain("Q1");
    expect(text).toContain("Mechanics Paper");
    expect(text).toContain("3× wrong");
    expect(text).toContain("streak 2");
    expect(text).not.toContain("jm_2026_04_02_s1_q01");
  });

  it("persists an error tag, updates the card and syncs when signed in", async () => {
    const base = makeEntry();
    mocks.profile = proProfile;
    mocks.listMistakes.mockResolvedValue([base]);
    mocks.updateMistake.mockImplementation(async (_id, patch) => ({
      ...base,
      ...patch,
    }));

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    fireEvent.click(
      screen.getByRole("button", { name: "Tag Time Pressure for Q1" }),
    );

    await waitFor(() =>
      expect(mocks.updateMistake).toHaveBeenCalledWith(base.id, {
        errorTag: "Time Pressure",
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("card-tag").textContent).toBe(
        "Time Pressure",
      ),
    );
    expect(mocks.syncMistakeEntries).toHaveBeenCalledWith(
      [expect.objectContaining({ id: base.id, errorTag: "Time Pressure" })],
      proProfile,
    );
  });

  it("saves a personal note", async () => {
    const base = makeEntry();
    mocks.listMistakes.mockResolvedValue([base]);
    mocks.updateMistake.mockImplementation(async (_id, patch) => ({
      ...base,
      ...patch,
    }));

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    fireEvent.change(screen.getByLabelText("Note for Q1"), {
      target: { value: "Check the units twice" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save note for Q1" }));

    await waitFor(() =>
      expect(mocks.updateMistake).toHaveBeenCalledWith(base.id, {
        personalNote: "Check the units twice",
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("card-note").textContent).toContain(
        "Check the units twice",
      ),
    );
  });

  it("toggles mastery and Revision Notebook membership", async () => {
    const base = makeEntry();
    mocks.listMistakes.mockResolvedValue([base]);
    mocks.updateMistake.mockImplementation(async (_id, patch) => ({
      ...base,
      ...patch,
    }));

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Mark mastered Q1" }));
    await waitFor(() =>
      expect(mocks.updateMistake).toHaveBeenCalledWith(base.id, {
        masteryStatus: "mastered",
      }),
    );
    expect(
      await screen.findByRole("button", { name: "Reopen Q1" }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Revision notebook Q1" }),
    );
    await waitFor(() =>
      expect(mocks.updateMistake).toHaveBeenCalledWith(base.id, {
        notebookIds: ["revision"],
      }),
    );
  });

  it("removes a card when deleteMistake resolves true", async () => {
    const base = makeEntry();
    mocks.listMistakes.mockResolvedValue([base]);
    mocks.deleteMistake.mockResolvedValue(true);

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Delete Q1" }));

    await waitFor(() => expect(rows().length).toBe(0));
    expect(mocks.deleteMistake).toHaveBeenCalledWith(base.id);
  });

  it("warns inline when deleteMistake refuses or updateMistake rejects", async () => {
    const base = makeEntry();
    mocks.listMistakes.mockResolvedValue([base]);
    mocks.deleteMistake.mockResolvedValue(false);

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Delete Q1" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Could not delete that mistake",
    );
    expect(rows().length).toBe(1);

    mocks.updateMistake.mockRejectedValue(new Error("storage full"));
    fireEvent.click(
      screen.getByRole("button", { name: "Tag Silly Mistake for Q1" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Could not save that change",
      ),
    );
  });
});

describe("Task 4.10 — prompt, diagrams and lazy solution", () => {
  function richEntry(overrides: Partial<MistakeEntry> = {}): MistakeEntry {
    return makeEntry({
      questionSnapshot: {
        statement: "Find $v$ for the block",
        options: [
          { id: "A", text: "$1$ m/s", diagramRef: "/d/opt-a.webp" },
          { id: "B", text: "$2$ m/s", diagramRef: null },
        ],
        correctAnswer: "B",
        diagramRef: "/d/q1.webp",
        questionNumber: 1,
        solution: "Inline fallback solution",
      },
      ...overrides,
    });
  }

  it("renders the prompt and options through MathText with light diagram frames", async () => {
    mocks.listMistakes.mockResolvedValue([richEntry()]);

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    expect(screen.getByText("Find $v$ for the block")).toBeTruthy();
    expect(screen.getByText("$1$ m/s")).toBeTruthy();

    const questionDiagram = rows()[0].querySelector(
      'img[src="/d/q1.webp"]',
    );
    const optionDiagram = rows()[0].querySelector(
      'img[src="/d/opt-a.webp"]',
    );
    expect(questionDiagram).toBeTruthy();
    expect(optionDiagram).toBeTruthy();
    expect(questionDiagram?.closest("figure")?.className).toContain("bg-white");
    expect(optionDiagram?.closest("figure")?.className).toContain("bg-white");
  });

  it("loads the paper solution lazily and renders a real table only when expanded", async () => {
    const entry = richEntry();
    mocks.listMistakes.mockResolvedValue([entry]);
    mocks.loadPaperSolutions.mockResolvedValue({
      [entry.questionId]: {
        solution: "| Step | Value |\n| --- | --- |\n| $x$ | 4 |",
        solutionDiagrams: ["/d/sol-1.webp"],
      },
    });

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    expect(mocks.loadPaperSolutions).not.toHaveBeenCalled();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("Inline fallback solution")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Show solution Q1" }));

    expect(await screen.findByRole("table")).toBeTruthy();
    expect(mocks.loadPaperSolutions).toHaveBeenCalledWith(entry.testId);
    expect(mocks.loadPaperSolutions).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Step/)).toBeTruthy();

    const solutionDiagram = screen
      .getByRole("img", { name: /Solution diagram 1/i })
      .closest("figure");
    expect(solutionDiagram?.className).toContain("bg-white");
    expect(rows()[0].className).toContain("twilight");

    fireEvent.click(screen.getByRole("button", { name: "Hide solution Q1" }));
    await waitFor(() => expect(screen.queryByRole("table")).toBeNull());
  });

  it("falls back to the inline snapshot solution when the sidecar is unavailable", async () => {
    mocks.listMistakes.mockResolvedValue([richEntry()]);
    mocks.loadPaperSolutions.mockResolvedValue(null);

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Show solution Q1" }));

    expect(
      await screen.findByText("Inline fallback solution"),
    ).toBeTruthy();
  });
});

function blindEntry(number: number, overrides: Partial<MistakeEntry> = {}): MistakeEntry {
  return makeEntry({
    id: `blind-${number}`,
    questionNumber: number,
    questionSnapshot: {
      statement: `Blind prompt ${number}`,
      options: [
        { id: "A", text: "Option alpha", diagramRef: null },
        { id: "B", text: "Option beta", diagramRef: null },
      ],
      correctAnswer: "B",
      diagramRef: null,
      questionNumber: number,
      solution: "SECRET WORKED SOLUTION",
    },
    ...overrides,
  });
}

describe("Task 4.11 — blind revision with a strict reveal gate", () => {
  it("hides the key, solution and diagrams until the per-card Revise reveal", async () => {
    const entry = blindEntry(1);
    mocks.listMistakes.mockResolvedValue([entry]);
    mocks.loadPaperSolutions.mockResolvedValue({
      [entry.questionId]: {
        solution: "SECRET WORKED SOLUTION",
        solutionDiagrams: ["/d/secret-solution.webp"],
      },
    });
    mocks.recordReattemptOutcome.mockResolvedValue({
      ...entry,
      masteryStatus: "reattempted",
      reattemptCount: 1,
      correctStreak: 0,
    });

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Revise Q1" }));

    expect(screen.getByText("Blind prompt 1")).toBeTruthy();
    expect(screen.queryByTestId("official-answer")).toBeNull();
    expect(screen.queryByText(/SECRET WORKED SOLUTION/)).toBeNull();
    expect(screen.queryByText(/Correct answer/i)).toBeNull();
    expect(
      document.querySelector('img[src="/d/secret-solution.webp"]'),
    ).toBeNull();
    expect(mocks.loadPaperSolutions).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Reveal Solution" }));

    expect(
      await screen.findByText(/SECRET WORKED SOLUTION/),
    ).toBeTruthy();
    expect(screen.getByTestId("official-answer").textContent).toContain("B");
    expect(
      await screen.findByRole("img", { name: /Solution diagram 1/i }),
    ).toBeTruthy();
    expect(mocks.recordReattemptOutcome).toHaveBeenCalledWith(entry.id, false);
  });

  it("scores a checked answer, allows tag/notebook edits and completes the queue", async () => {
    const first = blindEntry(1);
    const second = blindEntry(2);
    mocks.listMistakes.mockResolvedValue([first, second]);
    mocks.loadPaperSolutions.mockResolvedValue(null);
    mocks.recordReattemptOutcome.mockImplementation(
      async (id: string, correct: boolean) => {
        const base = id === first.id ? first : second;
        return {
          ...base,
          masteryStatus: correct ? "mastered" : "reattempted",
          reattemptCount: 1,
          correctStreak: correct ? 1 : 0,
        };
      },
    );
    mocks.updateMistake.mockImplementation(async (id, patch) => ({
      ...(id === first.id ? first : second),
      ...patch,
    }));

    renderHub();
    await waitFor(() => expect(rows().length).toBe(2));

    fireEvent.click(
      screen.getByRole("button", { name: "Revise filtered set" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Option B" }));
    fireEvent.click(screen.getByRole("button", { name: "Check Answer" }));

    expect(await screen.findByText("Correct")).toBeTruthy();
    expect(mocks.recordReattemptOutcome).toHaveBeenCalledWith(first.id, true);

    fireEvent.click(
      screen.getByRole("button", { name: "Tag Time Pressure for Q1" }),
    );
    await waitFor(() =>
      expect(mocks.updateMistake).toHaveBeenCalledWith(first.id, {
        errorTag: "Time Pressure",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Revision notebook Q1" }),
    );
    await waitFor(() =>
      expect(mocks.updateMistake).toHaveBeenCalledWith(first.id, {
        notebookIds: ["revision"],
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Blind prompt 2")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reveal Solution" }));
    await waitFor(() =>
      expect(mocks.recordReattemptOutcome).toHaveBeenCalledWith(second.id, false),
    );

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText("Revision complete")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Exit Revision" }));

    await waitFor(() => expect(rows().length).toBe(2));
  });
});

function manyEntries(count: number, overridesFor?: (index: number) => Partial<MistakeEntry>) {
  return Array.from({ length: count }, (_, index) =>
    makeEntry({
      id: `many-${index + 1}`,
      questionNumber: index + 1,
      testTitle: `Paper ${index + 1}`,
      questionSnapshot: {
        ...makeEntry().questionSnapshot,
        statement: `Prompt ${index + 1}`,
        questionNumber: index + 1,
      },
      ...overridesFor?.(index),
    }),
  );
}

describe("Task 4.12 — pagination, theme and brand checks", () => {
  it("paginates 30 rows, advances slices and resets on filter change", async () => {
    mocks.listMistakes.mockResolvedValue(manyEntries(30));

    renderHub();
    await waitFor(() => expect(rows().length).toBe(12));
    expect(screen.getByText("Page 1 of 3")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(rows().length).toBe(12));
    expect(rows()[0].textContent).toContain("Q13");
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(rows().length).toBe(6));
    expect(rows()[0].textContent).toContain("Q25");

    // A filter change must snap back to page 1 (full filtered set: 30).
    fireEvent.change(screen.getByLabelText("Search mistakes"), {
      target: { value: "Prompt 1" },
    });
    await waitFor(() => expect(rows().length).toBe(11));
    expect(screen.queryByText(/Page 2 of/)).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Revise filtered set" }),
    );
    expect(screen.getByText("Q1 · 1/11")).toBeTruthy();
  });

  it("clamps the page after a delete shrinks the tail slice", async () => {
    mocks.listMistakes.mockResolvedValue(manyEntries(13));
    mocks.deleteMistake.mockResolvedValue(true);

    renderHub();
    await waitFor(() => expect(rows().length).toBe(12));
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(rows().length).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Delete Q13" }));

    await waitFor(() => expect(rows().length).toBe(12));
    expect(screen.queryByText(/Page 2 of/)).toBeNull();
  });

  it("renders cleanly in light theme with light only diagram frames and brand", async () => {
    mocks.theme = "light";
    mocks.listMistakes.mockResolvedValue([
      makeEntry({
        questionSnapshot: {
          statement: "Prompt with a figure",
          options: [],
          correctAnswer: "A",
          diagramRef: "/d/light-diagram.webp",
          questionNumber: 1,
          solution: "",
        },
      }),
    ]);

    renderHub();
    await waitFor(() => expect(rows().length).toBe(1));

    expect(screen.getAllByLabelText("Protests").length).toBe(1);
    expect(document.body.textContent).not.toMatch(/grinder/i);
    expect(
      document.querySelectorAll('header a[href="/"] svg').length,
    ).toBe(0);
    expect(screen.queryByText(/JEE CBT/)).toBeNull();
    expect(screen.queryByText(/Twilight Mock Tests/)).toBeNull();
    expect(document.querySelector(".nta-exam-scope")).toBeNull();
    expect(document.querySelector(".bg-twilight-bg")).not.toBeNull();

    const lightFrames = Array.from(document.querySelectorAll(".bg-white"));
    expect(lightFrames.length).toBeGreaterThan(0);
    expect(lightFrames.every((frame) => frame.tagName === "FIGURE")).toBe(
      true,
    );
  });
});
