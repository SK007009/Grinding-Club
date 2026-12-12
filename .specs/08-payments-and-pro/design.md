# Design — `08-payments-and-pro` (Paywall, Quota, Checkout & Billing Integrity)

Read-only gap audit. **No app, API, SQL or config file was changed.**
Ground truth: `.specs/08-payments-and-pro/requirements.md`, `knowledge.md`,
`.specs/steering/{product,rules,tech,structure}.md`.
Baseline gate at audit time: `22 files / 374 tests`, `npm run build` exit 0.

---

## 1. File inventory (current disk state)

### Paywall / account / quota UI

| File | Lines | Current coverage |
| --- | ---: | --- |
| `src/components/paywall/PaywallProvider.tsx` | 61 | **none** (no test file) |
| `src/components/paywall/QuotaPaywallModal.tsx` | 176 | **none** (no test file) |
| `src/components/account/AccountQuotaCard.tsx` | 206 | `AccountQuotaCard.test.tsx` — 112 lines / 3 tests (tokens, name fallback, guest/logout wiring) |
| `src/components/layout/SiteHeader.tsx` | 137 | `SiteHeader.test.tsx` — 111 lines / 3 tests (return-path restore only; `PRICING` trigger untested) |
| `src/routes/UploadPdf.tsx` | 1,157 | `UploadPdf.test.tsx` — 569 lines / 15 tests (extraction/review/library; one quota-refresh test; no 402/paywall test) |
| `src/routes/Dashboard.tsx` | 185 | no dedicated test (shows Pro badge + `quotaFromProfile`) |

### Entitlement / sync / auth plumbing

| File | Lines | Current coverage |
| --- | ---: | --- |
| `src/lib/supabase.ts` | 659 | `supabase.test.ts` — 361 lines / 21 tests (auth helpers, profile bootstrap, `handle_new_user` contract). **No quota/entitlement/paywall tests.** |
| `src/lib/mistakesStore.ts` | 895 | `mistakesStore.test.ts` — 25 tests; Pro mirror path not asserted |
| `src/context/AuthContext.tsx` | 257 | `AuthContext.test.tsx` — 12 tests; `refreshProfile` itself untested |
| `src/components/cbt/TestRunner.tsx` | ~1,500 | 19 tests; Pro flag only recorded in attempt metadata (`:549`) |
| `src/main.tsx` | 19 | none (provider order: Theme → Paywall → Auth → App, `:9-16`) |
| `src/vite-env.d.ts` | 12 | none; declares `VITE_PRO_CHECKOUT_URL` at `:7` |

### Server / schema / env

| File | Lines | Current coverage |
| --- | ---: | --- |
| `api/health.js` | 38 | **none** |
| `api/fetch-p99.js` | 372 | **none** |
| `api/parse-pdf.js` | 726 | **none** (quota at `:508-627`, increment at `:678-687`) |
| `api/audit-difficulty.js` | 418 | **none** |
| `supabase/schema.sql` | 451 | one static contract test in `supabase.test.ts` (trigger fallback only) |
| `.env.example` | 27 | none |
| `vite.config.ts` / `vercel.json` | — | none; only 3 dev API routes wired, webhook absent |

**No file exists for:** checkout, payment provider, webhook, billing events, subscription identifiers, or `QuotaPaywallModal`/`PaywallProvider` tests.

**Refinement (pre-implementation):** add a third paywall reason `"pricing"`
for the header `PRICING` trigger, replace the checkout-unset copy with clean
user-facing text (never the env var name), and make the webhook delete its
`billing_events` row + return `503` when the profile update fails or affects
zero rows, so a provider retry is not swallowed as a duplicate.
`package.json` has **no payment SDK** (no Stripe/Razorpay/Lemon Squeezy).

---

## 2. Current payment wiring (explicit answers)

