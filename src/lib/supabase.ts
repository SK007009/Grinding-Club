import {
  createClient,
  type Session,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";
import { isPaymentWindowClosed } from "./paymentWindow";

/**
 * ONE Supabase project serves every user (multi-tenant). Never create a
 * Supabase project/account per user: auth, quotas and Pro-synced attempts live
 * in the same database, isolated by RLS on `auth.uid()`.
 *
 * Only public values belong here. The service_role key must never reach the
 * browser — billing columns are protected in `supabase/schema.sql`.
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient = createClient(
  supabaseUrl ?? "http://127.0.0.1:54321",
  supabaseAnonKey ?? "public-anon-key-placeholder",
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
);

export type PlanTier = "starter" | "pro" | "pro_plus" | "ultra";
/** Rows written before the 4-tier migration. Normalize before every decision. */
export type LegacyPlanTier = "free";
export type TestSource = "pyq" | "custom_pdf";

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  plan_tier: PlanTier | LegacyPlanTier;
  trial_ends_at?: string | null;
  plan_expires_at?: string | null;
  pdf_parses_used: number;
  pdf_parse_limit: number;
  created_at: string;
}

/** Compact per-question payload stored in `test_attempts.responses_json`. */
export interface CompactResponse {
  qId: string;
  ans: string | null;
  timeSec: number;
  status: "answered" | "notAnswered" | "notVisited" | "marked" | "answeredMarked";
}

export interface TestAttempt {
  id: string;
  user_id: string;
  test_source: TestSource;
  test_title: string;
  score: number;
  max_score: number;
  accuracy: number;
  /**
   * Advanced telemetry: durationSec, subjectSplit, intervalJourney,
   * questionMetrics and reattemptResults (see `lib/attempts.ts`).
   */
  responses_json: CompactResponse[] | Record<string, unknown>;
  created_at: string;
}

export type NewTestAttempt = Omit<TestAttempt, "user_id" | "created_at">;

export interface CustomTest {
  id: string;
  user_id: string;
  title: string;
  questions_json: unknown[];
  created_at: string;
}

// ---------------------------------------------------------------------------
// Quota model
// ---------------------------------------------------------------------------

export const GUEST_PDF_PARSE_LIMIT = 3;
export const PRO_PDF_PARSE_LIMIT = 10;
export const PRO_PLUS_PDF_PARSE_LIMIT = 30;
export const PRO_TRIAL_DAYS = 14;
/** Per-tier PDF-to-CBT allowance; Ultra is uncapped (0). */
const TIER_PARSE_LIMITS: Record<PlanTier, number> = {
  starter: GUEST_PDF_PARSE_LIMIT,
  pro: PRO_PDF_PARSE_LIMIT,
  pro_plus: PRO_PLUS_PDF_PARSE_LIMIT,
  ultra: 0,
};
const DAY_MS = 86_400_000;
const GUEST_QUOTA_KEY = "jee-cbt:guest-pdf-parses";

export interface PdfQuota {
  allowed: boolean;
  used: number;
  limit: number;
  /** Legacy "free" is tolerated in cached/mocked quotas; helpers normalize it. */
  tier: PlanTier | LegacyPlanTier;
  isGuest: boolean;
}

