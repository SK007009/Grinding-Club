# Design — `07-auth-and-login` (Auth, Google OAuth & Session Continuity)

Status: **READ-ONLY gap audit**. No application, API, config or DB file was edited.
Audited against `.specs/07-auth-and-login/requirements.md` and `.specs/steering/*`
on **2026-12-08**. Baseline suite: **17 files / 323 tests** (there is **no**
direct auth test file today).

---

## 1. File Inventory (on disk, line counts exact)

### 1.1 Auth / session / profile implementation

| Exact path | Lines | Role | Existing direct Vitest test |
| --- | ---: | --- | --- |
| `src/context/AuthContext.tsx` | 157 | Provider: `getSession` hydration, `onAuthStateChange`, profile retry, `signOut`, `refreshProfile`, one `AuthModal` instance | **None** |
| `src/lib/supabase.ts` | 376 | `createClient`, `Profile`, quota, Pro sync, auth helpers (`getSession`, `signInWithPassword`, `signUpWithPassword`, `signInWithGoogle`, `signOut`, `onAuthStateChange`), `getProfile` | **None** |
| `src/components/auth/AuthModal.tsx` | 264 | Single auth modal: email sign-in/sign-up, Google button, unconfigured notice, inline error/message | **None** |
| `src/components/layout/SiteHeader.tsx` | 111 | Brand text, `SIGN IN` trigger, signed-in name/tier chip, `PRICING` paywall trigger | Indirect only: route tests mock `AuthContext`/`SiteHeader` |
| `src/components/account/AccountQuotaCard.tsx` | 198 | Account identity, `Logout`, guest `Sign In / Sign Up`, quota + cloud-sync buttons | Indirect only (mounted by `AnalysisDashboard.test.tsx`, which mocks it) |
| `src/components/paywall/PaywallProvider.tsx` | 61 | Single paywall modal instance (`showPaywall`/`hidePaywall`) | Indirect only |
| `src/components/paywall/QuotaPaywallModal.tsx` | 176 | Quota/cloud-sync upgrade modal | Indirect only |
| `src/components/layout/ThemeToggle.tsx` | 60 | Theme switch used beside the auth trigger | **None** |
| `src/App.tsx` | 66 | Route table — **no `/login` route** (auth is modal-only) | Route tests mock auth |
| `src/main.tsx` | 19 | Provider order `Theme → Paywall → Auth → App` | **None** |
| `supabase/schema.sql` | 447 | `profiles`, `handle_new_user()`, billing protection, RLS/grants | **None** |
| `vercel.json` | 17 | SPA rewrite + `api/*` 60 s | **None** |
| `index.html` | 41 | Pre-paint theme bootstrap (`jee-theme`) | **None** |
| `.env.example` | 27 | `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`, Pro checkout URL | **None** |

### 1.2 Existing tests that touch auth only by mocking it

`src/routes/AnalysisDashboard.test.tsx` (22), `src/routes/UploadPdf.test.tsx` (15),
`src/routes/MistakesHub.test.tsx` (20), `src/components/cbt/TestRunner.test.tsx`
(19) and `src/routes/ReattemptMode.test.tsx` (5) all mock `AuthContext`; none
exercise the provider, `AuthModal`, or `src/lib/supabase.ts`. There is **no**
`src/lib/supabase.test.ts`, `src/context/AuthContext.test.tsx` or
`src/components/auth/AuthModal.test.tsx`.

### 1.3 Facts confirmed by inspection

- `AuthContext` hydration: `useEffect` at `AuthContext.tsx:56-98`; `supabase.auth.getSession()`
  at `:67`; profile fetch at `:71`; `setLoading(false)` at `:62/:74/:77`;
  subscription at `:80-93`; cleanup + `unsubscribe()` at `:95-97`.
- Unconfigured mode: `isSupabaseConfigured` (`supabase.ts:19`) gates hydration
  (`AuthContext.tsx:57-60`), `getProfile` (`supabase.ts:274`), auth helpers
  (`assertAuthConfigured`, `:205-211`) and the modal disables both auth buttons
  (`AuthModal.tsx:131,195`). The client object is still constructed with a
  placeholder URL/key (`supabase.ts:21-31`), but no call is made while unconfigured.
- Google: button `AuthModal.tsx:133-148`; helper `signInWithGoogle`
  (`supabase.ts:241-252`) already calls `signInWithOAuth({ provider: "google" })`
  with `redirectTo: window.location.origin` (`AuthModal.tsx:49`).
- Password reset: **no** `resetPasswordForEmail`, **no** `updateUser({ password })`,
  **no** "Forgot password" control anywhere in `src/`.