- **Provider / mechanism configured:** none. The only integration is a **static external checkout URL**, `VITE_PRO_CHECKOUT_URL` (`.env.example:13`, example `https://example.com/upgrade`), opened with `window.open(checkoutUrl, "_blank", "noopener,noreferrer")` at `QuotaPaywallModal.tsx:52-59`.
- **Checkout URL builder:** none. The raw env string is opened unchanged; no user id/e-mail/return metadata is appended (`QuotaPaywallModal.tsx:54-59`).
- **Webhook endpoint:** **none.** `api/` contains only `health.js`, `fetch-p99.js`, `parse-pdf.js`, `audit-difficulty.js`. No signature verification, no `crypto` import, no payment identifier columns, no `billing_events` table.
- **Missing env behavior:** checkout-unset shows inline copy with the env name (`QuotaPaywallModal.tsx:55-57, 151-158`). Webhook env does not exist, so a payment cannot currently produce a paid tier.
- **Post-payment return:** **none.** No code reads `?upgraded=1` (grep found zero hits), no `refreshProfile()` on return, no query cleanup. A Pro upgrade only appears after a fresh session/profile read or manual reload.
- **Guest upgrade:** the same `Upgrade to Pro` button opens the external URL immediately (`QuotaPaywallModal.tsx:54-59`); it never calls `openAuthModal`, so a guest can pay with no account reference.
- **Billing-column protection:** **present and strong.** Trigger `protect_profile_billing_columns()` (`schema.sql:55-101`) runs `SECURITY INVOKER`, allowlists service roles, forces Free defaults on client insert, and raises `42501` on client changes to `plan_tier`, `pdf_parse_limit`, `pdf_parses_used`. Column grants additionally revoke those updates (`schema.sql:397-413`). `consume_pdf_parse()` is `SECURITY DEFINER`, `FOR UPDATE`, Pro-uncapped (`:143-178`), execute granted to `authenticated` only (`:444-445`).
- **Quota centralization:** partly. `quotaFromProfile`, `guestQuota`, `consumePdfParse`, `fetchPdfQuota`, `PaywallError` live in `supabase.ts:84-187`; `AccountQuotaCard:29` and `UploadPdf:108` use them. But `UploadPdf.tsx:51-65` duplicates quota shaping in a local `quotaFromApi` (`allowed:false` always, hard-coded limit `3`), and SiteHeader/AccountQuotaCard/UploadPdf each compute `profile?.plan_tier === "pro"` inline.
- **Pro cloud gating:** `saveTestAttempt` (`supabase.ts:578-593`) and `saveCustomTest` (`:627-639`) throw `PaywallError("cloud_sync")`; `syncMistakeEntries` silently returns for non-Pro (`mistakesStore.ts:287-300`) and is fired without prompting (`:337-340`). `revision_notebooks` has schema but no client sync.
- **Hard-coded dark hexes in paywall:** **none.** `QuotaPaywallModal.tsx` uses only `twilight-*`/`state-*`/`cbt-btn` tokens; `AccountQuotaCard.tsx` was already converted in Slice 7. No `#RRGGBB` exists in either file.

---

## 3. Requirement-by-requirement gap audit

Legend: **PASS** = clause met; **PARTIAL** = partly met / works by accident; **FAIL** = absent or unsafe.

