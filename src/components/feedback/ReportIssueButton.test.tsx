import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReportIssueButton } from "./ReportIssueButton";

vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { email: "student@example.com" }, session: { access_token: "access-token" } }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("submits the question reference with the signed-in user's optional email", async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", fetchMock);
  render(<ReportIssueButton category="question_error" context={{ paperId: "paper-1", questionNumber: 7, source: "pyq" }} label="Report question 7" />);
  fireEvent.click(screen.getByRole("button", { name: "Report question 7" }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect((screen.getByLabelText(/email/i) as HTMLInputElement).value).toBe("student@example.com");
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "The solution has a typo" } });
  fireEvent.click(screen.getByRole("button", { name: "Send report" }));
  await screen.findByRole("status");
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("/api/report-issue");
  expect(init.headers.Authorization).toBe("Bearer access-token");
  expect(JSON.parse(init.body)).toMatchObject({ category: "question_error", email: "student@example.com", context: { paperId: "paper-1", questionNumber: 7, source: "pyq" } });
});

it("shows an error instead of confirming an unsuccessful report", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "Please try later." }) }));
  render(<ReportIssueButton />);
  fireEvent.click(screen.getByRole("button", { name: /report issue/i }));
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Something broke" } });
  fireEvent.click(screen.getByRole("button", { name: "Send report" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Please try later"));
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});