- Return paths: **no** capture, storage, restore or callback-param cleanup exists
  (`grep` for `redirect_to`, `error_description`, `auth/callback` → 0 hits in `src/`).
- OAuth callback: `detectSessionInUrl: true` (`supabase.ts:29`) parses the hash,
  but the `?code=`/`#access_token`/`error_description` fragments stay in the URL.
- Error mapping: only `err.message` is rendered (`AuthModal.tsx:50-53,82-84`);
  no Supabase error-code / HTTP-429 / OAuth-param mapping.
- Tests: core auth logic has **zero** direct coverage.

---

## 2. Requirement-by-Requirement Gap Audit

Status legend: **PASS** = clause met on disk; **PARTIAL** = works but a clause
element is missing/untested; **FAIL** = clause not implemented.

| Clause | Status | Evidence (exact paths / lines) | Real gap |
| --- | --- | --- | --- |
| **REQ-1.1** deterministic hydrate + subscribe/unsubscribe, no races/duplicate fetches | **PARTIAL** | `AuthContext.tsx:56-98`; `getSession` `:67`; listener `:80`; unsubscribe `:95-97`; profile retry `:47-54` | `getSession` hydration and the `INITIAL_SESSION` event can both call `fetchProfile` for the same user (lines 71 + 88) with no in-flight dedupe; `TOKEN_REFRESHED` refetches the profile every refresh. Subscription cleanup itself is correct. |
| **REQ-1.2** email sign-up/sign-in, password reset, sign-out via UI + helpers | **FAIL** | Sign-in/up + modal `supabase.ts:213-239`, `AuthModal.tsx:56-87`; sign-out `AuthContext.tsx:100-107` | Password reset is entirely missing (no helper, no link, no update-password UI). |
| **REQ-1.3** absent Supabase env degrades gracefully (guest browsing/CBT/PDF/mistakes, zero uncaught errors) | **PASS** | `supabase.ts:19-31,194-211,274`; `AuthContext.tsx:57-63`; `AuthModal.tsx:126-131,195` | Guest quota/IndexedDB untouched. No crash when unconfigured (buttons disabled, notice shown). |
| **REQ-2.1** "Continue with Google" + `signInWithOAuth({provider:"google"})` + safe redirect + loading/disabled | **PASS** (behavior) | Button `AuthModal.tsx:133-148`; helper `supabase.ts:241-252`; busy at `:47,135` | Safety/loading partly regressed: no `finally` and `redirectTo` always origin so the working route is lost (see REQ-3.1/4.1). No `/login` page exists, but the criterion names the existing modal. |
| **REQ-2.2** trigger + client resolve display name from `full_name`, `name`, or email prefix without NOT NULL failure | **PARTIAL** | `supabase/schema.sql:106-127`; `profiles.full_name` nullable `:26-34` | Trigger reads only `raw_user_meta_data->>'full_name'` (`schema.sql:119`) with no `name` or email-prefix fallback. No `NOT NULL` failure today because `email`/`full_name` are nullable; the name silently becomes `NULL` for providers that only set `name`. |
| **REQ-2.3** delayed/missing profile row after OAuth recovers safely | **FAIL** | Retry-only `AuthContext.tsx:47-54` (3 tries / 500 ms); `getProfile` `supabase.ts:273-286` | After retries, `profile` stays `null` forever; no create/upsert fallback. `profiles` allows self `insert (id,email)` (`schema.sql` grants), so a minimal insert is possible without schema changes. |
| **REQ-3.1** every auth mutation resets submitting state in `finally` | **PARTIAL** | Email `AuthModal.tsx:56-87` (`finally` `:85-86`); Google `:44-54` (catch-only reset `:52`); sign-out `AuthContext.tsx:100-107`; card `AccountQuotaCard.tsx:32-43` | Google has no `finally`; `AuthContext.signOut` throws before clearing state on Supabase error; `AuthModal` keeps `busy` across close/reopen (state is never reset on `open=false`). |
| **REQ-3.2** map invalid credentials, duplicate email, weak password, unconfirmed email, rate limit (`over_email_send_rate_limit`/429), OAuth query errors, network errors | **FAIL** | `AuthModal.tsx:50-53,82-84` show raw `err.message`; no code/status inspection anywhere in `src/lib/supabase.ts` | No mapping table, no OAuth callback `error`/`error_description` reader, no 429 handling, no friendly network fallback. |
| **REQ-4.1** preserve return path from `/upload-pdf`, `/analysis`, `/mistakes`, `/test/:id`; strip OAuth callback fragments after hydration | **FAIL** | `signInWithGoogle(window.location.origin)` `AuthModal.tsx:49`; no storage key; no URL cleanup | Redirecting to origin drops the route; callback `?code`/`#access_token`/`error_description` are never removed; modal never records the pre-auth path. |
| **REQ-4.2** sign-in/out must not wipe guest IndexedDB/localStorage data; sign-out resets session+profile | **PARTIAL** | `AuthContext.tsx:100-107` (clears only `session`/`profile`); no storage-clearing code in auth files | Behavior preserves `jee-cbt` / `jee-cbt-mistakes` / `cbt_attempts_history` (good), but there is no regression test, and a thrown `signOut` error skips the state reset. |
| **REQ-5.1** expose up-to-date tier/usage/name to `UploadPdf`, `QuotaPaywallModal`, `AccountQuotaCard`, `MistakesHub` after auth/refresh | **PARTIAL** | `refreshProfile` `AuthContext.tsx:109-115`; quota helpers `supabase.ts:127-176`; consumers `AccountQuotaCard.tsx:65-160` | Profile can remain `null` after transient failures (no bootstrap); `AccountQuotaCard.tsx:89` falls back to the literal `"Student"` instead of the email prefix already used by `SiteHeader.tsx:31-33`. |
| **REQ-5.2** transient `profiles` failures must not clear session or crash | **PASS** | `getProfile(...).catch(() => null)` `AuthContext.tsx:48-53`; `fetchPdfQuota` catch `supabase.ts:142` | Session untouched on profile errors. Coverage missing (no provider test). |
| **REQ-6.1** changes scoped to auth/session/profile/paywall/account + SiteHeader auth trigger; no Slice 5/6 edits | **PASS** (current tree) | This audit only; plan §4 touches auth files + `schema.sql`; no landing/PYQ file | Must stay enforced in every task. `App.tsx` route table stays untouched (no `/login` route added in this slice). |
| **REQ-7.1** auth modals/forms/errors/account controls render in Dark **and** Light | **FAIL** | `AuthModal.tsx` uses `twilight-*` tokens (pass); `AccountQuotaCard.tsx:65,67,72,89,92,109,117,120,138,152,160` hard-code `#121C29`, `#F4F2EE`, `#D8B586`, `#7F8B9B`, `#9CA8B8`, `#C3CBD6`, `bg-white/10` | Account/sign-out panel is dark-only; in Sky-Blue Light it stays a dark slab with dark-slab text colors. |
| **REQ-7.2** `"Grinder's Club"` via header, no logo `<svg>`, no legacy brand strings, no `.nta-exam-scope`, no locked-suite regression | **PASS** (static) | `SiteHeader.tsx:43-47` text-only; `AuthModal.tsx:115-117` text-only; no `<svg>`/legacy string/`.nta-exam-scope` in auth files; suite 17/323 | No regression test asserts these invariants for auth surfaces. |