| REQ clause | Status | Evidence (path:line) | Gap |
| --- | --- | --- | --- |
| **1.1** Pure single-source entitlement/quota/remaining/cloud-sync helpers | **PARTIAL** | `supabase.ts:84-187` (`guestQuota`, `quotaFromProfile`, `consumePdfParse`, `PaywallError`); consumers `AccountQuotaCard.tsx:29`, `UploadPdf.tsx:108` | No remaining-count helper; no `isPro`/`canUseCloudSync` helper; `UploadPdf.tsx:57-65` duplicates quota shaping; limit `3` repeated in helper + schema + fallback |
| **1.2** Guest/Free/Pro labels and remaining quota consistent, no NaN/negative/stale after `refreshProfile()` | **PARTIAL** | `AuthContext.tsx:182-187`; `AccountQuotaCard.tsx:29-30, 108-160`; `SiteHeader.tsx:58`; `UploadPdf.tsx:108-109, 540-544` | No clamping in `quotaFromProfile`; `quotaFromApi.allowed=false` (`UploadPdf.tsx:60`) mislabels a non-exhausted quota; guest card shows no numeric quota; three inline tier checks |
| **2.1** RLS/trigger blocks client billing changes and usage reset | **PASS** | `schema.sql:55-101` trigger; `:397-413` column grants/revokes; `:143-178` RPC | Subscription/payment identifiers do not exist yet; boolean/limit/used are protected. New `billing_events` must stay server-only |
| **2.2** If a server checkout/webhook exists: verify signature, idempotent, no secret/stack leak | **FAIL** | `api/` has only 4 AI/benchmark handlers; no signature code, no webhook, no event table | No paid tier can be granted; requirement effectively unimplemented |
| **2.3** Missing checkout/webhook env degrades with inline status | **PARTIAL** | `QuotaPaywallModal.tsx:55-57, 151-158` handles missing checkout URL | No webhook secret path; no server-side 503 message; UI copy exposes the env var name — fix replaces it with clean user-facing copy |
| **3.1** One accessible modal, triggers PRICING / quota / cloud sync, reason-specific copy | **PARTIAL** | `PaywallProvider.tsx:28-52` single instance; `SiteHeader.tsx:91-97` PRICING; `UploadPdf.tsx:206-208`; `AccountQuotaCard.tsx:54-56`; copy `QuotaPaywallModal.tsx:11-34` | PRICING always sends `cloud_sync`; fix adds a `"pricing"` reason with general Free-vs-Pro copy; guest upgrade is not sign-in-first |
| **3.2** Guest Upgrade → sign in first via `openAuthModal` | **FAIL** | `QuotaPaywallModal.tsx:54-59` opens checkout URL with no auth check | Guest never linked to account; payment cannot be attributed safely |
| **3.3** Signed-in checkout: safe URL + user reference, loading/finally, auto-refresh on `?upgraded=1`, query cleanup | **FAIL** | `QuotaPaywallModal.tsx:52-59` raw `window.open`; no busy state; zero `upgraded` handling in `src/`; `refreshProfile` never called on return | No metadata, no error/pop-up handling, stale tier after return |
| **4.1** Cloud sync Pro-gated, paywall prompt, non-blocking local preservation | **PARTIAL** | `supabase.ts:578-593, 627-639`; `AccountQuotaCard.tsx:46-60`; `mistakesStore.ts:287-300, 337-340` | Explicit actions prompt; automatic mistakes mirror silently skips for Free (no prompt); local data is preserved; revision notebooks have no client sync |
| **4.2** Downgrade/expiry keeps local data, reverts Pro gates cleanly | **PARTIAL** | `getProfile` (`supabase.ts:555-570`) returns current tier; local stores independent | No downgrade event path (no webhook); stale in-memory profile until refresh; no explicit expiry handling |
| **5.1** Scope only paywall/account/quota/billing, schema, payment API, PRICING trigger | **PASS (this audit)** | Read-only; plan below touches only those + `main.tsx` provider order + `vite.config.ts` API mapping + `.env.example` | Guardrail for implementation |
| **6.1** Paywall/account render in Dark (`#0B121B`) and Light (`#EAF5FC`) | **PASS** | `QuotaPaywallModal.tsx:69-160` and `AccountQuotaCard.tsx` use `twilight-*` tokens only; no hex | No visual screenshot pass was run |
| **6.2** Brand compliance, no legacy strings/`.nta-exam-scope`, Slice 1–4/7 non-regression | **PASS** | Suite 22/374 green; no legacy strings; exam scope isolated | Must re-run full gate after each task |

