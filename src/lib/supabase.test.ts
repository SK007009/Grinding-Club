import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clientMocks = vi.hoisted(() => ({
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: clientMocks, from: clientMocks.from }),
}));
import schemaSql from "../../supabase/schema.sql?raw";
import {
  buildCheckoutUrl,
  buildOAuthRedirectUrl,
  canUsePdfToCbt,
  canUseCloudSync,
  ensureProfileRow,
  getCheckoutUrlForTier,
  isProProfile,
  isTrialActive,
  mapAuthErrorMessage,
  normalizePlanTier,
  quotaFromApiPayload,
  PRO_PDF_PARSE_LIMIT,
  PRO_PLUS_PDF_PARSE_LIMIT,
  PRO_TRIAL_DAYS,
  quotaFromProfile,
  quotaRemaining,
  readCheckoutReturn,
  resolveEffectiveTier,
  revisionNotebookRow,
  trialDaysRemaining,
  readOAuthCallbackError,
  resolveDisplayNameFromMetadata,
  sanitizeAuthReturnPath,
  stripAuthCallbackParams,
} from "./supabase";

const INVALID = "Incorrect email or password. Check both and try again.";
const CONFIRM = "Confirm your email first — open the link we sent, then sign in.";
const EXISTS = "An account with this email already exists. Sign in instead.";
const WEAK = "Choose a stronger password (at least 6 characters).";
const RATE = "Too many email attempts. Wait a minute, then try again.";
const PROVIDER =
  "Google sign-in isn't available right now. Use email and password, or try again later.";
const DENIED = "Google sign-in was cancelled or denied. Try again.";
const NETWORK = "Network error — check your connection and try again.";
const GENERIC = "Something went wrong. Please try again.";

