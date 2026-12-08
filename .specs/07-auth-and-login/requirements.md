# Requirements — `07-auth-and-login` (Authentication, Google OAuth & Session Continuity)

## Goal
Audit and harden the existing authentication, Google OAuth, profile hydration, and session-continuity flows for **Grinder's Club** (`AuthContext`, `supabase.ts`, existing auth modal/routes, `SiteHeader` account trigger, and `supabase/schema.sql` trigger) without rebuilding working UI from scratch—ensuring reliable email + Google sign-in/sign-up, graceful error/offline handling, return-path preservation, and full Vitest coverage while keeping changes isolated from parallel Slice 5/6 work.

---

## Acceptance Criteria (EARS)

### REQ-1: Deterministic Auth Hydration, Email Sign-In/Sign-Up & Sign-Out
1. THE SYSTEM SHALL hydrate initial auth session and `Profile` state deterministically on mount via `AuthContext` (`getSession` + `onAuthStateChange` subscription cleanup on unmount) without race conditions or duplicate profile fetches.
2. USERS SHALL be able to sign up with email/password, sign in with email/password, request a password reset, and sign out cleanly through the existing auth UI and `src/lib/supabase.ts` helpers.
3. WHEN Supabase environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) are absent or unconfigured, THE SYSTEM SHALL degrade gracefully so guest browsing, local CBT tests, PDF imports, and `/mistakes` continue working with zero uncaught runtime errors.

### REQ-2: Google OAuth Sign-In / Sign-Up & Profile Creation Resilience
1. THE EXISTING auth modal/form SHALL provide a **"Continue with Google"** action wired to `supabase.auth.signInWithOAuth({ provider: "google" })` with a safe `redirectTo` URL and disabled/loading feedback while redirecting.
2. WHEN a user signs up or signs in via Google OAuth for the first time, `supabase/schema.sql` (`handle_new_user`) and client profile hydration SHALL resolve the user's display name cleanly from `full_name`, `name`, or email prefix fallback without failing on missing form metadata.
3. WHEN an authenticated user's `profiles` row is temporarily missing or delayed right after OAuth redirect, `AuthContext` / `supabase.ts` SHALL recover safely (upserting/creating or falling back cleanly) instead of crashing or leaving `profile` permanently broken.

### REQ-3: Structured Error Mapping & Loading-State Safety
1. ALL auth mutations (email sign-in, email sign-up, Google OAuth, password reset, sign-out) SHALL reset their submitting/loading state in a `finally` block so buttons never remain stuck disabled on failure.
2. THE SYSTEM SHALL map common Supabase auth failures—invalid credentials, duplicate registered email, weak password, unconfirmed email, email send rate limit (`over_email_send_rate_limit` / HTTP `429`), OAuth error query params, and network/fetch errors—into clear, actionable inline messages without exposing raw stack traces or secrets.

### REQ-4: Return-Path Preservation & Guest Continuity
1. WHEN a guest opens the auth modal or triggers Google OAuth from a working route (such as `/upload-pdf`, `/analysis`, `/mistakes`, or `/test/:id`), THE SYSTEM SHALL preserve their return path and cleanly strip OAuth callback query/hash fragments from the URL after session hydration.
2. SIGNING IN or SIGNING OUT SHALL NOT wipe or corrupt local-first guest data (IndexedDB custom papers, CBT attempt history, or local mistake entries), and signing out SHALL reset `session` and `profile` to `null` cleanly.

### REQ-5: Profile & Quota Synchronization
1. AFTER sign-in, sign-up, OAuth return, or `refreshProfile()`, `AuthContext` SHALL expose up-to-date `Profile` fields (`tier`, `pdf_parses_used`, display name/email) to downstream consumers (`UploadPdf`, `QuotaPaywallModal`, `AccountQuotaCard`, `MistakesHub`).
2. TRANSIENT `profiles` query failures SHALL NOT clear a valid `session` or crash the app.

### REQ-6: Parallel-Branch Scope Isolation
1. ALL code changes in this slice SHALL remain strictly scoped to auth, session, profile, paywall/account integration, and the right-side auth trigger in `SiteHeader.tsx`—avoiding edits to Slice 5/6 landing or PYQ browsing routes so parallel feature branches merge cleanly.

### REQ-7: Theme Fidelity, Brand Compliance & Non-Regression
1. ALL auth modals, forms, error banners, and account/sign-out controls SHALL render cleanly in both Twilight Horizon Dark Mode (`#0B121B`) and Sky-Blue Light Mode (`#EAF5FC`).
2. ALL screens SHALL display `"Grinder's Club"` (via `SiteHeader`) with zero logo icons in the header, zero legacy brand strings (`JEE CBT`, `Twilight Mock Tests`), zero `.nta-exam-scope` leakage, and zero regressions across locked Slices 1–4 Vitest suites.

---

## Out of Scope for This Slice
- Rebuilding existing auth UI components from scratch when they already pass requirements.
- Implementing Razorpay/Stripe Pro checkout flows (`08-payments-and-pro`).
- Modifying landing page (`05-landing-page`) or PYQ bank browsing (`06-pyq-bank-ui`) routes.
- Adding new npm dependencies.