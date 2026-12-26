import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ profile: null }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.profile, error: null }) }) }) }),
  }),
}));
import handler from "./parse-pdf.js";

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "server-test-key");
});
afterEach(() => vi.unstubAllEnvs());

function response() {
  return { setHeader: vi.fn(), statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

it("rejects an expired trial at the starter limit before using an AI provider", async () => {
  mocks.profile = { plan_tier: "pro", trial_ends_at: "2020-01-01T00:00:00Z", plan_expires_at: null, pdf_parses_used: 3, pdf_parse_limit: 10 };
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const res = response();
  await handler({ method: "POST", headers: { authorization: "Bearer token" }, body: { images: [] } }, res);
  expect(res.statusCode).toBe(402);
  expect(res.body.quota).toMatchObject({ tier: "starter", limit: 3, used: 3 });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("rejects an active trial that has reached its limit", async () => {
  mocks.profile = { plan_tier: "pro", trial_ends_at: "2999-01-01T00:00:00Z", plan_expires_at: null, pdf_parses_used: 10, pdf_parse_limit: 10 };
  const res = response();
  await handler({ method: "POST", headers: { authorization: "Bearer token" }, body: { images: [] } }, res);
  expect(res.statusCode).toBe(402);
  expect(res.body.quota).toMatchObject({ tier: "pro", limit: 10, used: 10 });
});