function profileWith(overrides: Record<string, unknown> = {}) {
  return {
    id: "user-1",
    email: "aspirant@example.com",
    full_name: "Aspirant One",
    plan_tier: "free" as const,
    pdf_parses_used: 1,
    pdf_parse_limit: 3,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("Task 8.8 — 4-tier entitlement helpers", () => {
  const NOW = 1_900_000_000_000;
  const DAY = 86_400_000;
  const ISO = (ms: number) => new Date(ms).toISOString();

  it("normalizes legacy and unknown tiers to starter", () => {
    expect(normalizePlanTier("starter")).toBe("starter");
    expect(normalizePlanTier("pro")).toBe("pro");
    expect(normalizePlanTier("pro_plus")).toBe("pro_plus");
    expect(normalizePlanTier("ultra")).toBe("ultra");
    expect(normalizePlanTier("free")).toBe("starter");
    expect(normalizePlanTier(null)).toBe("starter");
    expect(normalizePlanTier(undefined)).toBe("starter");
    expect(normalizePlanTier("premium")).toBe("starter");
    expect(PRO_TRIAL_DAYS).toBe(14);
    expect(PRO_PDF_PARSE_LIMIT).toBe(10);
    expect(PRO_PLUS_PDF_PARSE_LIMIT).toBe(30);
  });

  it("detects an active trial and counts whole remaining days", () => {
    const profile = profileWith({
      plan_tier: "pro",
      trial_ends_at: ISO(NOW + 10.2 * DAY),
    });
    expect(isTrialActive(profile, NOW)).toBe(true);
    expect(trialDaysRemaining(profile, NOW)).toBe(11);
    expect(isTrialActive(profile, NOW + 11 * DAY)).toBe(false);
    expect(trialDaysRemaining(profile, NOW + 11 * DAY)).toBe(0);
    expect(isTrialActive(profileWith({ plan_tier: "pro" }), NOW)).toBe(false);
    expect(isTrialActive(profileWith({ plan_tier: "ultra" }), NOW)).toBe(false);
    expect(
      isTrialActive(
        profileWith({ plan_tier: "pro", trial_ends_at: "not-a-date" }),
        NOW,
      ),
    ).toBe(false);
    expect(
      trialDaysRemaining(profileWith({ plan_tier: "pro" }), NOW),
    ).toBe(0);
  });

  it("resolves effective tiers and expiry", () => {
    expect(resolveEffectiveTier(null, NOW)).toBe("starter");
    expect(
      resolveEffectiveTier(
        profileWith({ plan_tier: "pro", trial_ends_at: ISO(NOW + DAY) }),
        NOW,
      ),
    ).toBe("pro");
    expect(
      resolveEffectiveTier(
        profileWith({ plan_tier: "pro", trial_ends_at: ISO(NOW - 1) }),
        NOW,
      ),
    ).toBe("starter");
    expect(
      resolveEffectiveTier(profileWith({ plan_tier: "pro_plus" }), NOW),
    ).toBe("pro_plus");
    expect(
      resolveEffectiveTier(
        profileWith({
          plan_tier: "pro_plus",
          plan_expires_at: ISO(NOW - 1),
        }),
        NOW,
      ),
    ).toBe("starter");
    expect(resolveEffectiveTier(profileWith({ plan_tier: "ultra" }), NOW)).toBe(
      "ultra",
    );
    expect(
      resolveEffectiveTier(
        profileWith({
          plan_tier: "ultra",
          plan_expires_at: "garbage",
        }),
        NOW,
      ),
    ).toBe("ultra");
    expect(resolveEffectiveTier(profileWith({ plan_tier: "free" }), NOW)).toBe(
      "starter",
    );
    expect(resolveEffectiveTier(profileWith(), NOW)).toBe("starter");
  });

  it("grants signed-in accounts Pro through 16 February 2027 IST", () => {
    const before = Date.parse("2027-02-16T18:29:59.999Z");
    const after = Date.parse("2027-02-16T18:30:00.000Z");
    expect(resolveEffectiveTier(profileWith(), before)).toBe("pro");
    expect(canUseCloudSync(profileWith(), before)).toBe(true);
    expect(resolveEffectiveTier(profileWith(), after)).toBe("starter");
    expect(resolveEffectiveTier(null, before)).toBe("starter");
    expect(resolveEffectiveTier(profileWith({ plan_tier: "ultra" }), before)).toBe("ultra");
  });

  it("gates cloud sync and PDF-to-CBT by effective tier", () => {
    const future = ISO(NOW + DAY);
    const trial = profileWith({ plan_tier: "pro", trial_ends_at: future });
    const expired = profileWith({
      plan_tier: "pro",
      trial_ends_at: ISO(NOW - DAY),
    });
    expect(canUseCloudSync(trial, NOW)).toBe(true);
    expect(canUseCloudSync(profileWith({ plan_tier: "pro_plus" }), NOW)).toBe(true);
    expect(canUseCloudSync(profileWith({ plan_tier: "ultra" }), NOW)).toBe(true);
    expect(canUseCloudSync(expired, NOW)).toBe(false);
    expect(canUseCloudSync(profileWith(), NOW)).toBe(false);
    expect(canUsePdfToCbt(trial, NOW)).toBe(true);
    expect(canUsePdfToCbt(profileWith({ plan_tier: "pro_plus" }), NOW)).toBe(
      true,
    );
    expect(canUsePdfToCbt(profileWith({ plan_tier: "ultra" }), NOW)).toBe(true);
    expect(canUsePdfToCbt(expired, NOW)).toBe(false);
    expect(isProProfile(profileWith({ plan_tier: "ultra" }), NOW)).toBe(true);
  });

  it("builds Early Bird quota shapes with 10/30/unlimited caps", () => {
    const trial = quotaFromProfile(
      profileWith({
        plan_tier: "pro",
        trial_ends_at: ISO(NOW + DAY),
        pdf_parses_used: 4,
      }),
      NOW,
    );
    expect(trial).toMatchObject({ allowed: true, used: 4, limit: 10, tier: "pro" });
    expect(quotaRemaining(trial)).toBe(6);

    const plus = quotaFromProfile(
      profileWith({ plan_tier: "pro_plus", pdf_parses_used: 12 }),
      NOW,
    );
    expect(plus).toMatchObject({
      allowed: true,
      used: 12,
      limit: 30,
      tier: "pro_plus",
    });
    expect(quotaRemaining(plus)).toBe(18);

    const capped = quotaFromProfile(
      profileWith({ plan_tier: "pro_plus", pdf_parses_used: 30 }),
      NOW,
    );
    expect(capped.allowed).toBe(false);
    expect(quotaRemaining(capped)).toBe(0);

    const ultra = quotaFromProfile(
      profileWith({ plan_tier: "ultra", pdf_parses_used: 99 }),
      NOW,
    );
    expect(ultra).toMatchObject({ allowed: true, tier: "ultra" });
    expect(quotaRemaining(ultra)).toBeNull();

    const expired = quotaFromProfile(
      profileWith({
        plan_tier: "pro",
        trial_ends_at: ISO(NOW - DAY),
        pdf_parses_used: 2,
      }),
      NOW,
    );
    expect(expired).toMatchObject({
      allowed: true,
      used: 2,
      limit: 3,
      tier: "starter",
    });
  });

  it("derives API payload limits from the tier when omitted", () => {
    expect(quotaFromApiPayload({ tier: "pro_plus", used: 0 })).toMatchObject({
      tier: "pro_plus",
      limit: 30,
      allowed: true,
    });
    expect(
      quotaFromApiPayload({ tier: "pro_plus", used: 30, limit: 30 }),
    ).toMatchObject({ allowed: false });
    expect(quotaFromApiPayload({ tier: "pro", used: 9 })).toMatchObject({
      tier: "pro",
      limit: 10,
      allowed: true,
    });
    expect(quotaFromApiPayload({ tier: "pro", used: 10 })).toMatchObject({
      allowed: false,
    });
    expect(quotaFromApiPayload({ tier: "ultra", used: 99, limit: 3 })).toMatchObject(
      { tier: "ultra", limit: 0, allowed: true },
    );
    expect(quotaFromApiPayload({ tier: "free", used: 1 })).toMatchObject({
      tier: "starter",
      limit: 3,
      allowed: true,
    });
    expect(quotaFromApiPayload({ tier: "weird", used: 1, limit: 3 })).toMatchObject(
      { tier: "starter" },
    );
  });

  it("resolves tier checkout URLs with an explicit legacy fallback", () => {
    expect(
      getCheckoutUrlForTier("pro_plus", {
        VITE_PRO_PLUS_CHECKOUT_URL: "https://pay.example.com/plus",
        VITE_ULTRA_CHECKOUT_URL: "https://pay.example.com/ultra",
      }),
    ).toBe("https://pay.example.com/plus");
    expect(
      getCheckoutUrlForTier("ultra", {
        VITE_PRO_PLUS_CHECKOUT_URL: "https://pay.example.com/plus",
        VITE_ULTRA_CHECKOUT_URL: "https://pay.example.com/ultra",
      }),
    ).toBe("https://pay.example.com/ultra");
    expect(
      getCheckoutUrlForTier("ultra", {
        VITE_PRO_CHECKOUT_URL: "https://pay.example.com/legacy",
      }),
    ).toBe("https://pay.example.com/legacy");
    expect(getCheckoutUrlForTier("ultra", {})).toBeNull();
    expect(
      getCheckoutUrlForTier("ultra", {
        VITE_ULTRA_CHECKOUT_URL: "javascript:alert(1)",
      }),
    ).toBeNull();
    expect(
      getCheckoutUrlForTier("pro_plus", {
        VITE_PRO_PLUS_CHECKOUT_URL: "not a url",
        VITE_PRO_CHECKOUT_URL: "https://pay.example.com/legacy",
      }),
    ).toBe("https://pay.example.com/legacy");
  });
});

describe("Task 8.2 — checkout URL and return parsing", () => {
  it("rejects blank, invalid and non-http checkout bases", () => {
    expect(buildCheckoutUrl(undefined)).toBeNull();
    expect(buildCheckoutUrl("")).toBeNull();
    expect(buildCheckoutUrl("   ")).toBeNull();
    expect(buildCheckoutUrl("not a url")).toBeNull();
    expect(buildCheckoutUrl("javascript:alert(1)")).toBeNull();
    expect(buildCheckoutUrl("data:text/html,x")).toBeNull();
    expect(buildCheckoutUrl("ftp://example.com/upgrade")).toBeNull();
    expect(buildCheckoutUrl("http://pay.example.com/upgrade", { userId: "user-1", email: "student@example.com" })).toBeNull();
  });

  it("preserves the base query/hash and appends user reference metadata", () => {
    const built = buildCheckoutUrl(
      "https://pay.example.com/upgrade?plan=pro#top",
      { userId: "user-1", email: "aspirant+pro@example.com" },
    );
    expect(built).not.toBeNull();
    const url = new URL(built as string);
    expect(url.origin + url.pathname).toBe("https://pay.example.com/upgrade");
    expect(url.hash).toBe("#top");
    expect(url.searchParams.get("plan")).toBe("pro");
    expect(url.searchParams.get("client_reference_id")).toBe("user-1");
    expect(url.searchParams.get("prefilled_email")).toBe(
      "aspirant+pro@example.com",
    );
  });

  it("returns the base unchanged when there is no user metadata", () => {
    const built = buildCheckoutUrl("http://localhost:3000/upgrade");
    expect(built).toBe("http://localhost:3000/upgrade");
  });

  it("detects the upgrade return and strips only checkout keys", () => {
    expect(readCheckoutReturn("?upgraded=1&tab=pdf&checkout=abc&session_id=x")).toEqual({
      upgraded: true,
      cleanSearch: "?tab=pdf",
    });
    expect(readCheckoutReturn("?tab=pdf&upgraded=true").upgraded).toBe(true);
    expect(readCheckoutReturn("?upgraded=0&tab=pdf")).toEqual({
      upgraded: false,
      cleanSearch: "?tab=pdf",
    });
    expect(readCheckoutReturn("?tab=pdf")).toEqual({
      upgraded: false,
      cleanSearch: "?tab=pdf",
    });
    expect(readCheckoutReturn("")).toEqual({ upgraded: false, cleanSearch: "" });
  });

  it("normalizes 402 API quota payloads without negative values", () => {
    expect(quotaFromApiPayload(null)).toBeUndefined();
    expect(quotaFromApiPayload(undefined)).toBeUndefined();

    expect(
      quotaFromApiPayload({ used: 2, limit: 3, tier: "free" }),
    ).toMatchObject({ used: 2, limit: 3, tier: "starter", allowed: true });
    expect(
      quotaFromApiPayload({ used: 3, limit: 3, tier: "free" }),
    ).toMatchObject({ allowed: false });
    expect(
      quotaFromApiPayload({ used: 9, limit: 10, tier: "pro" }),
    ).toMatchObject({ allowed: true, tier: "pro" });
    expect(
      quotaFromApiPayload({ used: 10, limit: 10, tier: "pro" }),
    ).toMatchObject({ allowed: false, tier: "pro" });
    expect(
      quotaFromApiPayload({ used: -4, limit: 0, tier: "free" }),
    ).toMatchObject({ used: 0, limit: 3, tier: "starter", allowed: true });
    expect(
      quotaFromApiPayload({ used: Number.NaN, limit: Number.NaN }),
    ).toMatchObject({ used: 0, limit: 3, tier: "starter", allowed: true });
    expect(
      quotaFromApiPayload({ used: 1.9, limit: 3.9, tier: "free" }),
    ).toMatchObject({ used: 1, limit: 3, tier: "starter" });
  });
});

describe("Task 8.1 — entitlement and quota helpers", () => {
  beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(Date.parse("2028-01-01T00:00:00Z")); });
  afterEach(() => { vi.restoreAllMocks(); });
  it("detects Pro only for an active trial", () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(
      isProProfile(profileWith({ plan_tier: "pro", trial_ends_at: future })),
    ).toBe(true);
    expect(isProProfile(profileWith({ plan_tier: "pro" }))).toBe(false);
    expect(isProProfile(profileWith())).toBe(false);
    expect(isProProfile(null)).toBe(false);
    expect(
      canUseCloudSync(profileWith({ plan_tier: "pro", trial_ends_at: future })),
    ).toBe(true);
    expect(canUseCloudSync(profileWith())).toBe(false);
    expect(canUseCloudSync(null)).toBe(false);
  });

  it("computes remaining imports per tier and treats Ultra as unlimited", () => {
    const remaining = (
      tier: "starter" | "pro" | "pro_plus" | "ultra",
      used: number,
    ) =>
      quotaRemaining({ allowed: true, used, limit: 3, tier, isGuest: false });

    expect(remaining("starter", 1)).toBe(2);
    expect(remaining("starter", 5)).toBe(0);
    expect(remaining("starter", -2)).toBe(3);
    expect(remaining("starter", Number.NaN)).toBe(3);
    expect(remaining("pro", 4)).toBe(6);
    expect(remaining("pro", 10)).toBe(0);
    expect(remaining("pro_plus", 12)).toBe(18);
    expect(remaining("pro_plus", 30)).toBe(0);
    expect(remaining("ultra", 99)).toBeNull();
  });

  it("clamps profile quota values and keeps the guest fallback", () => {
    const free = quotaFromProfile(profileWith());
    expect(free).toMatchObject({ used: 1, limit: 3, allowed: true, isGuest: false });

    const clamped = quotaFromProfile(
      profileWith({
        pdf_parses_used: -2,
        pdf_parse_limit: 2.9,
      }),
    );
    expect(clamped.used).toBe(0);
    expect(clamped.limit).toBe(3);
    expect(clamped.allowed).toBe(true);

    const nan = quotaFromProfile(
      profileWith({ pdf_parses_used: Number.NaN, pdf_parse_limit: Number.NaN }),
    );
    expect(nan.used).toBe(0);
    expect(nan.limit).toBe(3);
    expect(nan.allowed).toBe(true);

    const pro = quotaFromProfile(
      profileWith({
        plan_tier: "pro",
        trial_ends_at: new Date(Date.now() + 86_400_000).toISOString(),
        pdf_parses_used: 4,
        pdf_parse_limit: 3,
      }),
    );
    expect(pro.allowed).toBe(true);
    expect(pro.tier).toBe("pro");
    expect(pro.limit).toBe(10);

    const guest = quotaFromProfile(null);
    expect(guest).toMatchObject({
      used: 0,
      limit: 3,
      allowed: true,
      isGuest: true,
      tier: "starter",
    });
  });
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function importConfigured() {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-anon-key");
  vi.resetModules();
  return import("./supabase");
}

describe("Task 7.1 — mapAuthErrorMessage", () => {
  it("maps Supabase auth error codes to actionable copy", () => {
    expect(mapAuthErrorMessage({ code: "invalid_credentials" })).toBe(INVALID);
    expect(mapAuthErrorMessage({ code: "email_not_confirmed" })).toBe(CONFIRM);
    expect(mapAuthErrorMessage({ code: "user_already_exists" })).toBe(EXISTS);
    expect(mapAuthErrorMessage({ code: "email_exists" })).toBe(EXISTS);
    expect(mapAuthErrorMessage({ code: "weak_password" })).toBe(WEAK);
    expect(mapAuthErrorMessage({ code: "over_email_send_rate_limit" })).toBe(
      RATE,
    );
    expect(mapAuthErrorMessage({ code: "over_request_rate_limit" })).toBe(RATE);
  });

  it("maps HTTP 429 and common message fallbacks", () => {
    expect(mapAuthErrorMessage({ status: 429, message: "slow down" })).toBe(
      RATE,
    );
    expect(
      mapAuthErrorMessage(new Error("Invalid login credentials")),
    ).toBe(INVALID);
    expect(
      mapAuthErrorMessage(new Error("Email not confirmed")),
    ).toBe(CONFIRM);
    expect(
      mapAuthErrorMessage(new Error("User already registered")),
    ).toBe(EXISTS);
    expect(
      mapAuthErrorMessage(new Error("Password should be at least 6 characters")),
    ).toBe(WEAK);
  });

  it("maps provider, network, unknown and null failures without raw text", () => {
    expect(
      mapAuthErrorMessage({
        code: "validation_failed",
        message: "provider is not enabled",
      }),
    ).toBe(PROVIDER);
    expect(mapAuthErrorMessage({ code: "access_denied" })).toBe(DENIED);
    expect(mapAuthErrorMessage(new TypeError("Failed to fetch"))).toBe(NETWORK);
    expect(mapAuthErrorMessage(new Error("NetworkError when attempting"))).toBe(
      NETWORK,
    );
    expect(mapAuthErrorMessage(new Error("boom: secret stack"))).toBe(GENERIC);
    expect(mapAuthErrorMessage(null)).toBe(GENERIC);
    expect(mapAuthErrorMessage(undefined)).toBe(GENERIC);
  });
});

describe("Task 7.1 — sanitizeAuthReturnPath", () => {
  it("keeps safe same-origin relative paths", () => {
    expect(sanitizeAuthReturnPath("/upload-pdf?tab=draft")).toBe(
      "/upload-pdf?tab=draft",
    );
    expect(sanitizeAuthReturnPath("/analysis/abc?tab=solutions")).toBe(
      "/analysis/abc?tab=solutions",
    );
    expect(sanitizeAuthReturnPath("/pyqs#papers")).toBe("/pyqs#papers");
  });

  it("strips auth callback keys from query and hash", () => {
    expect(
      sanitizeAuthReturnPath(
        "/analysis/abc?code=123&tab=solutions#access_token=t&type=recovery",
      ),
    ).toBe("/analysis/abc?tab=solutions");
    expect(
      sanitizeAuthReturnPath("/upload-pdf?error=access_denied&error_description=x"),
    ).toBe("/upload-pdf");
  });

  it("rejects absolute, protocol-relative and blank values", () => {
    expect(sanitizeAuthReturnPath("https://evil.test/x")).toBeNull();
    expect(sanitizeAuthReturnPath("//evil.test/x")).toBeNull();
    expect(sanitizeAuthReturnPath("javascript:alert(1)")).toBeNull();
    expect(sanitizeAuthReturnPath("")).toBeNull();
    expect(sanitizeAuthReturnPath(null)).toBeNull();
    expect(sanitizeAuthReturnPath(undefined)).toBeNull();
  });
});

describe("Task 7.1 — buildOAuthRedirectUrl", () => {
  it("defaults to the origin root and normalises trailing slashes", () => {
    expect(buildOAuthRedirectUrl("https://app.test")).toBe(
      "https://app.test/",
    );
    expect(buildOAuthRedirectUrl("https://app.test///")).toBe(
      "https://app.test/",
    );
    expect(buildOAuthRedirectUrl("https://app.test", "/")).toBe(
      "https://app.test/",
    );
  });

  it("appends only a sanitized path and never callback params", () => {
    expect(buildOAuthRedirectUrl("https://app.test", "/mistakes?x=1")).toBe(
      "https://app.test/mistakes?x=1",
    );
    expect(
      buildOAuthRedirectUrl(
        "https://app.test",
        "/upload-pdf?code=1#access_token=t",
      ),
    ).toBe("https://app.test/upload-pdf");
    expect(buildOAuthRedirectUrl("https://app.test", "https://evil.test/x")).toBe(
      "https://app.test/",
    );
  });
});

describe("Task 7.1 — resolveDisplayNameFromMetadata", () => {
  it("resolves full_name → name → email prefix → Student", () => {
    expect(
      resolveDisplayNameFromMetadata({ full_name: "  Ada Lovelace  " }),
    ).toBe("Ada Lovelace");
    expect(resolveDisplayNameFromMetadata({ name: "Grace Hopper" })).toBe(
      "Grace Hopper",
    );
    expect(
      resolveDisplayNameFromMetadata(
        { full_name: "   ", name: "Katherine Johnson" },
        "k@example.com",
      ),
    ).toBe("Katherine Johnson");
    expect(resolveDisplayNameFromMetadata({}, "aspirant@example.com")).toBe(
      "aspirant",
    );
    expect(resolveDisplayNameFromMetadata(null, null)).toBe("Student");
    expect(resolveDisplayNameFromMetadata(undefined, "")).toBe("Student");
  });
});

describe("Task 7.1 — stripAuthCallbackParams", () => {
  it("removes query and hash callback keys while preserving ordinary params", () => {
    expect(
      stripAuthCallbackParams(
        "https://app.test/upload-pdf?code=1&tab=draft#access_token=t&type=recovery",
      ),
    ).toBe("https://app.test/upload-pdf?tab=draft");
    expect(
      stripAuthCallbackParams(
        "https://app.test/analysis/x?error=access_denied&error_description=nope",
      ),
    ).toBe("https://app.test/analysis/x");
  });

  it("keeps ordinary hashes, relative URLs and is idempotent", () => {
    expect(stripAuthCallbackParams("/pyqs#papers")).toBe("/pyqs#papers");
    const once = stripAuthCallbackParams(
      "https://app.test/mistakes?code=1&keep=1",
    );
    expect(once).toBe("https://app.test/mistakes?keep=1");
    expect(stripAuthCallbackParams(once)).toBe(once);
  });
});

describe("Task 8.6 — cloud sync entitlement", () => {
  beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(Date.parse("2028-01-01T00:00:00Z")); });
  afterEach(() => { vi.restoreAllMocks(); });
  const attempt = {
    id: "attempt-1",
    test_source: "custom_pdf" as const,
    test_title: "Mini test",
    score: 2,
    max_score: 4,
    accuracy: 0.5,
    responses_json: [],
  };

  it("syncs an attempt for Pro and makes retries idempotent", async () => {
    const single = vi.fn().mockResolvedValue({ data: { id: "attempt-1" }, error: null });
    const select = vi.fn(() => ({ single }));
    const upsert = vi.fn(() => ({ select }));
    clientMocks.from.mockReturnValue({ upsert });
    const mod = await importConfigured();

    await expect(
      mod.saveTestAttempt(
        attempt,
        profileWith({
          plan_tier: "pro",
          trial_ends_at: new Date(Date.now() + 86_400_000).toISOString(),
        }) as never,
      ),
    ).resolves.toMatchObject({ id: "attempt-1" });
    expect(clientMocks.from).toHaveBeenCalledWith("test_attempts");
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: "attempt-1", user_id: "user-1" }),
      { onConflict: "id" },
    );
  });

  it("rejects a downgraded Free profile without touching local stores", async () => {
    const mod = await importConfigured();
    localStorage.setItem("sentinel", "keep");
    sessionStorage.setItem("sentinel", "keep");

    await expect(
      mod.saveTestAttempt(attempt, profileWith({ plan_tier: "free" }) as never),
    ).rejects.toMatchObject({ reason: "cloud_sync" });

    expect(clientMocks.from).not.toHaveBeenCalled();
    expect(localStorage.getItem("sentinel")).toBe("keep");
    expect(sessionStorage.getItem("sentinel")).toBe("keep");
  });
});

