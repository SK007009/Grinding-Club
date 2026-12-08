import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AttemptRecord } from "../../lib/attempts";

/**
 * Score-trend chart tests. Attempts and the benchmark cache are mocked so the
 * chart is a pure render of the fixture list; `useNavigate` is captured so a
 * dot click can be asserted without a router.
 */
const mocks = vi.hoisted(() => ({
  listAttemptRecords: vi.fn(),
  updateAttemptRecord: vi.fn(),
  navigate: vi.fn(),
  fetchShiftBenchmark: vi.fn(),
}));

vi.mock("../../lib/attempts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/attempts")>();
  return {
    ...actual,
    listAttemptRecords: mocks.listAttemptRecords,
    updateAttemptRecord: mocks.updateAttemptRecord,
  };
});

vi.mock("../../lib/benchmarks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/benchmarks")>();
  return {
    ...actual,
    getCachedBenchmark: () => null,
    saveCachedBenchmark: () => {},
    fetchShiftBenchmark: mocks.fetchShiftBenchmark,
  };
});

vi.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({ theme: "light" }),
}));

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => mocks.navigate };
});

import { ScoreTrendChart } from "./ScoreTrendChart";

function record(
  overrides: Partial<AttemptRecord> & { attemptId: string },
): AttemptRecord {
  return {
    version: 1,
    testId: "paper-1",
    testSource: "pyq",
    testTitle: "JEE Main 2026 - Test A",
    submittedAt: 1,
    durationMinutes: 180,
    score: 100,
    maxScore: 300,
    accuracy: 50,
    attempted: 1,
    correct: 1,
    incorrect: 0,
    unattempted: 0,
    timeSeconds: 0,
    durationSec: 0,
    responses: [],
    timings: {},
    session: {} as AttemptRecord["session"],
    intervalJourney: {} as AttemptRecord["intervalJourney"],
    intervalMarks: {} as AttemptRecord["intervalMarks"],
    subjectSplit: {} as AttemptRecord["subjectSplit"],
    questionMetrics: [],
    reattemptResults: {},
    ...overrides,
  };
}

function points(): HTMLElement[] {
  return screen.queryAllByTestId(/^trend-point-/);
}