**Summary:** 4 PASS, 6 PARTIAL, 3 FAIL (REQ-2.2, REQ-3.2, REQ-3.3). The critical product gap is that money cannot currently turn a user into Pro, and a guest can be sent to checkout with no account link.

---

## 4. Decisions for the fix

1. **Keep the static hosted-checkout model; do not add a payment SDK.** `VITE_PRO_CHECKOUT_URL` stays the buyer-facing link. It works with any provider that supports a hosted page.
2. **Add one provider-agnostic signed webhook:** `POST /api/pro-webhook` with `X-Pro-Signature: sha256=<hex HMAC-SHA256(rawBody, PRO_WEBHOOK_SECRET)>` and `X-Pro-Timestamp` (unix seconds, ±300 s). Node `crypto.timingSafeEqual` only; no deps.
2b. **Paywall reasons:** `PaywallReason` becomes `"pdf_limit" | "cloud_sync" | "pricing"`; `PRICING` sends `"pricing"` with general Free-vs-Pro copy, not cloud-sync copy. The modal's checkout-unset message is always user-facing (`"Pro checkout is temporarily unavailable. Please try again shortly."`) and never names an env var.
3. **Checkout reference contract:** `buildCheckoutUrl` appends `client_reference_id=<user.id>` and `prefilled_email=<email>` to the configured link. The provider must echo `client_reference_id` in the webhook payload.
4. **Idempotency:** new server-only `public.billing_events` table keyed by provider `event_id`; insert with `ignoreDuplicates` before mutating `profiles`. A duplicate event returns 200 without a second write. Upgrades set `plan_tier='pro'`; cancellation/expiry sets `'free'`; `pdf_parses_used`/`pdf_parse_limit` are never reset by billing.
5. **Guest flow:** modal Upgrade → `onRequireAuth()` → close paywall, `openAuthModal("signup")`; the existing return-path capture restores the page. Checkout starts only when a signed-in user clicks Upgrade.
6. **Return flow:** `PaywallProvider` (moved inside `AuthProvider`) reads `?upgraded=1`, calls `refreshProfile()`, and strips the flag plus checkout keys via `history.replaceState`, preserving unrelated params/hash.
7. **Pure logic lives in `src/lib/supabase.ts`** (client-safe). Webhook crypto/decision logic lives in a plain ESM `api/_lib/proWebhook.js` so Node can import it without TS build coupling; it is tested from an API-side Vitest file (see §6).
8. **No provider name is invented.** `.env.example` documents a generic hosted checkout + HMAC secret; a real vendor can be plugged in by adapting only the webhook payload mapping.

---

## 5. Pure logic contracts (unit-testable, zero network/React)

Add to `src/lib/supabase.ts` (keep existing exports/behavior compatible):

```ts
export function isProProfile(profile: Profile | null): boolean;
// true only when profile?.plan_tier === "pro"

export function quotaRemaining(quota: PdfQuota): number | null;
// null for Pro (unlimited); otherwise max(0, min(limit, limit - used))
// used/limit coerced with Number.isFinite + floor; NaN/negative -> 0

export function canUseCloudSync(profile: Profile | null): boolean;
// isProProfile(profile); configuration check stays in the async callers

export function quotaFromProfile(profile: Profile | null): PdfQuota;
// refined: clamp used >= 0, limit >= 0 (finite, floored), allowed =
// tier === "pro" || used < limit; never NaN/negative; guest fallback unchanged

export interface ApiQuotaPayload {
  used?: unknown;
  limit?: unknown;
  tier?: unknown;
}

export function quotaFromApiPayload(
  input: ApiQuotaPayload | null | undefined,
): PdfQuota | undefined;
// undefined for null/undefined; clamps numbers; tier only "pro" when exact;
// used defaults 0, limit defaults GUEST_PDF_PARSE_LIMIT;
// allowed = tier === "pro" || used < limit  (replaces UploadPdf's always-false helper)

export function buildCheckoutUrl(
  base: string | undefined,
  options?: { userId?: string; email?: string | null },
): string | null;
// null for blank/unparseable/non-http(s) base (rejects javascript:/data:)
// sets client_reference_id (when userId) and prefilled_email (when email)
// preserves existing query params and hash; never logs

export interface CheckoutReturn {
  upgraded: boolean;
  cleanSearch: string; // includes leading "?" when non-empty, else ""
}

export function readCheckoutReturn(search: string): CheckoutReturn;
// upgraded = upgraded === "1" || "true"
// removes only upgraded/checkout/session_id; preserves all other params
```