### 2.1 Explicit checks requested

- **Hydration** — deterministic happy path, but duplicate fetch window (REQ-1.1)
  and no callback cleanup; unconfigured path returns before touching `supabase.auth`.
- **Google button/helper** — exists (`AuthModal.tsx:133-148`, `supabase.ts:241-252`);
  schema trigger does **not** handle `name`/email fallback, but cannot hit a
  `NOT NULL` failure (`full_name`/`email` nullable, `plan_tier` has a default).
- **Loading/error rendering** — email submit uses `finally`, Google and
  `AuthContext.signOut` do not; errors are raw messages; auth surfaces use
  `twilight-*` tokens except `AccountQuotaCard`'s hard-coded palette.
  Refinement: when mount finds a non-null `readOAuthCallbackError`, the provider
  sets `callbackError` **and auto-opens `AuthModal`** so the failure banner is
  actually visible; dismiss clears it. `onAuthStateChange`'s
  `"PASSWORD_RECOVERY"` event opens the modal directly in the
  `"update-password"` mode wired to `updatePassword(newPassword)`.
- **Return paths/callback cleanup** — absent; guest data is preserved by omission
  (no code clears local stores) but is unverified.
- **Brand** — `"GRINDER'S CLUB"` is text-only in header/modal; zero `<svg>` logo;
  zero legacy strings; zero `.nta-exam-scope`.

---

## 3. Pure Logic Contracts (add to existing `src/lib/supabase.ts`)

All are React-free and network-free so Vitest can pin them deterministically.
No new module/file is required.

