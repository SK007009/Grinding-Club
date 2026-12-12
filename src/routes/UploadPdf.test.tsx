import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import type { Paper } from "../types";
import { MAX_EXTRACT_PAGES } from "../lib/pdfExtraction";
import UploadPdf from "./UploadPdf";

const mocks = vi.hoisted(() => ({
  renderPdfToJpeg: vi.fn(),
  savePaperFromQuestions: vi.fn(),
  listPaperSummaries: vi.fn(),
  getPaper: vi.fn(),
  deletePaper: vi.fn(),
  registerLocalPaper: vi.fn(),
  showPaywall: vi.fn(),
  saveCustomTest: vi.fn(),
  refreshProfile: vi.fn(),
  openAuthModal: vi.fn(),
  theme: "dark" as "dark" | "light",
  quotaFromApiPayload: vi.fn(),
  quotaRemaining: vi.fn(),
  profile: {
    plan_tier: "free" as
      | "free"
      | "starter"
      | "pro"
      | "pro_plus"
      | "ultra",
    trial_ends_at: null as string | null,
    pdf_parses_used: 0,
    pdf_parse_limit: 3,
  },
}));

vi.mock("../lib/pdfRender", () => ({
  renderPdfToJpeg: mocks.renderPdfToJpeg,
}));

vi.mock("../lib/indexedDb", () => ({
  savePaperFromQuestions: mocks.savePaperFromQuestions,
  listPaperSummaries: mocks.listPaperSummaries,
  getPaper: mocks.getPaper,
  deletePaper: mocks.deletePaper,
}));

vi.mock("../lib/localPapers", () => ({
  registerLocalPaper: mocks.registerLocalPaper,
}));

vi.mock("../lib/supabase", () => {
  const tierOf = (profile: { plan_tier?: string } | null) => {
    if (!profile) return "starter";
    const raw = profile.plan_tier;
    return raw === "pro" || raw === "pro_plus" || raw === "ultra"
      ? raw
      : "starter";
  };
  return {
    AUTH_RETURN_PATH_KEY: "gc_auth_return_path_v1",
    sanitizeAuthReturnPath: () => null,
    resolveEffectiveTier: tierOf,
    canUsePdfToCbt: (profile: { plan_tier?: string } | null) =>
      tierOf(profile) !== "starter",
    canUseCloudSync: (profile: { plan_tier?: string } | null) =>
      tierOf(profile) !== "starter",
    quotaFromProfile: () => {
      const tier = tierOf(mocks.profile);
      const limit =
        tier === "ultra" ? 0 : tier === "pro_plus" ? 30 : tier === "pro" ? 10 : 3;
      const used = Math.max(0, mocks.profile.pdf_parses_used);
      return {
        allowed: tier === "ultra" || used < limit,
        used,
        limit,
        tier,
        isGuest: false,
      };
    },
    quotaFromApiPayload: mocks.quotaFromApiPayload,
    quotaRemaining: mocks.quotaRemaining,
    saveCustomTest: mocks.saveCustomTest,
    PaywallError: class PaywallError extends Error {},
  };
});

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1" },
    profile: mocks.profile,
    session: { access_token: "token" },
    loading: false,
    refreshProfile: mocks.refreshProfile,
    openAuthModal: mocks.openAuthModal,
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
  usePaywall: () => ({
    showPaywall: mocks.showPaywall,
    hidePaywall: vi.fn(),
  }),
}));

vi.mock("../lib/tex", () => ({
  MathText: ({ text }: { text: string }) => (
    <span data-testid="math-text">{text}</span>
  ),
  InlineMathText: ({ text }: { text: string }) => <span>{text}</span>,
}));