describe("Task 8.12 — revision notebook cloud mirror", () => {
  beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(Date.parse("2028-01-01T00:00:00Z")); });
  afterEach(() => { vi.restoreAllMocks(); });
  const notebooks = [
    { id: "notebook-1", name: "Physics", createdAt: Date.UTC(2026, 0, 2) },
  ];

  it("maps onto the schema columns and rejects unnamed rows", () => {
    expect(
      revisionNotebookRow(
        {
          id: "notebook-1",
          name: "  Physics  ",
          subject: "Physics",
          createdAt: Date.UTC(2026, 0, 2),
        },
        "user-1",
      ),
    ).toEqual({
      user_id: "user-1",
      name: "Physics",
      subject: "Physics",
      updated_at: new Date(Date.UTC(2026, 0, 2)).toISOString(),
    });
    expect(revisionNotebookRow({ id: "x", name: "   " }, "user-1")).toBeNull();
    expect(revisionNotebookRow({ id: "x", name: "Kinetics" }, "")).toBeNull();
  });

  it("mirrors notebooks for every cloud tier and skips Starter", async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    clientMocks.from.mockReturnValue({ insert });
    const mod = await importConfigured();
    localStorage.setItem("sentinel", "keep");

    await expect(
      mod.syncRevisionNotebooks(
        notebooks,
        profileWith({ plan_tier: "starter" }) as never,
      ),
    ).resolves.toBe(0);
    expect(insert).not.toHaveBeenCalled();

    await expect(
      mod.syncRevisionNotebooks(
        notebooks,
        profileWith({ plan_tier: "pro_plus" }) as never,
      ),
    ).resolves.toBe(1);
    await expect(
      mod.syncRevisionNotebooks(
        notebooks,
        profileWith({ plan_tier: "ultra" }) as never,
      ),
    ).resolves.toBe(1);
    await expect(
      mod.syncRevisionNotebooks(
        notebooks,
        profileWith({
          plan_tier: "pro",
          trial_ends_at: new Date(Date.now() + 86_400_000).toISOString(),
        }) as never,
      ),
    ).resolves.toBe(1);

    expect(clientMocks.from).toHaveBeenCalledWith("revision_notebooks");
    expect(insert).toHaveBeenCalledWith([
      expect.objectContaining({ user_id: "user-1", name: "Physics" }),
    ]);
    expect(localStorage.getItem("sentinel")).toBe("keep");
  });

  it("skips an expired Pro trial without touching Supabase", async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    clientMocks.from.mockReturnValue({ insert });
    const mod = await importConfigured();

    await expect(
      mod.syncRevisionNotebooks(
        notebooks,
        profileWith({
          plan_tier: "pro",
          trial_ends_at: new Date(Date.now() - 86_400_000).toISOString(),
        }) as never,
      ),
    ).resolves.toBe(0);
    expect(insert).not.toHaveBeenCalled();
  });

  it("swallows Supabase failures instead of throwing", async () => {
    const insert = vi.fn().mockRejectedValue(new Error("network down"));
    clientMocks.from.mockReturnValue({ insert });
    const mod = await importConfigured();

    await expect(
      mod.syncRevisionNotebooks(
        notebooks,
        profileWith({ plan_tier: "ultra" }) as never,
      ),
    ).resolves.toBe(0);
  });

  it("deletes a notebook by name for cloud tiers only", async () => {
    const eqName = vi.fn().mockResolvedValue({ error: null });
    const eqUser = vi.fn(() => ({ eq: eqName }));
    const del = vi.fn(() => ({ eq: eqUser }));
    clientMocks.from.mockReturnValue({ delete: del });
    const mod = await importConfigured();

    await expect(
      mod.deleteRevisionNotebookFromCloud(
        "Physics",
        profileWith({ plan_tier: "starter" }) as never,
      ),
    ).resolves.toBe(false);
    expect(del).not.toHaveBeenCalled();

    await expect(
      mod.deleteRevisionNotebookFromCloud(
        "Physics",
        profileWith({ plan_tier: "ultra" }) as never,
      ),
    ).resolves.toBe(true);
    expect(clientMocks.from).toHaveBeenCalledWith("revision_notebooks");
    expect(eqUser).toHaveBeenCalledWith("user_id", "user-1");
    expect(eqName).toHaveBeenCalledWith("name", "Physics");
  });
});

