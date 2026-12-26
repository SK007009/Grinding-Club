import { afterEach, expect, it, vi } from "vitest";
import handler from "./fetch-p99.js";

afterEach(() => vi.unstubAllEnvs());

function response() {
  return {
    statusCode: 200,
    setHeader: vi.fn(),
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

it("rejects oversized requests before an upstream lookup", async () => {
  const res = response();
  const fetchMock = vi.spyOn(globalThis, "fetch");
  await handler({ method: "POST", headers: {}, body: { paperTitle: "x".repeat(17000), shiftKey: "shift" } }, res);
  expect(res.statusCode).toBe(413);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("continues to provide an estimate for a normal custom paper", async () => {
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  const res = response();
  await handler({ method: "POST", headers: {}, body: { paperTitle: "Custom paper", shiftKey: "custom-paper", maxScore: 100 } }, res);
  expect(res.statusCode).toBe(200);
  expect(res.body).toMatchObject({ isEstimated: true, p99Score: 63 });
});

it("does not trigger a paid lookup even when a public caller forces a refresh", async () => {
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const res = response();
  await handler({ method: "POST", headers: {}, body: { paperTitle: "JEE Main 2025 2 April Shift 1", shiftKey: "shift", forceRefresh: true } }, res);
  expect(res.statusCode).toBe(200);
  expect(res.body.isEstimated).toBe(true);
  expect(fetchMock).not.toHaveBeenCalled();
});