function readGuestUsed(): number {
  if (typeof localStorage === "undefined") return 0;
  const parsed = Number(localStorage.getItem(GUEST_QUOTA_KEY) ?? "0");
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

/** Signed-out fallback so the paywall is testable without a backend. */
export function guestQuota(): PdfQuota {
  const used = readGuestUsed();
  return {
    allowed: used < GUEST_PDF_PARSE_LIMIT,
    used,
    limit: GUEST_PDF_PARSE_LIMIT,
    tier: "starter",
    isGuest: true,
  };
}

export function consumeGuestParse(): PdfQuota {
  const used = readGuestUsed() + 1;
  try {
    localStorage.setItem(GUEST_QUOTA_KEY, String(used));
  } catch {
    // ignore quota/private-mode failures
  }
  return {
    allowed: used <= GUEST_PDF_PARSE_LIMIT,
    used,
    limit: GUEST_PDF_PARSE_LIMIT,
    tier: "starter",
    isGuest: true,
  };
}

/** Legacy `free`, null and unknown values all mean Starter. */
export function normalizePlanTier(value: unknown): PlanTier {
  return value === "starter" ||
    value === "pro" ||
    value === "pro_plus" ||
    value === "ultra"
    ? value
    : "starter";
}

function timestampMs(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Only the raw 14-day signup trial counts; paid tiers do not use this flag. */
export function isTrialActive(
  profile: Profile | null,
  nowMs: number = Date.now(),
): boolean {
  if (!profile || normalizePlanTier(profile.plan_tier) !== "pro") return false;
  const end = timestampMs(profile.trial_ends_at);
  return end !== null && end > nowMs;
}

export function trialDaysRemaining(
  profile: Profile | null,
  nowMs: number = Date.now(),
): number {
  if (!profile || !isTrialActive(profile, nowMs)) return 0;
  const end = timestampMs(profile.trial_ends_at);
  if (end === null) return 0;
  return Math.max(0, Math.ceil((end - nowMs) / DAY_MS));
}

/** Raw tier plus expiry → the tier the app may actually use right now. */
export function resolveEffectiveTier(
  profile: Profile | null,
  nowMs: number = Date.now(),
): PlanTier {
  if (!profile) return "starter";
  const raw = normalizePlanTier(profile.plan_tier);

  if (raw === "pro_plus" || raw === "ultra") {
    const expires = timestampMs(profile.plan_expires_at);
    if (expires === null || expires > nowMs) return raw;
  }
  if (isPaymentWindowClosed(nowMs) || (raw === "pro" && isTrialActive(profile, nowMs))) return "pro";
  return "starter";
}

/** Backward-compatible "has any paid/trial entitlement" alias. */
export function isProProfile(
  profile: Profile | null,
  nowMs: number = Date.now(),
): boolean {
  return resolveEffectiveTier(profile, nowMs) !== "starter";
}

/** Paid/trial cloud mirroring. Configuration is checked by the async callers. */
export function canUseCloudSync(
  profile: Profile | null,
  nowMs: number = Date.now(),
): boolean {
  return isProProfile(profile, nowMs);
}

/** Every paid and trial tier has PDF-to-CBT; only Starter does not. */
export function canUsePdfToCbt(
  profile: Profile | null,
  nowMs: number = Date.now(),
): boolean {
  return resolveEffectiveTier(profile, nowMs) !== "starter";
}

function clampCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

/** `null` means unlimited (Ultra); every other tier reports 0..tier limit. */
export function quotaRemaining(quota: PdfQuota): number | null {
  const tier = normalizePlanTier(quota.tier);
  if (tier === "ultra") return null;
  const used =
    Number.isFinite(quota.used) && quota.used > 0
      ? Math.floor(quota.used)
      : 0;
  return Math.max(0, TIER_PARSE_LIMITS[tier] - used);
}

export function quotaFromProfile(
  profile: Profile | null,
  nowMs: number = Date.now(),
): PdfQuota {
  if (!profile) return guestQuota();
  const tier = resolveEffectiveTier(profile, nowMs);
  const used = clampCount(profile.pdf_parses_used);
  const limit = TIER_PARSE_LIMITS[tier];
  return {
    allowed: tier === "ultra" || used < limit,
    used,
    limit,
    tier,
    isGuest: false,
  };
}

export interface ApiQuotaPayload {
  used?: unknown;
  limit?: unknown;
  tier?: unknown;
}

/** Normalizes the server's 402 quota payload for the paywall. */
export function quotaFromApiPayload(
  input: ApiQuotaPayload | null | undefined,
): PdfQuota | undefined {
  if (!input) return undefined;
  const tier = normalizePlanTier(input.tier);
  const used = clampCount(input.used);
  const reported = clampCount(input.limit);
  // Older servers may omit the limit or report 0; fall back to the tier cap.
  const limit =
    tier === "ultra" ? 0 : reported > 0 ? reported : TIER_PARSE_LIMITS[tier];
  const allowed = tier === "ultra" || used < limit;
  return { allowed, used, limit, tier, isGuest: false };
}

/** Builds a hosted checkout link without sending account details over HTTP. */
export function buildCheckoutUrl(
  base: string | undefined,
  options?: { userId?: string; email?: string | null },
): string | null {
  if (!base || !base.trim()) return null;
  let url: URL;
  try {
    url = new URL(base.trim());
  } catch {
    return null;
  }
  const localDevelopment = import.meta.env.DEV &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !localDevelopment) return null;

  if (options?.userId) {
    url.searchParams.set("client_reference_id", options.userId);
  }
  if (options?.email) {
    url.searchParams.set("prefilled_email", options.email);
  }
  return url.toString();
}

const TIER_CHECKOUT_KEYS = {
  pro_plus: "VITE_PRO_PLUS_CHECKOUT_URL",
  ultra: "VITE_ULTRA_CHECKOUT_URL",
} as const;

/** Resolves a paid tier's checkout URL; legacy Pro URL is an explicit fallback. */
export function getCheckoutUrlForTier(
  tier: "pro_plus" | "ultra",
  envMap: Record<string, string | undefined>,
): string | null {
  const primary = buildCheckoutUrl(envMap[TIER_CHECKOUT_KEYS[tier]]);
  if (primary) return primary;
  return buildCheckoutUrl(envMap.VITE_PRO_CHECKOUT_URL);
}

export interface CheckoutReturn {
  upgraded: boolean;
  cleanSearch: string;
}

const CHECKOUT_RETURN_KEYS = ["upgraded", "checkout", "session_id"];

/** Reads `?upgraded=1|true` and removes only checkout-specific query keys. */
export function readCheckoutReturn(search: string): CheckoutReturn {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const flag = (params.get("upgraded") ?? "").toLowerCase();
  const upgraded = flag === "1" || flag === "true";
  for (const key of CHECKOUT_RETURN_KEYS) params.delete(key);
  const clean = params.toString();
  return { upgraded, cleanSearch: clean ? `?${clean}` : "" };
}

export async function fetchPdfQuota(profile: Profile | null): Promise<PdfQuota> {
  if (!profile || !isSupabaseConfigured) return guestQuota();
  const fresh = await getProfile(profile.id).catch(() => null);
  return quotaFromProfile(fresh ?? profile);
}

/**
 * Atomically reserves one PDF parse for a signed-in user via the
 * `consume_pdf_parse()` RPC. Guests use a local counter. Never increment the
 * Supabase counter from the client — the column is server-managed.
 */
export async function consumePdfParse(profile: Profile | null): Promise<PdfQuota> {
  if (!profile || !isSupabaseConfigured) return consumeGuestParse();

  const { data, error } = await supabase.rpc("consume_pdf_parse");
  if (error) throw error;

  const row = (Array.isArray(data) ? data[0] : data) as
    | { allowed?: boolean; used?: number; max_allowed?: number }
    | null;

  return {
    allowed: Boolean(row?.allowed),
    used: row?.used ?? profile.pdf_parses_used,
    limit: row?.max_allowed ?? profile.pdf_parse_limit,
    tier: resolveEffectiveTier(profile),
    isGuest: false,
  };
}

// ---------------------------------------------------------------------------
// Paywall
// ---------------------------------------------------------------------------

export type PaywallReason = "pdf_limit" | "cloud_sync" | "pricing";

/** Thrown by Pro-only operations so the UI can open the quota paywall. */
export class PaywallError extends Error {
  readonly reason: PaywallReason;
  readonly quota?: PdfQuota;

  constructor(reason: PaywallReason, message: string, quota?: PdfQuota) {
    super(message);
    this.name = "PaywallError";
    this.reason = reason;
    this.quota = quota;
  }
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/**
 * Reads the persisted session synchronously, so the first render already knows
 * which account owns the local browser data. Expired or malformed tokens are
 * ignored; supabase-js refreshes or clears them on its own.
 */
export function readStoredSession(): Session | null {
  if (!isSupabaseConfigured || !supabaseUrl || typeof localStorage === "undefined") {
    return null;
  }
  try {
    const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
    const raw = localStorage.getItem(`sb-${projectRef}-auth-token`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      user?: { id?: unknown };
      expires_at?: unknown;
    } | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.expires_at !== "number" || parsed.expires_at * 1000 <= Date.now()) {
      return null;
    }
    return typeof parsed.user?.id === "string" ? (parsed as Session) : null;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function getCurrentUser(): Promise<User | null> {
  const session = await getSession();
  return session?.user ?? null;
}

function assertAuthConfigured(): void {
  if (!isSupabaseConfigured) {
    throw new Error(
      "Supabase auth is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
    );
  }
}

export async function signInWithPassword(
  email: string,
  password: string,
): Promise<void> {
  assertAuthConfigured();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

/**
 * Creates the auth user with `full_name` in user metadata; the Postgres
 * `handle_new_user()` trigger copies it into `profiles.full_name`.
 */
export async function signUpWithPassword(
  email: string,
  password: string,
  fullName: string,
  eligibilityConfirmed: boolean,
): Promise<{ needsEmailConfirmation: boolean }> {
  assertAuthConfigured();
  if (!eligibilityConfirmed) throw new Error("Age eligibility confirmation is required.");
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName, age_eligibility_confirmed: true },
      emailRedirectTo: typeof window === "undefined" ? undefined : window.location.origin,
    },
  });
  if (error) throw error;
  return { needsEmailConfirmation: !data.session };
}