const QUESTIONS = [
  {
    qNum: 1,
    subject: "Physics",
    type: "mcq",
    chapter: "Kinematics",
    difficulty: "medium",
    statementLatex: "First question $v = u + at$",
    options: ["5", "6", "7", "8"],
    hasDiagram: false,
    diagramPage: null,
  },
  {
    qNum: 2,
    subject: "Chemistry",
    type: "numerical",
    chapter: "Mole concept",
    difficulty: "medium",
    statementLatex: "Second question",
    options: [],
    hasDiagram: false,
    diagramPage: null,
  },
];

function RunnerProbe() {
  const { paperId } = useParams();
  return <p>runner page {paperId}</p>;
}

function renderRoute() {
  return render(
    <MemoryRouter initialEntries={["/upload-pdf"]}>
      <Routes>
        <Route path="/upload-pdf" element={<UploadPdf />} />
        <Route path="/test/:paperId" element={<RunnerProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function openReview() {
  const view = renderRoute();
  const input = view.container.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement;

  fireEvent.change(input, {
    target: {
      files: [
        new File(["%PDF-1.7"], "Physics Paper.pdf", {
          type: "application/pdf",
        }),
      ],
    },
  });

  const extract = await screen.findByRole("button", {
    name: /Extract Questions/i,
  });
  await waitFor(() => expect((extract as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(extract);
  await screen.findByText(/Quick Review/);

  return view;
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.theme = "dark";
  mocks.listPaperSummaries.mockResolvedValue([]);
  mocks.getPaper.mockResolvedValue(undefined);
  mocks.deletePaper.mockResolvedValue(undefined);
  mocks.renderPdfToJpeg.mockResolvedValue({
    pages: [
      {
        pageNumber: 1,
        dataUrl: "data:image/jpeg;base64,AAA",
        width: 100,
        height: 100,
        bytes: 3,
      },
    ],
    pageCount: 1,
  });
  mocks.savePaperFromQuestions.mockResolvedValue(undefined);
  mocks.registerLocalPaper.mockReturnValue(true);
  mocks.refreshProfile.mockResolvedValue(undefined);
  mocks.saveCustomTest.mockResolvedValue(undefined);
  mocks.profile = {
    plan_tier: "free",
    trial_ends_at: null,
    pdf_parses_used: 0,
    pdf_parse_limit: 3,
  };
  mocks.quotaFromApiPayload.mockImplementation((input: unknown) => {
    if (!input || typeof input !== "object") return undefined;
    const row = input as { used?: number; limit?: number; tier?: string };
    const used = typeof row.used === "number" ? Math.max(0, Math.floor(row.used)) : 0;
    const limit =
      typeof row.limit === "number" ? Math.max(0, Math.floor(row.limit)) : 3;
    const tier = row.tier === "pro" ? "pro" : "free";
    return {
      allowed: tier === "pro" || used < limit,
      used,
      limit,
      tier,
      isGuest: false,
    };
  });
  mocks.quotaRemaining.mockImplementation(
    (quota: { tier: string; used: number; limit: number }) => {
      if (quota.tier === "ultra") return null;
      const limit =
        quota.tier === "pro_plus" ? 30 : quota.tier === "pro" ? 10 : 3;
      return Math.max(0, limit - Math.max(0, quota.used));
    },
  );

  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ questions: QUESTIONS }),
    })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("Task 8.7 — shared quota normalizer and chip", () => {
  async function startExtraction() {
    const view = renderRoute();
    const input = view.container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [
          new File(["%PDF-1.7"], "Physics Paper.pdf", {
            type: "application/pdf",
          }),
        ],
      },
    });
    const extract = await screen.findByRole("button", {
      name: /Extract Questions/i,
    });
    await waitFor(() => expect((extract as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(extract);
    return view;
  }

  it("passes the API quota payload to the paywall on 402", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 402,
        text: async () =>
          JSON.stringify({
            error: "Free limit reached.",
            quota: { used: 4, limit: 4, tier: "free" },
          }),
      })),
    );
    await startExtraction();

    await waitFor(() => expect(mocks.showPaywall).toHaveBeenCalledTimes(1));
    expect(mocks.quotaFromApiPayload).toHaveBeenCalledWith({
      used: 4,
      limit: 4,
      tier: "free",
    });
    expect(mocks.showPaywall).toHaveBeenCalledWith("pdf_limit", {
      allowed: false,
      used: 4,
      limit: 4,
      tier: "free",
      isGuest: false,
    });
  });

  it("refreshes the profile after a successful final batch", async () => {
    await openReview();
    expect(mocks.refreshProfile).toHaveBeenCalledTimes(1);
  });

  it("shows remaining imports out of 3 for Starter and 10 for Pro", async () => {
    const starter = renderRoute();
    expect(screen.getByText("3/3 PDFs")).toBeTruthy();
    starter.unmount();

    mocks.profile = {
      plan_tier: "pro",
      trial_ends_at: new Date(Date.now() + 86_400_000).toISOString(),
      pdf_parses_used: 7,
      pdf_parse_limit: 10,
    };
    renderRoute();
    expect(screen.getByText("3/10 PDFs")).toBeTruthy();
  });
});