describe("Task 8.9 — 4-tier schema and signup trial", () => {
  it("allows all four tiers and migrates legacy free rows", () => {
    const table = schemaSql.slice(
      schemaSql.indexOf("create table if not exists public.profiles"),
      schemaSql.indexOf("comment on column public.profiles.plan_tier"),
    );
    for (const tier of ["starter", "pro", "pro_plus", "ultra"]) {
      expect(table).toContain(`'${tier}'`);
    }
    expect(schemaSql).toMatch(/default 'starter'/);
    expect(schemaSql).toMatch(
      /update public\.profiles\s+set plan_tier = 'starter'\s+where plan_tier = 'free'/i,
    );
    expect(schemaSql).toMatch(
      /alter table public\.profiles drop constraint if exists profiles_plan_tier_check/i,
    );
    expect(schemaSql).toMatch(
      /\badd constraint profiles_plan_tier_check\s+check \(plan_tier in \('starter', 'pro', 'pro_plus', 'ultra'\)\)/i,
    );
  });

  it("adds trial and paid expiry timestamps", () => {
    expect(schemaSql).toMatch(
      /alter table public\.profiles add column if not exists trial_ends_at timestamptz/i,
    );
    expect(schemaSql).toMatch(
      /alter table public\.profiles add column if not exists plan_expires_at timestamptz/i,
    );
  });

  it("grants a 14-day Pro trial with 10 parses and keeps the name fallback", () => {
    const start = schemaSql.indexOf("function public.handle_new_user");
    const end = schemaSql.indexOf("drop trigger if exists on_auth_user_created");
    const trigger = schemaSql.slice(start, end);
    expect(trigger).toContain("'pro'");
    expect(trigger).toMatch(/now\(\) \+ interval '14 days'/i);
    expect(trigger).not.toMatch(/21 days/i);
    expect(trigger).toMatch(/\b10\b/);
    expect(trigger).toContain("trial_ends_at");
    expect(trigger).toContain("->> 'full_name'");
    expect(trigger).toContain("->> 'name'");
    expect(trigger).toContain("split_part");
  });

  it("guards both new billing timestamps for clients", () => {
    expect(schemaSql).toMatch(
      /new\.trial_ends_at is distinct from old\.trial_ends_at/i,
    );
    expect(schemaSql).toMatch(
      /new\.plan_expires_at is distinct from old\.plan_expires_at/i,
    );
    expect(schemaSql).toMatch(
      /revoke update \(trial_ends_at\) on table public\.profiles from authenticated, anon/i,
    );
    expect(schemaSql).toMatch(
      /revoke update \(plan_expires_at\) on table public\.profiles from authenticated, anon/i,
    );
  });

  it("makes consume_pdf_parse enforce 30/10/3 with Ultra uncapped", () => {
    const start = schemaSql.indexOf("function public.consume_pdf_parse");
    const end = schemaSql.indexOf("-- 2. test_attempts");
    const fn = schemaSql.slice(start, end);
    expect(fn).toContain("trial_ends_at");
    expect(fn).toContain("plan_expires_at");
    expect(fn).toMatch(/v_tier = 'pro_plus'/i);
    expect(fn).toMatch(/v_tier = 'ultra'/i);
    expect(fn).toMatch(/v_tier = 'pro'/i);
    expect(fn).toMatch(/v_limit := 30/i);
    expect(fn).toMatch(/v_limit := 10/i);
    expect(fn).toMatch(/v_limit := 3\b/i);
    expect(fn).toMatch(/v_uncapped := true/i);
    expect(fn).toMatch(/return query select false/i);
    expect(fn).toMatch(/v_used >= v_limit/i);
    expect(fn).toContain("security definer");
    expect(fn).not.toMatch(/v_tier = 'pro_plus' then\s+return query select false/i);
  });
});