export async function signInWithGoogle(redirectTo?: string): Promise<void> {
  assertAuthConfigured();
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo:
        redirectTo ??
        (typeof window === "undefined" ? undefined : window.location.origin),
    },
  });
  if (error) throw error;
}

export async function resendSignupConfirmation(email: string): Promise<void> {
  assertAuthConfigured();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: window.location.origin },
  });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function requestPasswordReset(
  email: string,
  redirectTo?: string,
): Promise<void> {
  assertAuthConfigured();
  const { error } = await supabase.auth.resetPasswordForEmail(
    email,
    redirectTo ? { redirectTo } : undefined,
  );
  if (error) throw error;
}

/** Completes the recovery flow opened by the password-reset email link. */
export async function updatePassword(password: string): Promise<void> {
  assertAuthConfigured();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

export function onAuthStateChange(
  callback: (session: Session | null) => void,
): () => void {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });
  return () => data.subscription.unsubscribe();
}

// ---------------------------------------------------------------------------
// Auth error mapping & return-path helpers (pure, Vitest-covered)
// ---------------------------------------------------------------------------

/** Session-storage key for the pre-auth route restored after sign-in. */
export const AUTH_RETURN_PATH_KEY = "gc_auth_return_path_v1";

const AUTH_CALLBACK_KEYS = new Set([
  "code",
  "error",
  "error_code",
  "error_description",
  "state",
  "access_token",
  "refresh_token",
  "token_hash",
  "type",
  "expires_at",
  "expires_in",
  "token_type",
]);