describe("ScoreTrendChart — modes and ranges (REQ-5.1)", () => {
  beforeEach(() => {
    mocks.listAttemptRecords.mockReset();
    mocks.updateAttemptRecord.mockReset();
    mocks.navigate.mockReset();
    mocks.fetchShiftBenchmark.mockReset();
    mocks.fetchShiftBenchmark.mockResolvedValue({
      shiftKey: "jee-main-shift",
      p99Score: 189,
      p95Score: null,
      p90Score: null,
      sourceTitle: null,
      sourceUrl: null,
      isEstimated: true,
      cached: false,
    });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("renders both mode toggles and both range toggles", async () => {
    mocks.listAttemptRecords.mockReturnValue([
      record({ attemptId: "a300", score: 189, maxScore: 300, p99Score: 250 }),
    ]);

    render(<ScoreTrendChart activeAttemptId="a300" />);

    expect(await screen.findByText("Full Mocks (300)")).toBeTruthy();
    expect(screen.getByText("All Tests (%)")).toBeTruthy();
    expect(screen.getByText("Last 10")).toBeTruthy();
    expect(screen.getByText("All")).toBeTruthy();
  });

  it("hides a 100-mark paper in Full Mocks and shows it in All Tests (%)", async () => {
    mocks.listAttemptRecords.mockReturnValue([
      record({
        attemptId: "a300",
        score: 189,
        maxScore: 300,
        submittedAt: 2,
        p99Score: 250,
      }),
      record({
        attemptId: "a100",
        score: 60,
        maxScore: 100,
        submittedAt: 1,
        p99Score: 80,
      }),
    ]);

    // The open attempt is a custom 100-mark PDF, so the default is percent.
    render(<ScoreTrendChart activeAttemptId="a100" />);

    expect(await screen.findByText("All Tests (%)")).toBeTruthy();
    expect(points()).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Full Mocks (300)" }));
    expect(points()).toHaveLength(1);
    expect(points()[0].getAttribute("data-testid")).toBe("trend-point-a300");

    fireEvent.click(screen.getByRole("button", { name: "All Tests (%)" }));
    expect(points()).toHaveLength(2);
  });

  it("windows to the newest ten until All is chosen", async () => {
    mocks.listAttemptRecords.mockReturnValue(
      Array.from({ length: 12 }, (_, index) =>
        record({
          attemptId: `a${index}`,
          score: 100 + index,
          maxScore: 300,
          submittedAt: 12 - index,
          p99Score: 250,
        }),
      ),
    );

    render(<ScoreTrendChart activeAttemptId="a0" />);

    expect(await screen.findByText("Last 10")).toBeTruthy();
    expect(points()).toHaveLength(10);

    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(points()).toHaveLength(12);
  });

  it("navigates to the attempt whose dot was clicked", async () => {
    mocks.listAttemptRecords.mockReturnValue([
      record({
        attemptId: "a300",
        score: 189,
        maxScore: 300,
        submittedAt: 2,
        p99Score: 250,
      }),
      record({
        attemptId: "b300",
        score: 150,
        maxScore: 300,
        submittedAt: 1,
        p99Score: 250,
      }),
    ]);

    render(<ScoreTrendChart activeAttemptId="a300" />);

    fireEvent.click(await screen.findByTestId("trend-point-b300"));

    expect(mocks.navigate).toHaveBeenCalledWith("/analysis/b300");
  });

  it("keeps a highlight ring on the active attempt only", async () => {
    mocks.listAttemptRecords.mockReturnValue([
      record({
        attemptId: "a300",
        score: 189,
        maxScore: 300,
        submittedAt: 2,
        p99Score: 250,
      }),
      record({
        attemptId: "b300",
        score: 150,
        maxScore: 300,
        submittedAt: 1,
        p99Score: 250,
      }),
    ]);

    render(<ScoreTrendChart activeAttemptId="a300" />);

    const active = await screen.findByTestId("trend-point-a300");
    const other = screen.getByTestId("trend-point-b300");

    expect(active.getAttribute("data-active")).toBe("true");
    expect(other.getAttribute("data-active")).toBe("false");
    expect(active.querySelectorAll("circle")).toHaveLength(3);
    expect(other.querySelectorAll("circle")).toHaveLength(2);
  });

  it("shows the one-attempt fallback with the dashed target line", async () => {
    mocks.listAttemptRecords.mockReturnValue([
      record({
        attemptId: "a300",
        score: 189,
        maxScore: 300,
        p99Score: 250,
        p99ShiftKey: "jee-main-shift",
      }),
    ]);

    render(<ScoreTrendChart activeAttemptId="a300" />);

    expect(await screen.findByText(/Only one attempt so far/)).toBeTruthy();
    expect(screen.getByTestId("trend-point-a300")).toBeTruthy();
    expect(
      document.querySelector('path[stroke-dasharray="6 5"]'),
    ).not.toBeNull();
  });

  it("keeps the card and toggles mounted when a mode filters everything out", async () => {
    mocks.listAttemptRecords.mockReturnValue([
      record({
        attemptId: "a100",
        score: 60,
        maxScore: 100,
        p99Score: 80,
      }),
    ]);

    render(<ScoreTrendChart activeAttemptId="a100" />);

    // A custom 100-mark attempt opens in percent mode and plots one dot.
    expect(await screen.findByText("All Tests (%)")).toBeTruthy();
    expect(points()).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Full Mocks (300)" }));

    expect(screen.getByText("Full Mocks (300)")).toBeTruthy();
    expect(screen.getByText("All Tests (%)")).toBeTruthy();
    expect(screen.getByText("Last 10")).toBeTruthy();
    expect(screen.getByText("All")).toBeTruthy();
    expect(
      screen.getByText("No 300-mark full mocks attempted yet"),
    ).toBeTruthy();
    expect(points()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "All Tests (%)" }));

    expect(points()).toHaveLength(1);
  });

  it("renders nothing when there are no attempts at all", () => {
    mocks.listAttemptRecords.mockReturnValue([]);

    const { container } = render(<ScoreTrendChart activeAttemptId="none" />);

    expect(container.innerHTML).toBe("");
  });

  it("plots the 99%ile cutoff on the same normalized scale as the score", async () => {
    // 60/100 with a 60/100 cutoff: both sit at 60% of the axis.
    mocks.listAttemptRecords.mockReturnValue([
      record({
        attemptId: "a100",
        score: 60,
        maxScore: 100,
        p99Score: 60,
        p99ShiftKey: "jee-main-shift",
      }),
    ]);

    render(<ScoreTrendChart activeAttemptId="a100" />);

    const point = (await screen.findByTestId("trend-point-a100")).querySelector(
      "circle",
    ) as SVGCircleElement;
    const dashed = document.querySelector(
      'path[stroke-dasharray="6 5"]',
    ) as SVGPathElement;

    expect(point).not.toBeNull();
    expect(dashed).not.toBeNull();

    const dashedY = Number(
      dashed.getAttribute("d")?.match(/[ML]\s*[\d.]+\s*([\d.]+)/)?.[1],
    );
    expect(Math.round(Number(point.getAttribute("cy")))).toBe(
      Math.round(dashedY),
    );
  });

  it("plots the verified 2026 shift cutoff when the live API fails", async () => {
    mocks.fetchShiftBenchmark.mockRejectedValue(new Error("offline"));
    mocks.listAttemptRecords.mockReturnValue([
      record({
        attemptId: "a2026",
        score: 168,
        maxScore: 300,
        submittedAt: 1,
        testTitle: "JEE Main 2026 - 2nd April Shift 1",
      }),
    ]);

    render(<ScoreTrendChart activeAttemptId="a2026" />);

    const line = await screen.findByTestId("trend-benchmark-line");
    const dashed = line.querySelector("line") as SVGLineElement;

    expect(dashed.getAttribute("stroke-dasharray")).toBe("6 5");
    expect(dashed.getAttribute("x1")).toBe("38");
    expect(dashed.getAttribute("x2")).toBe("744");
    expect(screen.getByText("99%ile: 175")).toBeTruthy();
    expect(
      screen.getByText(/the dashed line shows this paper's 99%ile cutoff/),
    ).toBeTruthy();
    expect(mocks.fetchShiftBenchmark).not.toHaveBeenCalled();
  });
});