describe("Task 8.5 — server-only billing events table", () => {
  it("creates an idempotent event table with RLS and no client grants", () => {
    expect(schemaSql).toMatch(
      /create table if not exists public\.billing_events/i,
    );
    expect(schemaSql).toMatch(/event_id text primary key/i);
    expect(schemaSql).toMatch(
      /alter table public\.billing_events enable row level security/i,
    );
    expect(schemaSql).toMatch(
      /revoke all on table public\.billing_events from anon,\s*authenticated/i,
    );
    expect(schemaSql).not.toMatch(/grant .* on table public\.billing_events/i);
    expect(schemaSql).not.toMatch(/policy .* on public\.billing_events/i);
  });

  it("keeps the profiles billing guards and revokes intact", () => {
    expect(schemaSql).toMatch(/protect_profile_billing_columns/);
    expect(schemaSql).toMatch(/errcode = '42501'/);
    expect(schemaSql).toMatch(
      /revoke update \(plan_tier\) on table public\.profiles from authenticated, anon/i,
    );
    expect(schemaSql).toMatch(
      /revoke update \(pdf_parses_used\) on table public\.profiles from authenticated, anon/i,
    );
  });
});

describe("Task 7.7 — profile bootstrap trigger", () => {
  it("falls back from full_name to name to the email local-part", () => {
    const start = schemaSql.indexOf("function public.handle_new_user");
    const end = schemaSql.indexOf("create trigger on_auth_user_created");
    const trigger = schemaSql.slice(start, end);

    expect(trigger).toContain("->> 'full_name'");
    expect(trigger).toContain("->> 'name'");
    expect(trigger).toContain("split_part");
    expect(trigger).toMatch(/coalesce/i);
    expect(trigger).toContain("on conflict (id) do nothing");
  });
});