const INVALID_CREDENTIALS_MESSAGE =
  "Incorrect email or password. Check both and try again.";
const EMAIL_CONFIRM_MESSAGE =
  "Confirm your email first — open the link we sent, then sign in.";
const EMAIL_EXISTS_MESSAGE =
  "An account with this email already exists. Sign in instead.";
const WEAK_PASSWORD_MESSAGE =
  "Choose a stronger password (at least 6 characters).";
const RATE_LIMIT_MESSAGE =
  "Too many email attempts. Wait a minute, then try again.";
const PROVIDER_MESSAGE =
  "Google sign-in isn't available right now. Use email and password, or try again later.";
const OAUTH_DENIED_MESSAGE = "Google sign-in was cancelled or denied. Try again.";
const NETWORK_MESSAGE = "Network error — check your connection and try again.";
const GENERIC_AUTH_MESSAGE = "Something went wrong. Please try again.";

interface AuthFailureShape {
  code?: string;
  status?: number;
  message?: string;
}

function readAuthFailure(error: unknown): AuthFailureShape {
  if (!error) return {};
  if (typeof error === "string") return { message: error };
  if (typeof error === "object") {
    const row = error as Record<string, unknown>;
    const description =
      typeof row.error_description === "string"
        ? row.error_description
        : undefined;
    return {
      code: typeof row.code === "string" ? row.code : undefined,
      status: typeof row.status === "number" ? row.status : undefined,
      message:
        typeof row.message === "string" ? row.message : description,
    };
  }
  return { message: String(error) };
}

