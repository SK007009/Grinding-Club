import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import type { Paper } from "../types";

/**
 * Task 1.10 — the route must never render a paper cached for another
 * `testId` (A1) and the recovery screen must send the candidate to the PYQ
 * bank (`/pyqs`), not the sample paper (A2).
 */

const mocks = vi.hoisted(() => ({
  getPaperById: vi.fn(),
  loadPaperById: vi.fn(),
}));

vi.mock("../lib/papers", () => ({
  getPaperById: mocks.getPaperById,
  loadPaperById: mocks.loadPaperById,
  // Mirrors the real guard so the test exercises the route, not a stub.
  paperMatchesTestId: (paper: Paper | null, testId?: string) =>
    Boolean(paper && testId && paper.paperId === testId),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: null, profile: null }),
}));

vi.mock("../components/cbt/TestRunner", () => ({
  CbtTestRunner: ({ paper }: { paper: Paper }) => <div>{paper.title}</div>,
}));

import TestRunnerRoute from "./TestRunner";

function paper(paperId: string, title: string): Paper {
  return {
    paperId,
    title,
    durationMinutes: 180,
    marking: { correct: 4, incorrect: -1, unattempted: 0 },
    questions: [],
  };
}

const PAPER_A = paper("paper-a", "Paper A title");
const PAPER_B = paper("paper-b", "Paper B title");

function GoTo() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate("/test/paper-b")}>
      go to paper b
    </button>
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <GoTo />
      <Routes>
        <Route path="/test/:testId" element={<TestRunnerRoute />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("TestRunnerRoute — paper identity follows the testId", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders paper B after navigating away from paper A", async () => {
    mocks.getPaperById.mockImplementation((testId: string | undefined) =>
      testId === "paper-a" ? PAPER_A : testId === "paper-b" ? PAPER_B : null,
    );
    // Like the real registry: async loading falls back to the same papers.
    mocks.loadPaperById.mockImplementation(
      async (testId: string | undefined) => mocks.getPaperById(testId) ?? null,
    );

    renderAt("/test/paper-a");

    expect(await screen.findByText("Paper A title")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "go to paper b" }));

    // A cached paper for another testId must never be re-used (A1).
    expect(await screen.findByText("Paper B title")).toBeTruthy();
    expect(screen.queryByText("Paper A title")).toBeNull();
  });

  it("sends a missing test to the PYQ bank, not the sample paper", async () => {
    mocks.getPaperById.mockReturnValue(null);
    mocks.loadPaperById.mockResolvedValue(null);

    renderAt("/test/missing");

    const link = await screen.findByRole("link");
    expect(link.getAttribute("href")).toBe("/pyqs");
  });

  it("offers a retry after a network failure", async () => {
    mocks.getPaperById.mockReturnValue(null);
    mocks.loadPaperById.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(PAPER_A);
    renderAt("/test/paper-a");
    fireEvent.click(await screen.findByRole("button", { name: "Retry loading paper" }));
    expect(await screen.findByText("Paper A title")).toBeTruthy();
  });
});
