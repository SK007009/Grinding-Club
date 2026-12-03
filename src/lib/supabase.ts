import {
  createClient,
  type Session,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";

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

export type PlanTier = "free" | "pro";
export type TestSource = "pyq" | "custom_pdf";

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  plan_tier: PlanTier;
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
const GUEST_QUOTA_KEY = "jee-cbt:guest-pdf-parses";

export interface PdfQuota {
  allowed: boolean;
  used: number;
  limit: number;
  tier: PlanTier;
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
    tier: "free",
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
    tier: "free",
    isGuest: true,
  };
}

export function quotaFromProfile(profile: Profile | null): PdfQuota {
  if (!profile) return guestQuota();
  return {
    allowed: profile.plan_tier === "pro" || profile.pdf_parses_used < profile.pdf_parse_limit,
    used: profile.pdf_parses_used,
    limit: profile.pdf_parse_limit,
    tier: profile.plan_tier,
    isGuest: false,
  };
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
    tier: profile.plan_tier,
    isGuest: false,
  };
}

// ---------------------------------------------------------------------------
// Paywall
// ---------------------------------------------------------------------------

export type PaywallReason = "pdf_limit" | "cloud_sync";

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
): Promise<{ needsEmailConfirmation: boolean }> {
  assertAuthConfigured();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName } },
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

export async function signOut(): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.auth.signOut();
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
// Profiles
// ---------------------------------------------------------------------------

export async function getProfile(userId: string): Promise<Profile | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, email, full_name, plan_tier, pdf_parses_used, pdf_parse_limit, created_at",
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
  if (!isSupabaseConfigured || !profile || profile.plan_tier !== "pro") {
    throw new PaywallError(
      "cloud_sync",
      "Cross-device cloud sync is a Pro feature.",
      quotaFromProfile(profile),
    );
  }

  const { data, error } = await supabase
    .from("test_attempts")
    .insert({ ...attempt, user_id: profile.id })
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
  if (!isSupabaseConfigured || !profile || profile.plan_tier !== "pro") {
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