/** Friendliest actionable copy for any auth failure (no stack/secrets). */
export function mapAuthErrorMessage(error: unknown): string {
  const { code, status, message } = readAuthFailure(error);
  const text = (message ?? "").toLowerCase();

  if (
    code === "invalid_credentials" ||
    text.includes("invalid login credentials") ||
    text.includes("invalid credentials")
  ) {
    return INVALID_CREDENTIALS_MESSAGE;
  }
  if (
    code === "email_not_confirmed" ||
    text.includes("email not confirmed") ||
    text.includes("email not verified")
  ) {
    return EMAIL_CONFIRM_MESSAGE;
  }
  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    text.includes("user already registered") ||
    text.includes("already been registered") ||
    text.includes("already exists")
  ) {
    return EMAIL_EXISTS_MESSAGE;
  }
  if (
    code === "weak_password" ||
    text.includes("password should be at least") ||
    text.includes("weak password") ||
    text.includes("password is too weak")
  ) {
    return WEAK_PASSWORD_MESSAGE;
  }
  if (
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    status === 429 ||
    text.includes("rate limit") ||
    text.includes("too many requests")
  ) {
    return RATE_LIMIT_MESSAGE;
  }
  if (code === "access_denied") return OAUTH_DENIED_MESSAGE;
  if (code === "otp_expired") {
    return "This email link has expired or was already used. Request a new link.";
  }
  if (/error sending (confirmation|recovery) (email|mail)/.test(text)) {
    return "We couldn’t send the email. Please try again later.";
  }
  if (
    text.includes("provider is not enabled") ||
    text.includes("provider not enabled") ||
    text.includes("unsupported provider")
  ) {
    return PROVIDER_MESSAGE;
  }
  if (
    error instanceof TypeError ||
    text.includes("failed to fetch") ||
    text.includes("networkerror") ||
    text.includes("network request failed")
  ) {
    return NETWORK_MESSAGE;
  }
  return GENERIC_AUTH_MESSAGE;
}

