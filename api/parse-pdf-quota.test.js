import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({
  auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
  rpc: mocks.rpc,
}) }));
import handler from "./parse-pdf.js";

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "server-test-key");
  vi.stubEnv("PDF_EXTRACTION_ENABLED", "true");
  mocks.rpc.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

function response() { return { setHeader: vi.fn(), status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }
function request(overrides = {}) { return { method: "POST", headers: { authorization: "Bearer token" }, body: { images: [{ page: 1, data: "/9j/2Q==" }], jobId: "1f07bb04-787b-47c4-b30f-895e4833754f", batchIndex: 0, totalBatches: 1, ...overrides } }; }

it("defaults to unavailable until explicitly enabled", async () => {
  vi.stubEnv("PDF_EXTRACTION_ENABLED", "");
  const res = response();
  await handler(request(), res);
  expect(res.statusCode).toBe(503);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("fails closed when reservations are unavailable", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: { message: "missing function" } });
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const res = response();
  await handler(request(), res);
  expect(res.statusCode).toBe(503);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("enforces the database quota before a provider call", async () => {
  mocks.rpc.mockResolvedValue({ data: { status: "quota", tier: "starter", used: 3, limit: 3 }, error: null });
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const res = response();
  await handler(request(), res);
  expect(res.statusCode).toBe(402);
  expect(res.body.quota).toMatchObject({ tier: "starter", used: 3, limit: 3 });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("rejects replayed batches before a provider call", async () => {
  mocks.rpc.mockResolvedValue({ data: { status: "invalid" }, error: null });
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const res = response();
  await handler(request(), res);
  expect(res.statusCode).toBe(409);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("does not let a caller disguise a non-final batch as final", async () => {
  const res = response();
  await handler(request({ totalBatches: 2, isFinalBatch: true }), res);
  expect(res.statusCode).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
