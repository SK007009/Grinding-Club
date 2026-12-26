import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";

vi.mock("../components/layout/SiteHeader", () => ({ SiteHeader: () => <header /> }));
const mocks = vi.hoisted(() => ({ user: null as null | { id: string }, listTestAttempts: vi.fn(), attempts: [] as Array<{ testId: string; attemptId: string }> }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("../lib/supabase", () => ({ listTestAttempts: mocks.listTestAttempts }));
vi.mock("../lib/fullscreen", () => ({ enterFullscreen: async () => true }));
vi.mock("../lib/attempts", () => ({ listAttemptRecords: () => mocks.attempts }));

import PyqBank from "./PyqBank";

afterEach(() => { cleanup(); mocks.user = null; mocks.attempts = []; mocks.listTestAttempts.mockReset(); });

function AnalysisProbe() {
  const { id } = useParams();
  return <p>Analysis {id}</p>;
}

function renderBank() {
  return render(
    <MemoryRouter initialEntries={["/pyqs"]}>
      <Routes>
        <Route path="/pyqs" element={<PyqBank />} />
        <Route path="/test/:id" element={<p>Test route opened</p>} />
        <Route path="/analysis/:id" element={<AnalysisProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("PYQ bank", () => {
  it("opens a registered CBT and filters runnable papers", () => {
    renderBank();
    expect(screen.getByRole("heading", { name: "JEE Main previous year papers" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter by year"), { target: { value: "2024" } });
    expect(screen.getAllByRole("button", { name: "Start Test →" }).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Filter by year"), { target: { value: "all" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Start Test →" })[0]);
    expect(screen.getByText("Test route opened")).toBeTruthy();
  });

  it("paginates and resets when searching", () => {
    renderBank();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText(/Page 2 of/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search papers"), { target: { value: "2024" } });
    expect(screen.queryByText(/Page 2 of/)).toBeNull();
  });

  it("lets users clear filters when no papers match", () => {
    renderBank();
    fireEvent.change(screen.getByLabelText("Search papers"), { target: { value: "no-such-paper-123" } });
    expect(screen.getByText("No runnable papers match your search.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect((screen.getByLabelText("Search papers") as HTMLInputElement).value).toBe("");
    expect(screen.getAllByRole("button", { name: "Start Test →" }).length).toBeGreaterThan(0);
  });

  it("uses the most recent local attempt for each paper", () => {
    mocks.attempts = [
      { testId: "jee-main-2026-04-02-shift-1", attemptId: "new" },
      { testId: "jee-main-2026-04-02-shift-1", attemptId: "old" },
    ];
    renderBank();
    fireEvent.change(screen.getByLabelText("Search papers"), { target: { value: "2 April Shift 1" } });
    expect(screen.getByText("Attempted")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View Analysis" }));
    expect(screen.getByText("Analysis new")).toBeTruthy();
  });

  it("reports a cloud history failure and retries", async () => {
    mocks.user = { id: "student" };
    mocks.listTestAttempts.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    renderBank();
    expect((await screen.findByRole("alert")).textContent).toContain("Cloud attempt history could not be loaded");
    fireEvent.click(screen.getByRole("button", { name: "Retry loading history" }));
    await waitFor(() => expect(mocks.listTestAttempts).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
