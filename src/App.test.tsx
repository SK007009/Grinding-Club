import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Link } from "react-router-dom";
import App from "./App";

vi.mock("./routes/LandingPage", () => ({ default: () => <Link to="/pyqs">Browse</Link> }));
vi.mock("./routes/PyqBank", () => ({ default: () => <Link to="/test/example">Start</Link> }));
vi.mock("./routes/TestRunner", () => ({ default: () => <p>Exam ready</p> }));
vi.mock("./components/layout/SiteFooter", () => ({ SiteFooter: () => <footer>Footer</footer> }));
vi.mock("./lib/attempts", () => ({ latestAttemptForTest: () => null }));

afterEach(() => { cleanup(); window.history.replaceState({}, "", "/"); });

it("navigates to lazy-loaded pages and omits the footer during a test", async () => {
  window.history.replaceState({}, "", "/");
  render(<App />);
  fireEvent.click(screen.getByRole("link", { name: "Browse" }));
  fireEvent.click(await screen.findByRole("link", { name: "Start" }));
  expect(await screen.findByText("Exam ready")).toBeTruthy();
  expect(screen.queryByText("Footer")).toBeNull();
});