describe("Task 8.11 — Early Bird PDF-to-CBT allowances", () => {
  async function tryExtract() {
    const view = renderRoute();
    const input = view.container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [
          new File(["%PDF-1.7"], "Physics Paper.pdf", {
            type: "application/pdf",
          }),
        ],
      },
    });
    const extract = await screen.findByRole("button", {
      name: /Extract Questions/i,
    });
    await waitFor(() => expect((extract as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(extract);
    return view;
  }

  it("lets Pro Plus extract while imports remain and shows the /30 chip", async () => {
    mocks.profile = {
      plan_tier: "pro_plus",
      trial_ends_at: null,
      pdf_parses_used: 12,
      pdf_parse_limit: 30,
    };
    await openReview();

    expect(screen.getByText("18/30 PDFs")).toBeTruthy();
    expect(screen.getByText("Pro Plus")).toBeTruthy();
    expect(mocks.showPaywall).not.toHaveBeenCalled();
  });

  it("blocks Pro Plus only when all 30 imports are used", async () => {
    mocks.profile = {
      plan_tier: "pro_plus",
      trial_ends_at: null,
      pdf_parses_used: 30,
      pdf_parse_limit: 30,
    };
    await tryExtract();

    expect(screen.getByText("0/30 PDFs")).toBeTruthy();
    expect(screen.queryByText(/Ultra required/)).toBeNull();
    expect(mocks.showPaywall).toHaveBeenCalledTimes(1);
    expect(mocks.showPaywall).toHaveBeenCalledWith("pdf_limit", {
      allowed: false,
      used: 30,
      limit: 30,
      tier: "pro_plus",
      isGuest: false,
    });
    expect(screen.queryByText(/Quick Review/)).toBeNull();
  });

  it("lets an active Pro trial extract until its 10 imports run out", async () => {
    mocks.profile = {
      plan_tier: "pro",
      trial_ends_at: new Date(Date.now() + 86_400_000).toISOString(),
      pdf_parses_used: 9,
      pdf_parse_limit: 10,
    };
    await openReview();

    expect(screen.getByText("1/10 PDFs")).toBeTruthy();
    expect(screen.getByText("Pro trial")).toBeTruthy();
    expect(mocks.showPaywall).not.toHaveBeenCalled();
    expect(mocks.saveCustomTest).toHaveBeenCalledTimes(0);
  });

  it("blocks a Pro trial once 10 imports are used", async () => {
    mocks.profile = {
      plan_tier: "pro",
      trial_ends_at: new Date(Date.now() + 86_400_000).toISOString(),
      pdf_parses_used: 10,
      pdf_parse_limit: 10,
    };
    await tryExtract();

    expect(screen.getByText("0/10 PDFs")).toBeTruthy();
    expect(mocks.showPaywall).toHaveBeenCalledWith("pdf_limit", {
      allowed: false,
      used: 10,
      limit: 10,
      tier: "pro",
      isGuest: false,
    });
    expect(screen.queryByText(/Quick Review/)).toBeNull();
  });

  it("lets Ultra extract with unlimited PDFs and cloud sync", async () => {
    mocks.profile = {
      plan_tier: "ultra",
      trial_ends_at: null,
      pdf_parses_used: 30,
      pdf_parse_limit: 0,
    };
    await openReview();

    expect(screen.getByText("30 PDFs · unlimited")).toBeTruthy();
    expect(screen.getByText("Ultra")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: /Launch NTA CBT Test/ }),
    );
    await waitFor(() => expect(mocks.saveCustomTest).toHaveBeenCalledTimes(1));
  });
});

