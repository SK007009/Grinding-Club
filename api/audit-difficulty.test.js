import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), getUser: vi.fn(), read: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({
  auth: { getUser: mocks.getUser }, rpc: mocks.rpc,
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.read }) }) }),
}) }));
vi.mock("./_lib/trustedAuditPaper.js", () => ({ loadTrustedAuditPaper: async () => [{ id: "q1", prompt: "A valid trusted question", solution: "Solution" }] }));
import handler from "./audit-difficulty.js";

it("rejects public audit generation before using an AI provider", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const res = { setHeader: vi.fn(), status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ method: "POST", headers: {}, body: { isPyq: true } }, res);
  expect(res.statusCode).toBe(503);
  expect(fetchMock).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
});

it("requires a valid session before reading or claiming an audit", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  vi.stubEnv("DIFFICULTY_AUDITS_ENABLED", "true");
  const res = { setHeader: vi.fn(), status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ method: "POST", headers: {}, body: { paperId: "paper" } }, res);
  expect(res.statusCode).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
});

it("does not call the provider when the shared audit limit is reached", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  vi.stubEnv("DIFFICULTY_AUDITS_ENABLED", "true");
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.read.mockResolvedValue({ data: null, error: null });
  mocks.rpc.mockResolvedValue({ data: "rate_limited", error: null });
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const res = { setHeader: vi.fn(), status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ method: "POST", headers: { authorization: "Bearer token" }, body: { paperId: "paper", questions: [{ prompt: "untrusted" }] } }, res);
  expect(res.statusCode).toBe(429);
  expect(fetchMock).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
});
