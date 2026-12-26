import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  user: null as null | { id: string },
  local: [] as Array<{ attemptId: string; testTitle: string; submittedAt: number; score: number; maxScore: number; accuracy: number; timeSeconds: number }>,
  cloud: vi.fn(),
}));
vi.mock("../components/layout/SiteHeader", () => ({ SiteHeader: () => <header /> }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: mocks.user, openAuthModal: vi.fn() }) }));
vi.mock("../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light", setTheme: vi.fn(), toggleTheme: vi.fn() }) }));
vi.mock("../lib/attempts", () => ({ listAttemptRecords: () => mocks.local }));
vi.mock("../lib/supabase", () => ({ listTestAttempts: mocks.cloud }));
vi.mock("../lib/benchmarks", () => ({ estimateShiftPercentile: () => null }));
import Analytics from "./Analytics";

afterEach(() => { cleanup(); mocks.user = null; mocks.local = []; mocks.cloud.mockReset(); });

it("retries failed cloud history without showing a misleading empty state", async () => {
  mocks.user = { id: "student" };
  mocks.cloud.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
  render(<MemoryRouter><Analytics /></MemoryRouter>);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("No submitted tests yet")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry cloud history" }));
  expect(await screen.findByText("No submitted tests yet")).toBeTruthy();
});

it("supports arrow-key navigation and associates the selected tab with its panel", () => {
  mocks.local = [
    { attemptId: "a", testTitle: "First", submittedAt: 20, score: 5, maxScore: 10, accuracy: 50, timeSeconds: 30 },
    { attemptId: "b", testTitle: "Second", submittedAt: 10, score: 6, maxScore: 10, accuracy: 60, timeSeconds: 40 },
  ];
  render(<MemoryRouter><Analytics /></MemoryRouter>);
  const [first, second] = screen.getAllByRole("tab");
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowRight" });
  expect(document.activeElement).toBe(second);
  expect(second.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(second.id);
});