describe("Task 7.4 — ensureProfileRow", () => {
  const user = { id: "user-1", email: "aspirant@example.com" };
  const profile = {
    id: "user-1",
    email: "aspirant@example.com",
    full_name: "Aspirant One",
    plan_tier: "free" as const,
    pdf_parses_used: 0,
    pdf_parse_limit: 3,
    created_at: "2026-01-01T00:00:00Z",
  };

  it("returns an existing row without inserting", async () => {
    const get = vi.fn().mockResolvedValue(profile);
    const insertMinimal = vi.fn().mockResolvedValue(undefined);

    await expect(
      ensureProfileRow({ get, insertMinimal }, user),
    ).resolves.toEqual(profile);
    expect(get).toHaveBeenCalledTimes(1);
    expect(insertMinimal).not.toHaveBeenCalled();
  });

  it("inserts only the minimal row then re-reads once the row is missing", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(profile);
    const insertMinimal = vi.fn().mockResolvedValue(undefined);

    await expect(
      ensureProfileRow({ get, insertMinimal }, user),
    ).resolves.toEqual(profile);
    expect(insertMinimal).toHaveBeenCalledTimes(1);
    expect(insertMinimal).toHaveBeenCalledWith("user-1", "aspirant@example.com");
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("recovers from a duplicate-key 23505 insert race", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(profile);
    const insertMinimal = vi.fn().mockRejectedValue({
      code: "23505",
      message: "duplicate key value violates unique constraint",
    });

    await expect(
      ensureProfileRow({ get, insertMinimal }, user),
    ).resolves.toEqual(profile);
  });

  it("returns null on retrieval/insert failures without looping", async () => {
    const failingGet = vi.fn().mockRejectedValue(new Error("offline"));
    const insertMinimal = vi.fn().mockResolvedValue(undefined);
    await expect(
      ensureProfileRow(
        { get: failingGet, insertMinimal },
        user,
      ),
    ).resolves.toBeNull();
    expect(insertMinimal).not.toHaveBeenCalled();

    const get = vi.fn().mockResolvedValue(null);
    const hardInsert = vi.fn().mockRejectedValue(new Error("rls denied"));
    await expect(
      ensureProfileRow({ get, insertMinimal: hardInsert }, user),
    ).resolves.toBeNull();
  });
});

