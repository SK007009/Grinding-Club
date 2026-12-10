# Tasks — `07-auth-and-login`

Read `design.md` first. Every task follows the same contract:

1. **Test first** — add the listed failing Vitest case(s) and run them red.
2. **Implement** — only in the named existing file (test files may be new).
3. **Verify** — `npx vitest run` and `npm run build` both exit 0, then mark `[x]`.

Harness invariants: `globals: false` (import `describe/it/expect/vi`), component
tests `afterEach(cleanup)`, `beforeEach` clears `localStorage` + `sessionStorage`,
zero real network (mock `../lib/supabase`), no new npm dependency.

---

## Task 7.1 — Pure auth helpers in `src/lib/supabase.ts` — [x]

- [ ] **Test first:** new `src/lib/supabase.test.ts` pins
      `mapAuthErrorMessage` (invalid credentials, unconfirmed email, duplicate
      email, weak password, `over_email_send_rate_limit`/429, provider disabled,
      `TypeError`/fetch, unknown, null), `sanitizeAuthReturnPath` (safe relative
      path kept; absolute/`//host`/blank → null; callback keys stripped),
      `buildOAuthRedirectUrl` (origin default, safe path, unsafe rejected,
      no `//`), `resolveDisplayNameFromMetadata` (`full_name` → `name` → email
      prefix → `Student`, trimmed), `stripAuthCallbackParams` (query + hash,
      unrelated params preserved, idempotent) and `readOAuthCallbackError`
      (query/hash/absent). Expect red: none of these exports exist.
- [ ] **Implement:** add `AUTH_RETURN_PATH_KEY`, the six helpers above to
      `src/lib/supabase.ts` next to the existing auth section; no signature
      change to any current export.
- [ ] **Verify:** `npx vitest run src/lib/supabase.test.ts`, then the full
      `npx vitest run` and `npm run build`.
- [x] **Batch 7A verify:** 13 tests failed first (missing exports); helpers
      green. `src/lib/supabase.test.ts` 20 tests total by end of batch.
- Covers REQ-3.2, REQ-4.1 (pure foundations).

## Task 7.2 — Password reset helper + modal flow — [x]

- [ ] **Test first:** extend `src/lib/supabase.test.ts` (or modal tests in 7.5)
      for `requestPasswordReset(email, redirectTo?)` calling
      `supabase.auth.resetPasswordForEmail` with the right redirect; and
      `AuthModal.test.tsx`: "Forgot password?" with a valid email shows a
      confirmation, blank email shows a prompt, rejection shows mapped copy and
      re-enables the button. Red first.
- [ ] **Implement:** `requestPasswordReset`/`updatePassword` in
      `src/lib/supabase.ts` (guarded by `assertAuthConfigured`); `reset` and
      `update-password` modes in `src/components/auth/AuthModal.tsx` using the
      existing email/password fields, Twilight tokens and message banner. The
      `update-password` mode is what the `PASSWORD_RECOVERY` event opens in 7.3;
      validation (blank, <6 chars, confirm mismatch) must run before the helper.
- [ ] **Verify:** full `npx vitest run` + `npm run build`.
- [x] **Batch 7A verify:** helper tests red first (3 failed); modal reset +
      `update-password` tests red first (5 failed). `requestPasswordReset`
      forwards an optional `{ redirectTo }`, `updatePassword` calls
      `updateUser`; blank/weak/mismatch validate before the helper; both modes
      render in the Twilight tokens with mapped errors and `finally` reset.
- Covers REQ-1.2, REQ-3.1.

## Task 7.3 — Hydration dedupe, sign-out safety and callback cleanup — [x]

- [ ] **Test first:** new `src/context/AuthContext.test.tsx` with a mocked
      `../lib/supabase`: `getSession` + `INITIAL_SESSION` fetch the profile once;
      `TOKEN_REFRESHED` replaces the session without a duplicate profile call;
      unmount calls `subscription.unsubscribe`; unconfigured never calls
      `supabase.auth.*` and still ends `loading === false`; sign-out clears
      `session`/`profile` even when `auth.signOut` rejects; `getProfile` failure
      keeps a valid session; mount with `?code=…#access_token=…` strips the
      params after hydration; mount with `?error=access_denied&error_description=…`
      sets `callbackError`, cleans the URL **and auto-opens the auth modal**;
      a `"PASSWORD_RECOVERY"` event opens the modal in `"update-password"` mode.
      Red first.
- [ ] **Implement:** in `src/context/AuthContext.tsx`, dedupe the initial profile
      fetch (single in-flight keyed by user id, skip refetch for the same user on
      `TOKEN_REFRESHED`), make `signOut` clear state in `finally`, and after
      hydration call `stripAuthCallbackParams` + `history.replaceState` when the
      URL carries `code`/`error`/`access_token`; store `readOAuthCallbackError`
      in `callbackError` (auto-open the modal + `clearCallbackError`), and map
      `"PASSWORD_RECOVERY"` to `{ open: true, mode: "update-password" }`.