describe("UploadPdf review workspace", () => {
  it("advertises the extraction page cap from MAX_EXTRACT_PAGES", async () => {
    renderRoute();

    expect(MAX_EXTRACT_PAGES).toBe(30);
    expect(
      await screen.findByText(
        new RegExp(`Scan up to ${MAX_EXTRACT_PAGES} pages per extraction`),
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Scan up to 12 pages/)).toBeNull();
  });

  it("merges a tail answer-key batch and keeps the printed solution", async () => {
    mocks.renderPdfToJpeg.mockResolvedValue({
      pages: [1, 2, 3].map((pageNumber) => ({
        pageNumber,
        dataUrl: `data:image/jpeg;base64,TAIL${pageNumber}`,
        width: 100,
        height: 100,
        bytes: 3,
      })),
      pageCount: 3,
    });

    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { pages: number[] };
      if (body.pages.includes(3)) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({ questions: [], answerKey: { "1": "D" } }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            questions: [
              {
                ...QUESTIONS[0],
                correctOption: null,
                solution: "Printed solution $x$",
              },
            ],
          }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    await openReview();

    expect(
      (screen.getByLabelText("Correct answer for question 1") as HTMLInputElement)
        .value,
    ).toBe("D");
    expect(
      (
        screen.getByLabelText(
          "Question 1 solution (LaTeX)",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Printed solution $x$");
  });

  it("renders a live KaTeX preview for an option containing LaTeX", async () => {
    await openReview();

    fireEvent.change(screen.getByPlaceholderText("Option A"), {
      target: { value: "$0$" },
    });

    const preview = screen.getByLabelText("Option A preview");
    expect(within(preview).getByTestId("math-text").textContent).toBe("$0$");
  });

  it("deletes a question and renumbers the remaining ones 1..N", async () => {
    await openReview();

    expect(
      (screen.getByLabelText("Question 1 statement (LaTeX)") as HTMLTextAreaElement)
        .value,
    ).toBe("First question $v = u + at$");

    fireEvent.click(screen.getByRole("button", { name: "Delete question 1" }));

    expect(screen.queryByLabelText("Question 2 statement (LaTeX)")).toBeNull();
    expect(
      (screen.getByLabelText("Question 1 statement (LaTeX)") as HTMLTextAreaElement)
        .value,
    ).toBe("Second question");
  });

  it("appends an editable blank MCQ draft with four empty options", async () => {
    await openReview();

    fireEvent.click(screen.getByRole("button", { name: "Add question" }));

    const added = screen.getByLabelText(
      "Question 3 statement (LaTeX)",
    ) as HTMLTextAreaElement;
    expect(added.value).toBe("");
    expect(screen.getAllByPlaceholderText(/^Option [A-D]$/)).toHaveLength(8);
  });

  it("persists an edited solution into the built paper", async () => {
    await openReview();

    fireEvent.change(screen.getByLabelText("Question 1 solution (LaTeX)"), {
      target: { value: "Use $v = u + at$." },
    });
    expect(
      (await screen.findAllByText("Use $v = u + at$.")).length,
    ).toBeGreaterThan(0);

    fireEvent.click(
      screen.getByRole("button", { name: /Launch NTA CBT Test/ }),
    );

    await waitFor(() =>
      expect(mocks.savePaperFromQuestions).toHaveBeenCalledTimes(1),
    );
    const paper = mocks.savePaperFromQuestions.mock.calls[0][0] as Paper;
    expect(paper.questions[0].solution).toBe("Use $v = u + at$.");
  });

  it("sends isFinalBatch/hasPriorQuestions and never refreshes quota when the final batch fails", async () => {
    mocks.renderPdfToJpeg.mockResolvedValue({
      pages: [1, 2, 3].map((pageNumber) => ({
        pageNumber,
        dataUrl: `data:image/jpeg;base64,AAA${pageNumber}`,
        width: 100,
        height: 100,
        bytes: 3,
      })),
      pageCount: 3,
    });

    const fetchMock = vi.fn(
      async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { pages: number[] };
        if (body.pages.includes(3)) {
          return {
            ok: false,
            status: 502,
            text: async () =>
              JSON.stringify({ error: "Upstream model failed." }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ questions: [QUESTIONS[0]] }),
        };
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    renderRoute();
    const input = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [
          new File(["%PDF-1.7"], "Split Paper.pdf", {
            type: "application/pdf",
          }),
        ],
      },
    });

    const extract = await screen.findByRole("button", {
      name: /Extract Questions/i,
    });
    await waitFor(() =>
      expect((extract as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(extract);

    expect(await screen.findByText("Upstream model failed.")).toBeTruthy();
    expect(screen.queryByText(/Quick Review/)).toBeNull();

    const bodies = fetchMock.mock.calls.map(([, init]) =>
      JSON.parse(String((init as RequestInit).body)),
    );
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({
      pages: [1, 2],
      isFinalBatch: false,
      hasPriorQuestions: false,
    });
    expect(bodies[1]).toMatchObject({
      pages: [3],
      isFinalBatch: true,
      hasPriorQuestions: true,
    });
    expect(mocks.refreshProfile).not.toHaveBeenCalled();
    expect(mocks.savePaperFromQuestions).not.toHaveBeenCalled();
  });

  it("warns but still launches from IndexedDB when the pointer write is refused", async () => {
    await openReview();
    mocks.registerLocalPaper.mockReturnValue(false);

    fireEvent.click(
      screen.getByRole("button", { name: /Launch NTA CBT Test/ }),
    );

    expect(
      await screen.findByText(/quick-access pointer could not be written/i),
    ).toBeTruthy();
    expect(mocks.savePaperFromQuestions).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/runner page/, {}, { timeout: 3000 }),
    ).toBeTruthy();
  });

  it("renders the Protests wordmark header with no logo or legacy leakage in both themes", async () => {
    const first = renderRoute();

    expect(screen.getAllByLabelText("Protests")).toHaveLength(1);
    const brand = screen.getByRole("link", { name: "Protests" });
    expect(brand.querySelector("svg")).toBeNull();
    expect(screen.queryByText(/jee cbt/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/grinder/i);
    expect(document.querySelector(".nta-exam-scope")).toBeNull();

    first.unmount();
    mocks.theme = "light";
    renderRoute();
    expect(screen.getAllByLabelText("Protests")).toHaveLength(1);
  });

  it("renders the review shell with theme tokens instead of white slate panels", async () => {
    await openReview();

    const article = document.querySelector("article");
    expect(article).not.toBeNull();
    expect(article?.className).toContain("twilight-surface");
    expect(article?.className).not.toContain("bg-white");
    expect(article?.className).not.toContain("slate");
  });

  it("renders a neutral empty state when no custom papers are saved", async () => {
    renderRoute();

    expect(
      await screen.findByText(/No saved custom papers yet/i),
    ).toBeTruthy();
  });

  it("lists saved papers and opens one in the runner", async () => {
    mocks.listPaperSummaries.mockResolvedValue([
      { id: "pdf-alpha", title: "Alpha Paper", questionCount: 2, createdAt: 2 },
      { id: "pdf-beta", title: "Beta Paper", questionCount: 1, createdAt: 1 },
    ]);

    renderRoute();

    expect(await screen.findByText("Alpha Paper")).toBeTruthy();
    expect(screen.getByText("Beta Paper")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Open Alpha Paper" }));

    expect(await screen.findByText("runner page pdf-alpha")).toBeTruthy();
  });

  it("edits a saved paper in place, preserving its paperId on save", async () => {
    mocks.listPaperSummaries.mockResolvedValue([
      { id: "pdf-edit", title: "Stored Paper", questionCount: 1, createdAt: 1 },
    ]);
    mocks.getPaper.mockResolvedValue({
      id: "pdf-edit",
      title: "Stored Paper",
      sourceFileName: "stored.pdf",
      createdAt: 1,
      questionCount: 1,
      durationMinutes: 90,
      marking: { correct: 5, incorrect: -2, unattempted: 0 },
      source: "custom",
      origin: "local",
      questions: [
        {
          id: "stored-q1",
          subject: "Mathematics",
          type: "single",
          chapter: "Algebra",
          difficulty: "Medium",
          questionNumber: 1,
          question: "Stored question text",
          options: [
            { id: "A", text: "1" },
            { id: "B", text: "2" },
            { id: "C", text: "3" },
            { id: "D", text: "4" },
          ],
          correctAnswer: "B",
          solution: "Stored solution",
        },
      ],
    });

    renderRoute();
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit Stored Paper" }),
    );

    await screen.findByText(/Quick Review/);
    expect(
      (screen.getByLabelText("Paper title") as HTMLInputElement).value,
    ).toBe("Stored Paper");
    expect(
      (screen.getByLabelText("Question 1 statement (LaTeX)") as HTMLTextAreaElement).value,
    ).toBe("Stored question text");
    expect(
      (screen.getByLabelText("Duration in minutes") as HTMLInputElement).value,
    ).toBe("90");
    expect(
      (screen.getByLabelText("Question 1 solution (LaTeX)") as HTMLTextAreaElement)
        .value,
    ).toBe("Stored solution");

    fireEvent.click(
      screen.getByRole("button", { name: /Launch NTA CBT Test/ }),
    );

    await waitFor(() =>
      expect(mocks.savePaperFromQuestions).toHaveBeenCalledTimes(1),
    );
    const paper = mocks.savePaperFromQuestions.mock.calls[0][0] as Paper;
    expect(paper.paperId).toBe("pdf-edit");
    expect(paper.durationMinutes).toBe(90);
    expect(paper.marking).toEqual({ correct: 5, incorrect: -2, unattempted: 0 });
  });

  it("deletes a saved paper and removes its row", async () => {
    mocks.listPaperSummaries.mockResolvedValue([
      { id: "pdf-gone", title: "Disposable", questionCount: 1, createdAt: 1 },
    ]);

    renderRoute();
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete Disposable" }),
    );

    await waitFor(() =>
      expect(mocks.deletePaper).toHaveBeenCalledWith("pdf-gone"),
    );
    expect(screen.queryByText("Disposable")).toBeNull();
    expect(
      await screen.findByText(/No saved custom papers yet/i),
    ).toBeTruthy();
  });

  it("blocks launch with a named question when a statement is empty", async () => {
    await openReview();

    fireEvent.change(screen.getByLabelText("Question 1 statement (LaTeX)"), {
      target: { value: "   " },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Launch NTA CBT Test/ }),
    );

    expect(
      await screen.findByText("Question 1 has an empty statement."),
    ).toBeTruthy();
    expect(mocks.savePaperFromQuestions).not.toHaveBeenCalled();
  });
});