Add `api/_lib/proWebhook.js` (plain ESM, Node 18+):

```js
export function normalizeSignatureHeader(header): string | null;
// accepts "sha256=<64 hex>" (case-insensitive prefix) or bare 64 hex

export function verifyProSignature({
  rawBody, signature, secret, timestamp, nowSeconds = Math.floor(Date.now()/1000),
  toleranceSeconds = 300,
}): boolean;
// false for missing/blank secret or body; HMAC-SHA256 hex; timingSafeEqual on
// equal-length buffers; rejects non-integer/out-of-window timestamps

export function decideProEvent(payload): {
  eventId: string;
  action: "upgrade" | "downgrade";
  userId: string;        // payload.client_reference_id or data.user_id
  eventType: string;
} | null;
// upgrade: order_created/order_paid/subscription_created/subscription_updated
//          with status paid/active; downgrade: subscription_cancelled/
//          subscription_expired/order_refunded; null for unknown/invalid UUID
```

`api/pro-webhook.js` is a thin handler: method check → raw body read → signature/timestamp check → `decideProEvent` → service-role `billing_events` insert (`ignoreDuplicates`) → conditional `profiles.plan_tier` update → JSON 200. Any failure returns a short generic message (501/400/401/503), never a stack, secret, or provider payload. **Rollback rule:** if the `billing_events` insert succeeds but the profile update errors or returns zero rows, delete that event row and return `503`; a provider retry must not be treated as an already-processed duplicate.

---

## 6. Exact file modification plan

**Existing files to edit**

| File | Change |
| --- | --- |
| `src/lib/supabase.ts` | refined `quotaFromProfile`; add `isProProfile`, `quotaRemaining`, `canUseCloudSync`, `quotaFromApiPayload`, `buildCheckoutUrl`, `readCheckoutReturn`; route `saveTestAttempt`/`saveCustomTest` through `canUseCloudSync` |
| `src/components/paywall/QuotaPaywallModal.tsx` | guest gate (`onRequireAuth`), safe checkout URL + busy/`finally`, pop-up-blocked copy, user reference props; keep one dialog and tokens |
| `src/components/paywall/PaywallProvider.tsx` | pass auth user + `onRequireAuth`; `readCheckoutReturn` on mount → `refreshProfile()` + query cleanup; keep single instance |
| `src/main.tsx` | reorder providers to Theme → Auth → Paywall → App (one line block move) |
| `src/components/account/AccountQuotaCard.tsx` | use `isProProfile`/`quotaRemaining`; clamp display; keep cloud-sync prompt |
| `src/components/layout/SiteHeader.tsx` | use `isProProfile` for the badge/tier; keep `PRICING` as the only trigger |
| `src/routes/UploadPdf.tsx` | delete local `quotaFromApi`; use `quotaFromApiPayload`; use `quotaRemaining` in the quota chip |
| `src/lib/mistakesStore.ts` | use `canUseCloudSync` (behavior unchanged: silent local-first mirror) |
| `supabase/schema.sql` | add server-only `billing_events` (RLS on, no client grants/policies) |
| `.env.example` | add `PRO_WEBHOOK_SECRET=` (+ optional tolerance var); keep checkout URL; remove the two stray `[TEMPLATE]` lines |
| `src/vite-env.d.ts` | unchanged unless server env typing is added (server env is not `import.meta.env`) |
| `vite.config.ts` | map `/api/pro-webhook` to the new handler in dev; bridge `PRO_WEBHOOK_SECRET` |
| `vitest.config.ts` | include `api/**/*.test.js` so the webhook helper can be tested without a new dependency |
| `src/routes/UploadPdf.test.tsx` | mock the new helper exports; add 402/paywall + clamp assertions |
| `.specs/steering/tech.md` / `structure.md` | env vars, API endpoint, table, suite totals (in the task that adds them / final task) |