```ts
/** Friendliest actionable copy for any auth failure (no stack/secrets). */
export function mapAuthErrorMessage(error: unknown): string;

/** Same-origin relative path only; "" / "//host" / absolute URLs → null.
 *  Strips auth callback keys (`code`, `error`, `error_description`, `state`,
 *  `access_token`, `refresh_token`, `token_hash`, `type`) from query/hash. */
export function sanitizeAuthReturnPath(raw: string | null | undefined): string | null;

/** `origin` + sanitized path, callback params removed; defaults to origin root. */
export function buildOAuthRedirectUrl(
  origin: string,
  returnPath?: string | null,
): string;

/** full_name → name → email local-part → "Student"; trims and never throws. */
export function resolveDisplayNameFromMetadata(
  meta: Record<string, unknown> | null | undefined,
  email?: string | null,
): string;

/** Removes OAuth callback query/hash params, keeping an ordinary SPA URL safe. */
export function stripAuthCallbackParams(href: string): string;

/** Reads `error`/`error_description` from search+hash and maps it; null if none. */
export function readOAuthCallbackError(search: string, hash?: string): string | null;
```

Supporting non-UI helpers (same file, testable through a tiny gateway interface):

```ts
export const AUTH_RETURN_PATH_KEY = "gc_auth_return_path_v1";

export interface ProfileBootstrapGateway {
  get(userId: string): Promise<Profile | null>;
  insertMinimal(userId: string, email: string | null): Promise<void>;
}

/** Bounded retry, then one minimal `{id,email}` insert, then re-read.
 *  Only a resolved `null` counts as "missing"; a throwing `get` is a retrieval
 *  failure and must not trigger an insert. Swallows duplicate-row (23505)
 *  races and returns null on hard failure. */
export async function ensureProfileRow(
  gateway: ProfileBootstrapGateway,
  user: { id: string; email?: string | null },
): Promise<Profile | null>;
```

`requestPasswordReset(email, redirectTo?)` and `updatePassword(password)` are
thin `supabase.auth.*` wrappers (network; covered by `AuthModal` tests with a
mocked module, not by pure tests).

---

## 4. Exact File Modification Plan

| File | Planned change | New file? |
| --- | --- | --- |
| `src/lib/supabase.ts` | Add the pure helpers above, `AUTH_RETURN_PATH_KEY`, `ProfileBootstrapGateway`, `ensureProfileRow`, `requestPasswordReset`, `updatePassword`; keep the existing single `supabase` client and every existing export | No |
| `src/context/AuthContext.tsx` | Dedupe hydration vs `INITIAL_SESSION`; capture/clear `callbackError` **and auto-open the modal on a callback error**; clean callback params after hydration; open `"update-password"` mode on `"PASSWORD_RECOVERY"`; bootstrap missing profile via `ensureProfileRow`; keep `signOut` clearing state even on error | No |
| `src/components/auth/AuthModal.tsx` | Add "Forgot password?" (`reset`) and `"update-password"` recovery modes, mapped error copy, `finally` for Google + close/reopen reset, OAuth error banner, Google `redirectTo` via `buildOAuthRedirectUrl`, preserve pre-auth path | No |
| `src/components/layout/SiteHeader.tsx` | Capture return path on `SIGN IN`; after signed-in, clear `AUTH_RETURN_PATH_KEY` once and call `navigate(savedPath, { replace: true })` **only when it differs from the current `pathname + search + hash`**; auth-trigger-only change | No |
| `src/components/account/AccountQuotaCard.tsx` | Replace hard-coded hex/`bg-white/*` with `twilight-*` tokens; use email-prefix display fallback consistent with the header | No |
| `supabase/schema.sql` | `handle_new_user()` display-name fallback: `full_name` → `name` → email local part; keep `on conflict do nothing` | No |
| `src/lib/supabase.test.ts` | New pure + gateway tests | **Yes (test only)** |
| `src/context/AuthContext.test.tsx` | New provider behavior tests | **Yes (test only)** |
| `src/components/auth/AuthModal.test.tsx` | New modal interaction/error/theme tests | **Yes (test only)** |

Explicitly **not** touched: `src/App.tsx` (no `/login` route in this slice),
`src/main.tsx`, `vercel.json`, `index.html`, `LandingPage.tsx`, `PyqBank.tsx`,
`Dashboard.tsx`, `Analytics.tsx`, `TestRunner*`, `AnalysisDashboard*`,
`MistakesHub*`, `UploadPdf*`, paywall behaviour. **Zero new npm dependencies.**

---

## 5. Vitest Test Matrix