function stripCallbackParams(url: URL): void {
  for (const key of AUTH_CALLBACK_KEYS) url.searchParams.delete(key);
  const rawHash = url.hash.replace(/^#/, "");
  if (!rawHash.includes("=")) return;
  const params = new URLSearchParams(rawHash);
  for (const key of AUTH_CALLBACK_KEYS) params.delete(key);
  const next = params.toString();
  url.hash = next ? `#${next}` : "";
}

/** Same-origin relative path only; auth callback keys are stripped. */
export function sanitizeAuthReturnPath(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  if (value.includes("\\")) return null;

  const url = new URL(value, "https://auth.local");
  stripCallbackParams(url);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** `origin` + sanitized path, callback params removed; defaults to root. */
export function buildOAuthRedirectUrl(
  origin: string,
  returnPath?: string | null,
): string {
  const base = origin.replace(/\/+$/, "");
  const clean = sanitizeAuthReturnPath(returnPath ?? null);
  return `${base}${clean && clean !== "/" ? clean : "/"}`;
}

/** full_name → name → email local-part → "Student"; trims, never throws. */
export function resolveDisplayNameFromMetadata(
  meta: Record<string, unknown> | null | undefined,
  email?: string | null,
): string {
  const row = meta && typeof meta === "object" ? meta : {};
  for (const candidate of [row.full_name, row.name]) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  const local =
    typeof email === "string" ? (email.split("@")[0] ?? "").trim() : "";
  return local || "Student";
}

/** Removes OAuth callback query/hash params, keeping an ordinary SPA URL. */
export function stripAuthCallbackParams(href: string): string {
  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(href);
  const url = new URL(href, "https://auth.local");
  stripCallbackParams(url);
  return absolute
    ? url.toString()
    : `${url.pathname}${url.search}${url.hash}`;
}

/** Reads `error`/`error_description` from search+hash; null when absent. */
export function readOAuthCallbackError(
  search: string,
  hash = "",
): string | null {
  const query = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const hashParams = new URLSearchParams(hash.replace(/^#/, ""));
  const code = hashParams.get("error_code") ?? query.get("error_code") ??
    hashParams.get("error") ?? query.get("error");
  if (!code) return null;
  const description =
    hashParams.get("error_description") ??
    query.get("error_description") ??
    undefined;
  return mapAuthErrorMessage({ code, message: description });
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export interface ProfileBootstrapGateway {
  get(userId: string): Promise<Profile | null>;
  insertMinimal(userId: string, email: string | null): Promise<void>;
}

/** Minimal `{id,email}` insert allowed by the `profiles` RLS grants. */
export async function insertMinimalProfile(
  userId: string,
  email: string | null,
): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase
    .from("profiles")
    .insert({ id: userId, email });
  if (error) throw error;
}

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const row = error as Record<string, unknown>;
  if (row.code === "23505") return true;
  const message = typeof row.message === "string" ? row.message : "";
  return message.includes("duplicate key") || message.includes("23505");
}

/**
 * Bounded retry, then one minimal `{id,email}` insert, then re-read. Only a
 * resolved `null` counts as "missing"; a throwing get is a retrieval failure
 * and never triggers an insert. Duplicate-key races fall back to the re-read.
 */
export async function ensureProfileRow(
  gateway: ProfileBootstrapGateway,
  user: { id: string; email?: string | null },
  attempts = 2,
): Promise<Profile | null> {
  let sawMissing = false;
  const tries = Math.max(1, attempts);

  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const row = await gateway.get(user.id);
      if (row) return row;
      sawMissing = true;
    } catch {
      // Retrieval failure: retry, but do not treat it as a missing row.
    }
  }

  if (!sawMissing) return null;

  try {
    await gateway.insertMinimal(user.id, user.email ?? null);
  } catch (error) {
    if (!isDuplicateKeyError(error)) return null;
  }

  return gateway.get(user.id).catch(() => null);
}

export async function getProfile(userId: string): Promise<Profile | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, email, full_name, plan_tier, trial_ends_at, plan_expires_at, pdf_parses_used, pdf_parse_limit, created_at",
    )
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  return (data as Profile | null) ?? null;
}

// ---------------------------------------------------------------------------
// Pro cloud sync
// ---------------------------------------------------------------------------

/**
 * Pro-only: persist an attempt to Supabase. Free and signed-out users get a
 * PaywallError("cloud_sync") so the caller can open the upgrade modal.
 */
export async function saveTestAttempt(
  attempt: NewTestAttempt,
  profile: Profile | null,
): Promise<TestAttempt> {
  if (!isSupabaseConfigured || !profile || !canUseCloudSync(profile)) {
    throw new PaywallError(
      "cloud_sync",
      "Cross-device cloud sync is a Pro feature.",
      quotaFromProfile(profile),
    );
  }

  const { data, error } = await supabase
    .from("test_attempts")
    .upsert({ ...attempt, user_id: profile.id }, { onConflict: "id" })
    .select("*")
    .single();

  if (error) throw error;
  return data as TestAttempt;
}

