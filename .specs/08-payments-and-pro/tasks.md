# Tasks — `08-payments-and-pro`

Rules for every task: write the failing Vitest test(s) **first**, implement only
the named files, then run `npx vitest run` and `npm run build`. Mark `[x]` only
when both exit 0. One task at a time; stop for review after the requested task.
Do not edit `App.tsx`, `LandingPage.tsx`, `PyqBank.tsx`, Slice 1–4 runner/analysis
screens, `AuthModal.tsx`, or add npm dependencies.

Harness: `globals:false` (explicit `describe/it/expect/vi` imports),
`afterEach(cleanup)` for DOM tests, `localStorage.clear()` +
`sessionStorage.clear()` in `beforeEach`, zero network (mock `fetch`,
`window.open`, `useAuth`, Supabase client).

Baseline: 22 files / 374 tests, build 0.

---

## Task 8.1 — Centralize entitlement, remaining-quota and clamp helpers — [x]

**Test first** — `src/lib/supabase.test.ts` (new `Task 8.1` describe):

- `isProProfile` true only for `plan_tier:"pro"`; false for Free/null.
- `quotaRemaining` → `null` for Pro; `limit - used` for Free; `0` at/over limit;
  `0` for negative/`NaN` inputs; `0` when `limit === 0`.
- `canUseCloudSync` mirrors Pro entitlement (null/Free false).
- `quotaFromProfile` never returns negative/`NaN`; floors fractional values;
  clamps `used`/`limit`; Pro stays `allowed:true`; guest path unchanged.
- Existing 21 tests stay green.

**Implement** — `src/lib/supabase.ts`: add `isProProfile`, `quotaRemaining`,
`canUseCloudSync`; refine `quotaFromProfile` with finite/floor/clamp handling.
Keep `PdfQuota` shape and all current call sites compatible.

**Verify** — `npx vitest run src/lib/supabase.test.ts`, then full
`npx vitest run` + `npm run build`.

---

## Task 8.2 — Safe checkout URL, return-query parser and API-quota normalizer — [x]

**Test first** — `src/lib/supabase.test.ts` (new `Task 8.2` describe):

- `buildCheckoutUrl(undefined | "" | "not a url" | "javascript:alert(1)" |
  "data:text/html,x")` → `null`.
- HTTPS base with existing `?plan=pro#top` keeps both and appends
  `client_reference_id`/`prefilled_email` (no duplicate keys, URL-encoded).
- No options → base returned with normalized params, no user data.
- `readCheckoutReturn("?upgraded=1&tab=pdf&checkout=abc&session_id=x#frag")`
  → `{ upgraded:true, cleanSearch:"?tab=pdf" }`; `"upgraded=true"` true;
  absent → false; empty search → `{false,""}`; unrelated params/hash preserved
  by the caller (function only owns the search).
- `quotaFromApiPayload(undefined)` → `undefined`; a 402 payload maps
  `used/limit/tier`; `allowed` is `tier==="pro" || used<limit`;
  negative/`NaN`/zero limit clamp; non-`pro` tier becomes `"free"`.

**Implement** — `src/lib/supabase.ts`: add `ApiQuotaPayload`,
`quotaFromApiPayload`, `buildCheckoutUrl`, `CheckoutReturn`,
`readCheckoutReturn`. No fetch, storage, or DOM writes in these helpers.

**Verify** — targeted `src/lib/supabase.test.ts`, then full gate.

---

## Task 8.3 — Paywall modal: pricing reason, guest gate, safe checkout and popup safety — [x]

**Test first** — new `src/components/paywall/QuotaPaywallModal.test.tsx`:

- **Three** reasons (`pdf_limit`, `cloud_sync`, `pricing`) render distinct
  title/body copy; Escape, overlay and close button call `onClose`; no
  `#RRGGBB`, no legacy brand string.
- Guest (`user={null}`): `Upgrade to Pro` calls `onRequireAuth` and `onClose`,
  and **does not** call `window.open`.
- Signed-in: `window.open` receives `buildCheckoutUrl(VITE_PRO_CHECKOUT_URL,
  {userId,email})`; button is disabled while opening and re-enabled in
  `finally` (mock `window.open` throwing and returning `null`).
- `window.open` returning `null` shows a pop-up-blocked inline message.
- Missing/invalid checkout URL shows clean user-facing copy
  (`"Pro checkout is temporarily unavailable. Please try again shortly."`),
  never the env var name, and never opens a link; transient messages reset
  when the modal closes and reopens.
- No raw Supabase/provider error text is shown.

**Implement** — `src/components/paywall/QuotaPaywallModal.tsx`:

- Add `"pricing"` to `PaywallReason` and its `COPY` entry (general
  Free-vs-Pro upgrade copy). The header sends it in Task 8.6.
- Props add `user?: { id: string; email: string | null } | null`,
  `onRequireAuth?: () => void`.
- `upgrade`: guest → `onRequireAuth()` + `onClose()`; signed-in → build URL,
  `setBusy(true)` → `window.open(url,"_blank","noopener,noreferrer")` in
  `try`/`finally`; `null` → popup message; keep tokens and single dialog.