Harness: `globals: false` (explicit imports), `afterEach(cleanup)` for component
tests, `localStorage.clear()` (and `sessionStorage.clear()`) in `beforeEach`,
zero real network — `../lib/supabase` is mocked in provider/modal tests.

### 5.1 `src/lib/supabase.test.ts` (pure + gateway, ~18 tests)

| Contract | Cases |
| --- | --- |
| `mapAuthErrorMessage` | invalid credentials; `email_not_confirmed`; `user_already_exists`/`email_exists`; weak password; `over_email_send_rate_limit`/status 429; provider disabled; `TypeError`/fetch failure; unknown `Error`; null → generic, never raw object/stack |
| `sanitizeAuthReturnPath` | `/upload-pdf?x=1` kept; `https://evil.test` → null; `//evil.test` → null; strips `code`/`error_description`/`access_token` from query+hash; blank → null |
| `buildOAuthRedirectUrl` | origin root default; safe path appended; unsafe path ignored; never double slash; callback keys absent |
| `resolveDisplayNameFromMetadata` | `full_name`; `name`; `full_name` blank → `name`; email prefix; both missing → `"Student"`; trims |
| `stripAuthCallbackParams` | removes `?code` only; removes hash tokens; preserves unrelated query; idempotent |
| `readOAuthCallbackError` | `error_description` in query; error in hash; no error → null; maps through `mapAuthErrorMessage` |
| `ensureProfileRow` | existing profile → no insert; missing → insert then re-read; insert throws 23505 → re-read wins; hard failure after retries → null; no retries on success |

### 5.2 `src/context/AuthContext.test.tsx` (~8 tests)

| Behavior | Assertion |
| --- | --- |
| Mount hydrate | `getSession` once, `getProfile` once, `loading` ends false, profile exposed |
| `INITIAL_SESSION` dedupe | event after `getSession` does not double-fetch the profile |
| Token refresh | session replaced without duplicate profile call |
| Unsubscribe | unmount calls `subscription.unsubscribe` |
| Unconfigured | never calls `supabase.auth.*`; `loading` false; guest children render |
| Profile bootstrap | `getProfile` null twice → `insertMinimal` once → profile exposed |
| Callback cleanup | `?code=…#access_token=…` replaced with a clean URL after hydration |
| Sign out | `session`/`profile` become null; signOut failure still clears local state; `getProfile` failure keeps session |

### 5.3 `src/components/auth/AuthModal.test.tsx` (~10 tests)

| Behavior | Assertion |
| --- | --- |
| Google button | renders "Continue with Google"; click calls `signInWithGoogle` with the return URL; disabled while busy |
| Email sign in/up | calls helpers; success closes; failure shows mapped copy and re-enables |
| Loading safety | failed email/Google leaves submit enabled (`busy` false) |
| Password reset | "Forgot password?" sends `requestPasswordReset(email)` and shows a confirmation; blank email guarded; errors mapped and `finally` re-enables |
| Update password | `update-password` mode calls `updatePassword(newPassword)`, rejects blank/<6/mismatched confirmation without calling the helper |
| Error mapping | `over_email_send_rate_limit`/429 and network error render friendly copy, never the raw message |
| OAuth callback error | `callbackError` prop renders an inline banner and can be dismissed |
| Callback auto-open | mount with `?error=access_denied&error_description=…` sets `callbackError`, cleans the URL and opens the modal; `PASSWORD_RECOVERY` opens `update-password` |
| Unconfigured | both buttons disabled + config notice |
| Theme/brand | Light and Dark `ThemeContext` values render; `"GRINDER'S CLUB"` once; no `<svg>`; no legacy strings; no `.nta-exam-scope` |

Provider/modal tests stub `useAuth` only where needed; `AuthModal` is tested
directly with controlled props, so no real Supabase client is exercised.
`AccountQuotaCard` light/dark coverage belongs to the existing
`AnalysisDashboard.test.tsx` surface (it is mocked there) — this slice adds a
focused render test inside `AuthModal.test.tsx` by rendering the card with a
mocked `useAuth` (no new test file beyond the three listed).

---

## 6. Risks / non-goals

- No `/login` page is added: REQ-2.1 explicitly names the existing modal, and
  REQ-6.1 forbids touching Slice 5/6 routes. Product.md's `/login` goal remains
  a future UI slice if the user requests it.
- SQL cannot be unit-tested by Vitest; the trigger change is verified by a
  targeted `grep` plus the full suite/build (documented in Task 7.7).
- Return-path restore is a same-tab `sessionStorage` mechanism (survives the
  OAuth redirect); no open-redirect surface because only sanitized relative
  paths are accepted.