describe("Task 7.2 — password reset/recovery helpers", () => {
  it("sends a reset email with and without a redirect", async () => {
    clientMocks.resetPasswordForEmail.mockResolvedValue({ error: null });
    const mod = await importConfigured();

    await mod.requestPasswordReset("aspirant@example.com");
    expect(clientMocks.resetPasswordForEmail).toHaveBeenCalledWith(
      "aspirant@example.com",
      undefined,
    );

    await mod.requestPasswordReset("aspirant@example.com", "https://app.test/");
    expect(clientMocks.resetPasswordForEmail).toHaveBeenLastCalledWith(
      "aspirant@example.com",
      { redirectTo: "https://app.test/" },
    );
  });

  it("updates the password through updateUser", async () => {
    clientMocks.updateUser.mockResolvedValue({ error: null });
    const mod = await importConfigured();

    await mod.updatePassword("secret123");
    expect(clientMocks.updateUser).toHaveBeenCalledWith({
      password: "secret123",
    });
  });

  it("throws Supabase errors and refuses unconfigured clients", async () => {
    clientMocks.resetPasswordForEmail.mockResolvedValue({
      error: { code: "over_email_send_rate_limit" },
    });
    const mod = await importConfigured();
    await expect(
      mod.requestPasswordReset("a@b.com"),
    ).rejects.toEqual({ code: "over_email_send_rate_limit" });

    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "");
    vi.resetModules();
    const guest = await import("./supabase");
    expect(guest.isSupabaseConfigured).toBe(false);
    await expect(guest.requestPasswordReset("a@b.com")).rejects.toThrow(
      /not configured/i,
    );
    await expect(guest.updatePassword("secret123")).rejects.toThrow(
      /not configured/i,
    );
  });
});

