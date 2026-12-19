import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../components/layout/SiteHeader", () => ({ SiteHeader: () => <header /> }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("../lib/supabase", () => ({ listTestAttempts: vi.fn() }));
vi.mock("../lib/fullscreen", () => ({ enterFullscreen: async () => true }));
vi.mock("../lib/attempts", () => ({ latestAttemptForTest: () => null }));

import PyqBank from "./PyqBank";

afterEach(cleanup);

function renderBank() {
  return render(
    <MemoryRouter initialEntries={["/pyqs"]}>
      <Routes>
        <Route path="/pyqs" element={<PyqBank />} />
        <Route path="/test/:id" element={<p>Test route opened</p>} />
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
});