export async function listTestAttempts(userId: string): Promise<TestAttempt[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from("test_attempts")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw error;
  return (data ?? []) as TestAttempt[];
}

export async function getTestAttempt(id: string): Promise<TestAttempt | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase
    .from("test_attempts")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  return (data as TestAttempt | null) ?? null;
}

/** Pro-only: cloud-sync a custom PDF test created in the browser. */
export async function saveCustomTest(
  test: Omit<CustomTest, "user_id" | "created_at">,
  profile: Profile | null,
): Promise<CustomTest> {
  if (!isSupabaseConfigured || !profile || !canUseCloudSync(profile)) {
    throw new PaywallError(
      "cloud_sync",
      "Cross-device cloud sync is a Pro feature.",
      quotaFromProfile(profile),
    );
  }

  const { data, error } = await supabase
    .from("custom_tests")
    .insert({ ...test, user_id: profile.id })
    .select("*")
    .single();

  if (error) throw error;
  return data as CustomTest;
}

export async function listCustomTests(userId: string): Promise<CustomTest[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from("custom_tests")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) throw error;
  return (data ?? []) as CustomTest[];
}

// ---------------------------------------------------------------------------
// Revision notebook cloud mirror (Pro trial / Pro Plus / Ultra)
// ---------------------------------------------------------------------------

export const REVISION_NOTEBOOKS_TABLE = "revision_notebooks";

export interface RevisionNotebookInput {
  id: string;
  name: string;
  subject?: string | null;
  createdAt?: number;
}

export interface RevisionNotebookRow {
  user_id: string;
  name: string;
  subject: string | null;
  updated_at: string;
}

/** Pure mapping onto the `public.revision_notebooks` columns; null if unnamed. */
export function revisionNotebookRow(
  notebook: RevisionNotebookInput,
  userId: string,
): RevisionNotebookRow | null {
  const name = typeof notebook?.name === "string" ? notebook.name.trim() : "";
  if (!userId || !name) return null;

  const created =
    typeof notebook.createdAt === "number" && Number.isFinite(notebook.createdAt)
      ? new Date(notebook.createdAt)
      : new Date();
  const subject =
    typeof notebook.subject === "string" ? notebook.subject.trim() : "";

  return {
    user_id: userId,
    name,
    subject: subject || null,
    updated_at: created.toISOString(),
  };
}

/**
 * Best-effort cloud mirror of revision notebooks. Local rows are written first
 * by the caller; this returns the number of mirrored rows and never throws, so
 * a network or RLS failure can never delete local notebooks.
 */
export async function syncRevisionNotebooks(
  notebooks: ReadonlyArray<RevisionNotebookInput>,
  profile: Profile | null,
  nowMs: number = Date.now(),
): Promise<number> {
  if (
    !isSupabaseConfigured ||
    !profile ||
    !canUseCloudSync(profile, nowMs) ||
    notebooks.length === 0
  ) {
    return 0;
  }

  const rows = notebooks
    .map((notebook) => revisionNotebookRow(notebook, profile.id))
    .filter((row): row is RevisionNotebookRow => row !== null);
  if (rows.length === 0) return 0;

  try {
    const { error } = await supabase
      .from(REVISION_NOTEBOOKS_TABLE)
      .insert(rows);
    return error ? 0 : rows.length;
  } catch {
    return 0;
  }
}

/** Best-effort cloud removal of one notebook by name; never throws. */
export async function deleteRevisionNotebookFromCloud(
  name: string,
  profile: Profile | null,
  nowMs: number = Date.now(),
): Promise<boolean> {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (
    !trimmed ||
    !isSupabaseConfigured ||
    !profile ||
    !canUseCloudSync(profile, nowMs)
  ) {
    return false;
  }

  try {
    const { error } = await supabase
      .from(REVISION_NOTEBOOKS_TABLE)
      .delete()
      .eq("user_id", profile.id)
      .eq("name", trimmed);
    return !error;
  } catch {
    return false;
  }
}