describe("Task 7.1 — readOAuthCallbackError", () => {
  it("reads and maps error params from query or hash", () => {
    expect(
      readOAuthCallbackError("?error=access_denied&error_description=Denied"),
    ).toBe(DENIED);
    expect(readOAuthCallbackError("", "#error=access_denied")).toBe(DENIED);
    expect(
      readOAuthCallbackError("?error=server_error&error_description=boom"),
    ).toBe(GENERIC);
  });

  it("returns null when no OAuth error is present", () => {
    expect(readOAuthCallbackError("", "")).toBeNull();
    expect(readOAuthCallbackError("?tab=solutions", "#papers")).toBeNull();
  });
});


describe("signup eligibility declaration", () => {
  it("rejects a missing declaration and includes a confirmed declaration in signup metadata", async () => {
    const { signUpWithPassword } = await importConfigured();
    await expect(signUpWithPassword("user@example.test", "password", "Test User", false)).rejects.toThrow(/eligibility/i);
    expect(clientMocks.signUp).not.toHaveBeenCalled();
    clientMocks.signUp.mockResolvedValueOnce({ data: { session: null }, error: null });
    await signUpWithPassword("user@example.test", "password", "Test User", true);
    expect(clientMocks.signUp).toHaveBeenCalledWith(expect.objectContaining({
      options: expect.objectContaining({ data: { full_name: "Test User", age_eligibility_confirmed: true } }),
    }));
  });
});