**New files**

| File | Purpose |
| --- | --- |
| `api/_lib/proWebhook.js` | pure signature/event helpers (plain ESM, no new deps) |
| `api/pro-webhook.js` | Vercel handler |
| `api/_lib/proWebhook.test.js` | Vitest vectors for signature/decision |
| `src/components/paywall/QuotaPaywallModal.test.tsx` | modal behavior |
| `src/components/paywall/PaywallProvider.test.tsx` | single instance + return refresh/cleanup |

**Explicitly untouched:** `App.tsx`, `LandingPage.tsx`, `PyqBank.tsx`, all Slice 1–4 runner/analysis/mistakes/PDF logic (except the quota helper import in `UploadPdf`), `TestRunner.tsx`, `AuthModal.tsx`, `AuthContext.tsx` public API. No new npm dependency.

---

## 7. Vitest test matrix

Harness rules: `globals:false` (explicit imports), `cleanup()` in `afterEach` for DOM tests, `localStorage.clear()` + `sessionStorage.clear()` in `beforeEach`, zero network (mock `fetch`, `window.open`, Supabase client, `useAuth`).

| Gap | Test file | Cases (red first) |
| --- | --- | --- |
| REQ-1.1/1.2 | `src/lib/supabase.test.ts` | `isProProfile` free/pro/null; `quotaRemaining` Pro null, Free 0..limit, negative/NaN clamps, limit 0; `canUseCloudSync`; `quotaFromProfile` clamps guest/free/pro |
| REQ-3.2/3.3 | `src/lib/supabase.test.ts` | `buildCheckoutUrl` missing/blank/`javascript:`/`data:` → null; https with `?`/hash; appends `client_reference_id` + `prefilled_email`; `readCheckoutReturn` strips only checkout keys, keeps others; `?upgraded=true` |
| REQ-1.1/3.3 | `src/lib/supabase.test.ts` | `quotaFromApiPayload` undefined, 402 payload, tier pro, negative/NaN/limit 0, allowed derivation |
| REQ-3.1/3.2/3.3/2.3/6.1 | `src/components/paywall/QuotaPaywallModal.test.tsx` | reason copy for both reasons; Escape/overlay close; guest Upgrade calls `onRequireAuth`, not `window.open`; signed-in `window.open` receives built URL; busy disables + `finally` resets after throw/popup null; missing env inline, no link; no `#RRGGBB`; no legacy brand text |
| REQ-3.3 | `src/components/paywall/PaywallProvider.test.tsx` | single dialog; show/hide; `?upgraded=1` → `refreshProfile` once + `replaceState` clean; no flag → no refresh; unrelated params preserved |
| REQ-2.2 | `api/_lib/proWebhook.test.js` | valid HMAC; bad signature; wrong-length/bare hex; timestamp ±300 s; blank secret; upgrade/downgrade/unknown event; invalid/missing user id |
| REQ-2.2 (rollback) | `api/_lib/proWebhook.test.js` + handler test | failed/zero-row profile update deletes the inserted event and returns 503; the next retry is processed, not marked duplicate |
| REQ-2.1/2.2/5.1 | `src/lib/supabase.test.ts` (schema `?raw`) | `billing_events` exists, RLS enabled, no `anon`/`authenticated` grants; `profiles` billing revokes still present; `protect_profile_billing_columns` still raises `42501` |
| REQ-1.2/4.1 | `src/components/account/AccountQuotaCard.test.tsx` | tier badge from helper; remaining count clamped; Free sync opens paywall; Pro sync writes; downgraded profile no longer syncs |
| REQ-1.2/3.3/4.1 | `src/routes/UploadPdf.test.tsx` | 402 payload→paywall with correct used/limit/tier; no refresh on failed final batch; `refreshProfile` after final success; clamped chip |
| REQ-4.2 | `src/lib/supabase.test.ts` | Pro profile can sync; `plan_tier:"free"` throws `PaywallError("cloud_sync")`; local stores untouched (existing mistakes suite covers local persistence) |
| Final gate | all | `npx vitest run` + `npm run build` exit 0; suite total updated in steering |

