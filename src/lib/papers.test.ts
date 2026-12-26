import { afterEach, expect, it, vi } from "vitest";
import { loadPaperById } from "./papers";

afterEach(() => vi.unstubAllGlobals());

it("shares simultaneous paper downloads and retries after a failure", async () => {
  let resolveFetch!: (value: { ok: boolean; status: number; json: () => Promise<unknown> }) => void;
  const fetchMock = vi.fn(() => new Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>((resolve) => { resolveFetch = resolve; }));
  vi.stubGlobal("fetch", fetchMock);
  const id = "jee-main-2026-04-02-shift-1";
  const first = loadPaperById(id);
  const second = loadPaperById(id);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  resolveFetch({ ok: false, status: 503, json: async () => ({}) });
  const results = await Promise.allSettled([first, second]);
  expect(results.every((result) => result.status === "rejected")).toBe(true);
  const retry = loadPaperById(id);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  resolveFetch({ ok: true, status: 200, json: async () => ({ title: "Test paper", durationMinutes: 180, questions: [] }) });
  expect((await retry)?.paperId).toBe(id);
});