- [ ] **Verify:** full `npx vitest run` + `npm run build`.
- [x] **Batch 7A verify:** 8 tests failed first; `getSession` +
      `INITIAL_SESSION` now share one in-flight read, `TOKEN_REFRESHED` skips
      the same user, unmount unsubscribes, sign-out clears in `finally`, a
      throwing profile read keeps the session, callback params are stripped via
      `history.replaceState`, a callback error sets `callbackError` + auto-opens
      the modal with a dismissible banner, and `PASSWORD_RECOVERY` opens
      `update-password` mode.
- Covers REQ-1.1, REQ-3.1 (sign-out), REQ-4.1 (cleanup), REQ-4.2, REQ-5.2.

## Task 7.4 — Missing-profile bootstrap — [x]

- [ ] **Test first:** `src/lib/supabase.test.ts` for `ensureProfileRow` via a
      fake `ProfileBootstrapGateway` (existing → no insert; missing → insert
      then re-read; duplicate `23505` race → re-read wins; hard failure → null);
      `AuthContext.test.tsx` for an OAuth user whose first two `getProfile`
      reads are null → `insertMinimal` called once → profile exposed. Red first.
- [ ] **Implement:** `ProfileBootstrapGateway` + `ensureProfileRow` in
      `src/lib/supabase.ts` (insert only the granted `{ id, email }` columns),
      and use it from `AuthContext.fetchProfile` after its bounded retry.
- [ ] **Verify:** full `npx vitest run` + `npm run build`.
- [x] **Batch 7A verify:** 4 gateway tests + 1 provider test failed first;
      `ensureProfileRow` returns existing rows, inserts only `{ id, email }`
      after a missing row, survives a `23505` race, and returns `null` on hard
      failure without inserting on retrieval errors. `AuthContext` now
      bootstraps through it (2 fast reads, no 500 ms sleeps).
- Covers REQ-2.3, REQ-5.1.

## Task 7.5 — AuthModal error mapping, loading safety and Google return URL — [x]

- [x] **Batch 7B verify:** 6 tests failed first (Google redirect, busy reset,
      mapped copy, reopen reset, banner); Google now runs in `try/finally` with
      `busy` reset when `open` goes false, redirects through
      `buildOAuthRedirectUrl(origin, storedPath ?? currentPath)`, and every
      provider error maps to curated copy while local validation is preserved.
      AuthModal suite 12 tests.

- [ ] **Test first:** `src/components/auth/AuthModal.test.tsx`: failed email
      submit and failed Google click both re-enable buttons; duplicate email,
      unconfirmed email, weak password, `over_email_send_rate_limit`/429 and
      network failures render friendly mapped copy (never the raw message);
      Google click passes `buildOAuthRedirectUrl(origin, capturedPath)` and is
      disabled while busy; reopening the modal after a failure resets `busy`;
      `callbackError` renders a dismissible inline banner. Red first.
- [ ] **Implement:** in `src/components/auth/AuthModal.tsx`, wrap Google in
      `try/finally`, reset `busy` when `open` flips false, replace raw
      `err.message` with `mapAuthErrorMessage`, pass `redirectTo` from
      `buildOAuthRedirectUrl`, and render `callbackError` with a dismiss action
      (new optional prop wired from `AuthContext`).
- [ ] **Verify:** full `npx vitest run` + `npm run build`.
- Covers REQ-2.1 (safe redirect/loading), REQ-3.1, REQ-3.2.

## Task 7.6 — Return-path capture and restore — [x]

- [x] **Batch 7B verify:** 4 tests red first; `openAuthModal` stores the
      sanitized current path under `AUTH_RETURN_PATH_KEY`, and `SiteHeader`
      restores it once, clears the key even for unsafe values, skips guests and
      skips navigation when OAuth already landed on the saved path
      (`pathname + search + hash`). New `SiteHeader.test.tsx` (3 tests) plus the
      AuthContext capture test.

- [ ] **Test first:** `src/lib/supabase.test.ts` (already covers sanitize/build);
      add `AuthContext.test.tsx`/`AuthModal.test.tsx` cases: opening the modal
      from `/upload-pdf?tab=draft` stores `AUTH_RETURN_PATH_KEY` and a Google
      click uses it; after a signed-in session, `SiteHeader` clears the key once
      and calls `navigate(savedPath, { replace: true })` only when the path
      differs from the current `pathname + search + hash`; `/mistakes` and
      `/analysis/x` round-trip; an unsafe stored value is ignored. Red first.
