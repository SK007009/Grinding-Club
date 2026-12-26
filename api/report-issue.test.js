import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), getUser: vi.fn(), profile: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({
  auth: { getUser: mocks.getUser }, rpc: mocks.rpc,
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }) }),
}) }));
import handler from "./report-issue.js";
const response = () => ({ setHeader: vi.fn(), status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const request = (body, headers = {}) => ({ method: "POST", headers, body });
beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "server-test-key");
  mocks.rpc.mockReset().mockResolvedValue({ data: "ok", error: null });
  mocks.getUser.mockReset(); mocks.profile.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

it("silently discards honeypot submissions", async () => {
  const res = response(); await handler(request({ website: "spam" }), res);
  expect(res.statusCode).toBe(200); expect(mocks.rpc).not.toHaveBeenCalled();
});
it("validates message, category and size before storage", async () => {
  for (const body of [{ category: "bug", message: "bad" }, { category: "unknown", message: "A long enough report" }, { category: "bug", message: "x".repeat(17000) }]) {
    const res = response(); await handler(request(body), res); expect([400, 413]).toContain(res.statusCode);
  }
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("stores a guest report with only allowed context and no URL query", async () => {
  const res = response(); await handler(request({ category: "question_error", message: "A broken question", pageUrl: "/analysis/123?token=secret", context: { paperId: "paper-1", questionNumber: 4, source: "pyq", extra: "secret" } }), res);
  expect(res.statusCode).toBe(200);
  expect(mocks.rpc).toHaveBeenCalledWith("submit_feedback_report", expect.objectContaining({ p_user_id: null, p_page_url: null, p_context: { paperId: "paper-1", questionNumber: 4, source: "pyq" } }));
});
it("verifies identity and fails closed on a shared limit", async () => {
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.profile.mockResolvedValue({ data: { plan_tier: "pro" }, error: null });
  mocks.rpc.mockResolvedValue({ data: "rate_limited", error: null });
  const res = response(); await handler(request({ category: "bug", message: "Something is broken" }, { authorization: "Bearer valid" }), res);
  expect(res.statusCode).toBe(429);
  expect(mocks.rpc).toHaveBeenCalledWith("submit_feedback_report", expect.objectContaining({ p_user_id: "user-1", p_plan_tier: "pro" }));
});
it("rejects invalid tokens and missing storage", async () => {
  mocks.getUser.mockResolvedValue({ data: { user: null }, error: {} });
  const res = response(); await handler(request({ category: "bug", message: "Something is broken" }, { authorization: "Bearer bad" }), res);
  expect(res.statusCode).toBe(401); expect(mocks.rpc).not.toHaveBeenCalled();
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  const missing = response(); await handler(request({ category: "bug", message: "Something is broken" }), missing);
  expect(missing.statusCode).toBe(503);
});