- Reset busy/popup/unavailable state when `open` turns false.

**Verify** — targeted modal test, then full gate.

---

## Task 8.4 — One paywall instance: auth wiring + `?upgraded=1` profile refresh — [x]

**Test first** — new `src/components/paywall/PaywallProvider.test.tsx`:

- `showPaywall` renders exactly one `QuotaPaywallModal`; `hidePaywall` removes it.
- Guest Upgrade (through the modal) calls `openAuthModal("signup")` and closes
  the paywall.
- On mount with `?upgraded=1&tab=pdf`, `refreshProfile()` is called once and
  `history.replaceState` leaves `?tab=pdf` (check `window.location.search`).
- Without `upgraded`, no refresh and no URL rewrite.
- Provider renders children and no modal when closed.

**Implement** — `src/components/paywall/PaywallProvider.tsx`: consume `useAuth`
(`user`, `refreshProfile`, `openAuthModal`), pass `user`/`onRequireAuth` to the
modal, run the `readCheckoutReturn` effect once on mount (`refreshProfile` only
when upgraded, then strip keys). `src/main.tsx`: move `AuthProvider` outside
`PaywallProvider` (Theme → Auth → Paywall → App).

**Verify** — targeted provider test, full gate. Confirm the 12 AuthContext tests
still pass with the new provider order.

---

## Task 8.5 — Signed webhook, event idempotency and schema hardening — [x]

**Test first**

- New `api/_lib/proWebhook.test.js` (add `"api/**/*.test.js"` to
  `vitest.config.ts` include): valid HMAC-SHA256; tampered body; bare vs
  `sha256=` header; wrong-length signature; timestamp outside ±300 s and
  non-integer; blank secret; upgrade events (`order_created`,
  `subscription_updated` with `paid`/`active`); downgrade events
  (`subscription_cancelled`, `subscription_expired`, `order_refunded`); unknown
  event → `null`; missing/invalid UUID → `null`; no secret in any return value.
- Extend `src/lib/supabase.test.ts` schema contract (import `schema.sql?raw`):
  `billing_events` exists with `ENABLE ROW LEVEL SECURITY`, an `event_id`
  primary key, and **no** `anon`/`authenticated` grants; the existing
  `plan_tier`/`pdf_parses_used` revokes remain.

**Implement**

- New `api/_lib/proWebhook.js`: `normalizeSignatureHeader`,
  `verifyProSignature` (Node `crypto.timingSafeEqual`, HMAC-SHA256, 300 s
  tolerance), `decideProEvent` (upgrade/downgrade allowlists, UUID check).
- New `api/pro-webhook.js`: POST/OPTIONS only; raw-body read with 32 KB cap;
  signature + timestamp check → 401; `decideProEvent` null → 400; duplicate
  `billing_events` insert → 200 `{received:true,duplicate:true}`; otherwise
  service-role `profiles.plan_tier` update (`pro`/`free`, never touches
  `pdf_parses_used`/`pdf_parse_limit`) → 200. **If the update errors or affects
  zero rows, delete the just-inserted `billing_events` row and return 503** so
  the provider retry is processed, not dropped as a duplicate. Missing service
  key/secret → 503 generic message; no stack/secrets/payload echo.
- `supabase/schema.sql`: add `public.billing_events` (`event_id` text PK,
  `provider`, `event_type`, `payload_hash`, `received_at`), RLS enabled,
  revoke all from `anon, authenticated`; no policies.
- `.env.example`: add `PRO_WEBHOOK_SECRET=` and optional
  `PRO_WEBHOOK_TOLERANCE_SECONDS=300` under server-only; remove the two stray
  `[TEMPLATE]` lines.
- `vite.config.ts`: map `/api/pro-webhook` in dev and bridge
  `PRO_WEBHOOK_SECRET` (never `VITE_`).
- Steering: document endpoint/env/table in `tech.md` + `structure.md`.

**Verify** — targeted webhook tests + schema contract, full gate. Do not apply
the migration to any remote database.

---

## Task 8.6 — Account card and header use the shared entitlement helpers — [x]

**Test first** — extend `src/components/account/AccountQuotaCard.test.tsx` and
`src/components/layout/SiteHeader.test.tsx`:

- Free card shows `quotaRemaining` count and `Free`; Pro shows unlimited and
  `Pro`; negative/over-limit quota renders `0`, never `-1`/`NaN`.
- Free `Enable cloud sync` throws `PaywallError("cloud_sync")` → `showPaywall`
  called with reason/quota, no raw error text.
- Header Pro badge appears only for `plan_tier:"pro"`; `PRICING` calls
  `showPaywall("pricing")` (not `"cloud_sync"`) and the modal shows the general
  upgrade copy; no duplicate triggers.

**Implement** — `src/components/account/AccountQuotaCard.tsx` and
`src/components/layout/SiteHeader.tsx`: replace inline tier checks with
`isProProfile`; use `quotaRemaining` for displayed counts (keep layout/copy).

