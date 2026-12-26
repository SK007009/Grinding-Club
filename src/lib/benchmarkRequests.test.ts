import { afterEach, expect, it, vi } from "vitest";
import { fetchShiftBenchmark } from "./benchmarks";

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

it("shares only requests with identical inputs", async () => {
  const resolvers: Array<(value: { ok: boolean; json: () => Promise<unknown> }) => void> = [];
  const fetchMock = vi.fn(() => new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve) => resolvers.push(resolve)));
  vi.stubGlobal("fetch", fetchMock);
  const base = { shiftKey: "test-shift", paperTitle: "Test paper", maxScore: 300 };
  const first = fetchShiftBenchmark(base);
  const same = fetchShiftBenchmark(base);
  const different = fetchShiftBenchmark({ ...base, maxScore: 100 });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  resolvers[0]({ ok: true, json: async () => ({ p99Score: 180 }) });
  resolvers[1]({ ok: true, json: async () => ({ p99Score: 60 }) });
  expect((await first).p99Score).toBe(180);
  expect((await same).p99Score).toBe(180);
  expect((await different).p99Score).toBe(60);
});