No screenshots are required for acceptance; theme checks are token assertions, and any visual review is separate.

---

## 8. Risks / non-goals

- **Provider specifics unknown.** The HMAC schema is documented and testable, but a real provider's header/payload must be mapped in `decideProEvent`. This is a deliberate, minimal seam.
- **No local DB execution.** `schema.sql` changes are verified as text contracts; applying them to the hosted project is an operator step.
- **Popup blockers** can still stop `window.open`; the modal reports it and stays open. A server-created checkout session is out of scope because no provider/SDK exists.
- **Locked routes:** MistakesHub/TestRunner are not edited. Their automatic Free-tier mirror remains silent by design; explicit paywall prompting stays on account/upload surfaces.
- **No subscription expiry UI.** The webhook can downgrade on cancel/expire, but no countdown/period-end field is added.

---

## Tier Model Delta (`08b`)

`PlanTier` becomes `starter | pro | pro_plus | ultra`. Raw legacy `free` is
normalized, never trusted. Pure helpers in `src/lib/supabase.ts`:

```ts
export const GUEST_PDF_PARSE_LIMIT = 3;
export const PRO_PDF_PARSE_LIMIT = 10;
export const PRO_PLUS_PDF_PARSE_LIMIT = 30;
export const PRO_TRIAL_DAYS = 14;
export function normalizePlanTier(value: unknown): PlanTier; // free/null/unknown -> starter
export function isTrialActive(profile, nowMs?): boolean; // raw pro + valid future trial_ends_at
export function trialDaysRemaining(profile, nowMs?): number; // ceil, >= 0
export function resolveEffectiveTier(profile, nowMs?): PlanTier;
export function canUseCloudSync(profile, nowMs?): boolean; // effective != starter
export function canUsePdfToCbt(profile, nowMs?): boolean; // effective != starter
export function getCheckoutUrlForTier(tier, envMap): string | null;
```

`quotaFromProfile(profile, nowMs?)`: Ultra is uncapped (`limit: 0`,
`allowed: true`, `quotaRemaining` null); Pro Plus caps at 30; active Pro caps at
10; Starter/expired trials cap at 3. `quotaRemaining` returns `max(0, cap - used)`
for capped tiers. `quotaFromApiPayload` normalizes all four tiers, derives the
limit from the tier when the payload omits it, and computes
`allowed = tier === "ultra" || used < limit`.

Schema delta: four-tier check + legacy data migration, `trial_ends_at` and
`plan_expires_at`, a 14-day Early Bird Pro trial with `pdf_parse_limit = 10` in
`handle_new_user()`, guarded new columns (trigger `42501` + column revokes), and
an entitlement-aware `consume_pdf_parse()` (Ultra uncapped, Pro Plus 30, active
Pro 10, Starter/expired 3). Webhook upgrades carry `targetTier` (`pro_plus`/`ultra`)
and optional `plan_expires_at`; downgrades set `starter` and clear expiry.

Batch 8C touches only spec, entitlement, schema, webhook and env/type files.
UI copy/checkout wiring is Task 8.11; final gate/steering is Task 8.12.
