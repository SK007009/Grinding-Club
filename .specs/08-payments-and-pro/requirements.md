# Requirements — `08-payments-and-pro` (Paywall, Quota Enforcement, Pro Checkout & Billing Integrity)

## Goal
Audit and harden the existing freemium paywall, PDF quota enforcement, Pro upgrade checkout, webhook/billing synchronization, and Pro-gated cloud sync in **Grinder's Club** without rebuilding working UI—ensuring tamper-resistant `plan_tier` enforcement, clean guest-to-Pro upgrade flows, resilient error handling, and full Vitest coverage while staying isolated from parallel Slice 5/6 work.

---

## Acceptance Criteria (EARS)

### REQ-1: Single-Source Entitlement & Quota Logic
1. THE SYSTEM SHALL compute plan entitlements (`free` vs `pro`), remaining PDF parses, quota exhaustion, and cloud-sync eligibility through pure, deterministic helpers in `src/lib/supabase.ts` (never duplicating magic limits across routes or modals).
2. WHEN a user is a guest, Free user, or Pro user, `AccountQuotaCard`, `UploadPdf`, `QuotaPaywallModal`, and `SiteHeader` SHALL display consistent tier labels and remaining quota counts with no `NaN`, negative numbers, or stale values after `refreshProfile()`.

### REQ-2: Tamper-Resistant Billing & Webhook / Upgrade Verification
1. CLIENT-SIDE Supabase RLS / triggers in `supabase/schema.sql` SHALL prevent authenticated users from directly modifying billing columns (`plan_tier`, subscription/payment identifiers, or resetting `pdf_parses_used` below server-recorded usage).
2. IF a server-side checkout or webhook endpoint (`api/*`) is configured for payment confirmation, IT SHALL verify the provider's cryptographic signature before mutating `profiles`, handle duplicate webhook events idempotently, and never expose secret keys or raw stack traces in HTTP responses.
3. WHEN payment environment variables (checkout URL or webhook secrets) are absent or unconfigured, THE SYSTEM SHALL degrade gracefully with a clear inline status message instead of crashing or opening broken external links.

### REQ-3: Paywall Modal & Guest-to-Pro Upgrade Flow
1. `PaywallProvider` and `QuotaPaywallModal` SHALL render a single accessible modal instance triggered by `PRICING`, PDF quota exhaustion, or Pro-only cloud-sync actions, displaying clear Free vs Pro comparison copy tailored to the trigger reason.
2. WHEN a **guest** clicks Upgrade inside `QuotaPaywallModal`, THE SYSTEM SHALL guide them to sign in first (via `openAuthModal`) before initiating checkout so the payment can be linked reliably to their account ID/email.
3. WHEN a **signed-in** user initiates checkout, THE SYSTEM SHALL build a safe checkout URL (preserving user reference metadata where supported), handle disabled/loading states cleanly in `finally`, and refresh `Profile` automatically when returning from checkout (`?upgraded=1` / return query cleanup).

### REQ-4: Pro-Gated Cloud Sync & Graceful Degradation
1. CLOUD SYNC actions (attempts, mistakes, revision notebooks) SHALL be gated behind active Pro entitlement, prompting `QuotaPaywallModal` for Free users and remaining strictly non-blocking so local IndexedDB/localStorage data is preserved even if cloud sync fails.
2. WHEN a Pro user's subscription downgrades or expires, THEIR existing local data SHALL remain accessible without crashing, while Pro-only cloud sync and Pro quotas revert cleanly to Free rules.

### REQ-5: Parallel-Branch Scope Isolation
1. ALL changes in this slice SHALL remain scoped to paywall/account/quota/billing files, `supabase/schema.sql`, payment `api/*` handlers, and the `PRICING` trigger in `SiteHeader.tsx`—avoiding edits to Slice 5/6 landing or PYQ browsing routes.

### REQ-6: Theme Fidelity, Brand Compliance & Non-Regression
1. `QuotaPaywallModal` and `AccountQuotaCard` upgrade states SHALL render cleanly in both Twilight Horizon Dark Mode (`#0B121B`) and Sky-Blue Light Mode (`#EAF5FC`).
2. ALL paywall and account surfaces SHALL follow `"Grinder's Club"` branding with no legacy strings (`JEE CBT`, `Twilight Mock Tests`), no `.nta-exam-scope` leakage, and no regressions across locked Slices 1–4 and 7 Vitest suites.

---

## Out of Scope for This Slice
- Rebuilding working paywall or account card UI from scratch.
- Modifying `LandingPage.tsx`, `PyqBank.tsx`, or `TestRunner.tsx`.
- Adding heavy payment SDK bundles when hosted checkout links + lightweight Node `crypto` webhook verification suffice.

---

## Tier Model Delta (`08b`)

Replace the binary Free/Pro model with four tiers:

| Tier | Price | Entitlements |
| --- | --- | --- |
| `starter` | ₹0 | Guests and expired accounts. Local-only Mistakes Hub, baseline site, 3 guest PDF previews. |
| `pro` | ₹0 for 14 days (Early Bird list ₹299) | Signup trial. All features, cloud sync and 10 PDF-to-CBT imports while the trial is active; reverts to Starter after 14 days. |
| `pro_plus` | ₹99 (Early Bird list ₹499) | Full PYQ Bank, deep Analysis, cloud sync and 30 PDF-to-CBT imports. |
| `ultra` | ₹149 (Early Bird list ₹799) | Everything in Pro Plus plus uncapped PDF-to-CBT. |

Rules: legacy `free` normalizes to `starter`; effective entitlement is resolved
from raw tier plus `trial_ends_at` / `plan_expires_at`; expired plans fall back
to `starter` without deleting local data. Checkout URLs:
`VITE_PRO_PLUS_CHECKOUT_URL` and `VITE_ULTRA_CHECKOUT_URL`, with an explicit
legacy `VITE_PRO_CHECKOUT_URL` fallback. Tasks 8.8–8.12; 8.8–8.10 are the
Batch 8C scope, 8.11–8.12 stay for UI copy and final verification.