- [ ] **Implement:** store the sanitized `pathname+search+hash` in
      `AuthContext.openAuthModal` (before the modal opens); in
      `src/components/layout/SiteHeader.tsx` read + clear the key once when
      `user` becomes non-null and `useNavigate()` there (auth-trigger-only edit).
- [ ] **Verify:** full `npx vitest run` + `npm run build`.
- Covers REQ-4.1.

## Task 7.7 — `handle_new_user()` display-name fallback in `supabase/schema.sql` — [x]

- [x] **Batch 7B verify:** contract test reads `schema.sql` via `?raw` and
      failed first; the trigger now prefers `full_name`, then `name`, then the
      email local-part via `split_part`, keeping `on conflict (id) do nothing`.
      Schema-only change (no runtime test harness).

- [ ] **Test first:** no SQL runner exists, so pin the client contract with a
      `resolveDisplayNameFromMetadata` case (already in 7.1) and record the SQL
      expectation in this task; run the existing suite red only if the SQL
      contract test is added. Do **not** invent a fake SQL unit test.
- [ ] **Implement:** in `supabase/schema.sql` (`handle_new_user()`, lines
      ~106-127) resolve `full_name` as
      `nullif(trim(raw_user_meta_data->>'full_name'), '')` →
      `nullif(trim(raw_user_meta_data->>'name'), '')` →
      `nullif(split_part(coalesce(new.email,''), '@', 1), '')`; keep
      `on conflict (id) do nothing` and the existing grants.
- [ ] **Verify:** `grep -n "raw_user_meta_data ->> 'name'\|split_part" supabase/schema.sql`
      shows the fallback, then full `npx vitest run` + `npm run build`.
- Covers REQ-2.2.

## Task 7.8 — Account panel theme + display-name consistency — [x]

- [x] **Batch 7B verify:** 2 tests red first; `AccountQuotaCard` now uses
      Twilight surface/line/gold/ink/muted/faint/sunken/body tokens (no
      hard-coded slate hexes) and falls back to the email local-part before
      `Student`, matching the header. New `AccountQuotaCard.test.tsx` (3 tests).

- [ ] **Test first:** in `src/components/auth/AuthModal.test.tsx` (mocked
      `useAuth`), render `AccountQuotaCard` under Light and Dark themes: no
      hard-coded `#121C29`/`#F4F2EE`/`#D8B586` classes, no `bg-white/*` in the
      shell, name falls back to the email prefix (not literal `"Student"`),
      `Logout` clears via `signOut`, and the panel keeps its `twilight-*`
      tokens. Red first.
- [ ] **Implement:** replace the hard-coded palette in
      `src/components/account/AccountQuotaCard.tsx` with existing `twilight-*`
      tokens and reuse `profile?.full_name || user.email prefix` for the name.
- [ ] **Verify:** full `npx vitest run` + `npm run build`.
- Covers REQ-5.1, REQ-7.1.

## Task 7.9 — Brand/theme regression lock + steering sync — [x]

- [x] **Batch 7B verify:** 2 regression tests; the dialog renders one text
      `GRINDER'S CLUB` brand with no `<svg>` and no `nta-exam-scope`/`NTA`
      residue in light and dark, and guest attempts/theme keys survive
      sign-in + sign-out byte-for-byte. Steering synced to 22 files / 374
      tests.

- [ ] **Test first:** `src/components/auth/AuthModal.test.tsx` asserts Light and
      Dark renders, `"GRINDER'S CLUB"` exactly once, zero `<svg>` in the
      header/modal brand, and absence of `JEE CBT`, `Twilight Mock Tests` and
      `.nta-exam-scope`; `AuthContext.test.tsx` asserts guest IndexedDB keys
      (`jee-cbt-mistakes`, `cbt_attempts_history`) survive sign-in/out. Red first
      only where an invariant is currently broken.
- [ ] **Implement:** no production change expected; if a red invariant appears,
      fix it in the owning auth file (never by deleting the assertion).
- [ ] **Verify:** full `npx vitest run`, `npm run build`; update
      `.specs/steering/tech.md` (auth helpers + suite total) and
      `.specs/steering/structure.md` (auth test files, no route added).
- Covers REQ-7.2, REQ-4.2 and the `knowledge.md` steering rule.

---

## Definition of Done (per task)

1. The failing test was written first and failed for the stated reason.
2. The fix lives in the file named in `design.md` §4; no duplicate auth modal,
   page, provider or store was created; no Slice 5/6 file was touched.
3. `npx vitest run` exits 0 with every locked suite still passing.
4. `npm run build` (`tsc -b && vite build`) exits 0.
5. No new npm dependency, no secret printed, no `.nta-exam-scope` regression.
6. `tasks.md` marked `[x]` and steering docs updated in the same task whenever a
   helper, suite total or auth surface changes.