**Verify** — targeted account + header tests, full gate.

---

## Task 8.7 — Upload PDF uses one quota normalizer and clamps its badge — [x]

**Test first** — extend `src/routes/UploadPdf.test.tsx`:

- A 402 response renders the paywall with the API's used/limit/tier (not
  hard-coded `3`/`allowed:false`).
- `refreshProfile()` runs after a successful final batch and **not** when the
  final batch fails (existing test stays green).
- The quota chip shows the clamped remaining/total for Free and `unlimited`
  for Pro.
- The local `quotaFromApi` helper is gone (assert import site/behavior through
  the mocked `quotaFromApiPayload`).

**Implement** — `src/routes/UploadPdf.tsx`: remove local `ApiQuota` shape +
`quotaFromApi`; import `quotaFromApiPayload`/`quotaRemaining` from
`src/lib/supabase.ts`; pass the API payload at the 402 branch; display
remaining/total. No extraction logic changes. Update the test mock exports.

**Verify** — targeted UploadPdf test, full gate. Update final suite totals and
the slice contract summary in `.specs/steering/tech.md` /
`.specs/steering/structure.md`. Mark Tasks 8.1–8.7 `[x]`.

---

# Tier Model Delta (`08b`) — Tasks 8.8–8.12

## Task 8.8 — Pure 4-tier entitlement helpers — [x]

Test first in `src/lib/supabase.test.ts`: `PlanTier` normalization (legacy
`free`/null/unknown → `starter`), `PRO_TRIAL_DAYS = 14`,
`PRO_PDF_PARSE_LIMIT = 10` and `PRO_PLUS_PDF_PARSE_LIMIT = 30`, active-trial and
remaining-day math, effective-tier expiry rules, cloud/PDF capability helpers,
quota shapes per tier (Ultra uncapped, Pro Plus 30, active Pro 10, Starter 3),
API payload normalization with tier-derived limits, and tier checkout URL
resolution.

Implement in `src/lib/supabase.ts`; add both checkout env vars to
`.env.example` and `src/vite-env.d.ts`. Keep `saveTestAttempt` /
`saveCustomTest` gated by `canUseCloudSync`.

## Task 8.9 — Schema hardening and 14-day Early Bird trial — [x]

Test first via the `schema.sql?raw` contract: four-tier check + idempotent
legacy migration, `trial_ends_at`/`plan_expires_at`, signup Pro trial, guarded
new columns, entitlement-aware `consume_pdf_parse()`, and server-only
`billing_events`. Implement idempotently; do not apply to a remote DB.

## Task 8.10 — Multi-tier webhook — [x]

Test first: paid upgrades map explicit plan fields to `pro_plus`/`ultra`,
missing/unpaid/`pro`/`starter` plans → `null`; downgrades → `starter` +
`clearExpiry`; invalid expiry timestamps are ignored. Implement `targetTier`
and profile payloads, preserving signature/replay/32 KB/compensating-delete
behavior.

## Task 8.11 — UI tier copy and checkout wiring — [x]

Paywall/account/header/upload copy for the four tiers, checkout URL selection
by tier, and per-tier PDF-to-CBT allowances.

Done: `QuotaPaywallModal` is a full-page 4-column Early Bird pricing view. The
four cards sit directly on the canvas with hairline borders, a slashed regular
price (`₹299` / `₹499` / `₹799`) beside the Early Bird price (`₹0` for 14 days /
`₹99` / `₹149`), and an `Early Bird Offer` badge. CTAs are `Upgrade to Pro`,
`Upgrade to Pro Plus` and `Upgrade to Ultra` (`Current plan` when active);
guest clicks route to `onRequireAuth` + `onClose`, signed-in paid clicks open
tier checkout through `getCheckoutUrlForTier` + `buildCheckoutUrl`.
`AccountQuotaCard` shows Starter (3), Pro Trial (10 + days left), Pro Plus (30)
and Ultra (`Unlimited`). `UploadPdf` allows Pro Plus up to 30 imports and Pro up
to 10; it blocks only when the allowance is used and keeps Ultra uncapped.

## Task 8.12 — Final gate and steering sync — [x]

Full Vitest/build gate, steering totals and contract summary, and a final
scope/deviation report.

Done: `syncRevisionNotebooks` / `deleteRevisionNotebookFromCloud` mirror
custom notebooks into `public.revision_notebooks`; `createCustomNotebook` and
`deleteCustomNotebook` write locally first and mirror only when
`canUseCloudSync` allows it (never throw). Final gate: **26 files / 478 tests**
and `npm run build` exit 0. `api/parse-pdf.js` keeps its binary
`plan_tier === "pro"` gate, and `MistakesHub.tsx` does not pass a profile yet,
so the mirror runs only when a caller passes one. The Early Bird pass moves the
trial to 14 days with 10 imports, Pro Plus to 30 imports and keeps Ultra
uncapped across the client helpers, UI and `schema.sql`.
