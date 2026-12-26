import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: () => ({ select: mocks.select }) }),
}));

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); vi.clearAllMocks(); });

it("loads trial and paid expiry so the client can determine the effective tier", async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.test");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "public-test-key");
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle });
  mocks.maybeSingle.mockResolvedValue({ data: { id: "user-1", plan_tier: "pro", trial_ends_at: "2999-01-01T00:00:00Z" }, error: null });
  const { getProfile, resolveEffectiveTier } = await import("./supabase");
  const profile = await getProfile("user-1");
  expect(mocks.select.mock.calls[0][0]).toContain("trial_ends_at");
  expect(mocks.select.mock.calls[0][0]).toContain("plan_expires_at");
  expect(resolveEffectiveTier(profile)).toBe("pro");
});
