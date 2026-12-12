# Structure Steering — Protests

Audited from the repository as of **2026-12-05** (read-only: nothing in `src/`, `api/`, `public/`, `supabase/` or configs was modified).

**Task 0 update:** the Vitest harness was added (`vitest.config.ts`, `src/lib/scoring.test.ts`, `test` / `test:watch` scripts). No feature code was touched; the route map below was re-verified against `src/App.tsx`.

**Slice 08 update (Batches 8A–8D):** added the signed billing webhook (`api/pro-webhook.js` + `api/_lib/proWebhook.js`), server-only `billing_events`, four-tier entitlement/quota helpers, the full-page four-column Early Bird pricing paywall (`QuotaPaywallModal`, blended cards with slashed prices) plus the four-tier account/header/upload UI (PDF-to-CBT limits 3/10/30/unlimited), the `revision_notebooks` cloud mirror, paywall tests, and wired `PRICING` to the `"pricing"` reason.

**Public pages + brand update:** added `src/lib/legalConfig.ts` (single merchant metadata object), the shared pricing grid `src/components/paywall/PricingPlansView.tsx` (used by both `QuotaPaywallModal` and `/pricing`), `src/routes/PricingPage.tsx`, the seven public policy pages under `src/routes/legal/` on the shared `LegalPageLayout`, the persistent `src/components/layout/SiteFooter.tsx`, and the shared `BrandWordmark` (`Pro` gold + `tests` theme ink). App.tsx now registers `/about`, `/contact`, `/pricing`, `/terms`, `/privacy`, `/refund-policy`, `/shipping-policy` and appends the footer outside the CBT runner (`/test/*` and `*/reattempt` stay footer-free). Final suite: **29 files / 498 tests**; `npm run build` exits 0.

---

## 1. Directory tree

```
.                          # repo root
├── api/                   # Vercel serverless handlers (plain .js, no TS)
│   ├── _lib/
│   │   ├── proWebhook.js       # signature + event decision helpers
│   │   └── proWebhook.test.js  # 12 tests
│   ├── health.js
│   ├── fetch-p99.js
│   ├── parse-pdf.js
│   ├── audit-difficulty.js # one-time PYQ difficulty audit (GET + POST)
│   ├── pro-webhook.js      # signed billing webhook (POST/OPTIONS)
│   └── pro-webhook.test.js # 7 handler tests
├── public/                # served statically on Vercel
│   ├── papers/
│   │   └── jee_main_2026_02apr_shift1.json
│   └── diagrams/
│       └── 2026-04-02-s1/  # diagram crops for the featured paper
├── src/
│   ├── App.tsx            # the ONLY route table (+ inline LegacyAnalysis, NotFound)
│   ├── main.tsx           # ThemeProvider > AuthProvider > PaywallProvider > App
│   ├── index.css          # theming tokens, .nta-exam-scope, keyframes
│   ├── types.ts           # Question / Paper / PaperSection / manifest types
│   ├── vite-env.d.ts
│   ├── react-katex.d.ts   # ambient module decl (no react-katex import anywhere)
│   ├── components/
│   │   ├── account/AccountQuotaCard.tsx
│   │   ├── account/AccountQuotaCard.test.tsx  # 7 tests (tokens, name fallback, quota, paywall)
│   │   ├── analysis/BentoCharts.tsx
│   │   ├── analysis/ScoreTrendChart.tsx
│   │   ├── auth/AuthModal.tsx
│   │   ├── auth/AuthModal.test.tsx  # 12 tests (modes, errors, redirect, brand)
│   │   ├── cbt/NumericKeypad.tsx
│   │   ├── cbt/QuestionPalette.tsx
│   │   ├── cbt/SubmitConfirmModal.tsx
│   │   ├── cbt/TestRunner.tsx          # the actual CBT shell
│   │   ├── cbt/TestRunner.test.tsx     # 14 component tests (save/clear/keypad/fullscreen)
│   │   ├── landing/ArchwayHeroScene.tsx # DEAD — no imports
│   │   ├── landing/TestAnalyseRepeatShowcase.tsx
│   │   ├── layout/BrandWordmark.tsx    # shared wordmark: Pro (gold) + tests (ink), aria-label="Protests"
│   │   ├── layout/BrandWordmark.test.tsx # 8 tests (spans, aria-label, tokens, legacy-brand guard over src/ + index.html)
│   │   ├── layout/SiteFooter.tsx       # Platform / Legal / Support columns, shared on every non-exam route
│   │   ├── layout/SiteFooter.test.tsx  # 3 tests (7 links, wordmark + copyright, tokens)
│   │   ├── layout/SiteHeader.tsx
│   │   ├── layout/SiteHeader.test.tsx  # 5 tests (return path, Pro badge, pricing trigger)
│   │   ├── layout/ThemeToggle.tsx
│   │   ├── paywall/PaywallProvider.tsx
│   │   ├── paywall/PaywallProvider.test.tsx  # 5 tests (one modal, auth, ?upgraded=1)
│   │   ├── paywall/PricingPlansView.tsx      # the only 4-tier Early Bird grid (modal + /pricing)
│   │   ├── paywall/QuotaPaywallModal.tsx
│   │   ├── paywall/QuotaPaywallModal.test.tsx # 18 tests (Early Bird pricing, guest gate, checkout/popup)
│   │   ├── upload/DiagramCropper.tsx
│   │   ├── upload/DraftEditor.tsx
│   │   └── ... (no logo/icon components, no mistake-hub screens)
│   ├── context/
│   │   ├── AuthContext.tsx
│   │   ├── AuthContext.test.tsx     # 12 tests (hydration/callback/recovery/return path)
│   │   └── ThemeContext.tsx
│   ├── data/samplePyq.json          # bundled sample paper (lib/pyq.ts)
│   ├── lib/
│   │   ├── analytics.ts             # pure analysis derivation + `parseTabId`/`scoreSplit`/`percentOrZero`/`formatTileDuration`
│   │   ├── analytics.test.ts        # 9 tests (tab whitelist, split identity, zero-safe %)
│   │   ├── attempts.ts              # attempt records, interval marks, persistAttemptRecord
│   │   ├── attempts.test.ts         # 9 tests (interval marks + local-first persistence)
│   │   ├── benchmarks.ts            # live 99%ile fetch + localStorage cache
│   │   ├── difficulty.ts            # overrides + frozen PYQ audit + 80% solution gate
│   │   ├── format.ts
│   │   ├── fullscreen.ts
│   │   ├── hostedPapers.ts          # hosted JSON → Paper mapper
│   │   ├── legalConfig.ts           # LEGAL_CONFIG merchant/contact metadata for all policy pages
│   │   ├── indexedDb.ts             # `jee-cbt` DB: papers + attempts
│   │   ├── localPapers.ts           # localStorage pointer to imported PDF papers
│   │   ├── mistakesStore.ts         # `jee-cbt-mistakes` DB + Pro Supabase mirror
│   │   ├── papers.ts                # test registry (sync + async resolution)
│   │   ├── pdfExtraction.ts         # intake/batch/JSON/normalise/warnings/config + pointer
│   │   ├── pdfExtraction.test.ts    # 48 tests (slice 03 pure logic)
│   │   ├── pdfRender.ts             # pdfjs-dist page rasterization
│   │   ├── pyq.ts                   # SAMPLE_PAPER + CDN base resolution
│   │   ├── scoring.ts               # pure +4/-1/0 evaluation + splitScore
│   │   ├── scoring.test.ts          # Vitest suite (11 tests)
│   │   ├── sections.ts              # + globalQuestionNumbers
│   │   ├── sections.test.ts         # 4 tests (global question numbers)
│   │   ├── session.ts               # `cbt_active_<testId>` + pure boot/clock helpers
│   │   ├── session.test.ts          # 36 tests (boot/clock/persist/submit)
│   │   ├── status.ts
│   │   ├── supabase.ts              # client, auth helpers, quota RPC, Pro sync
│   │   ├── supabase.test.ts         # 33 tests (auth, quota/checkout helpers, schema, sync)
│   │   └── tex.tsx                  # KaTeX wrapper (throwOnError:false)
│   └── routes/
│       ├── LandingPage.tsx
│       ├── PyqBank.tsx
│       ├── Dashboard.tsx
│       ├── Analytics.tsx
│       ├── TestRunner.tsx           # thin wrapper → components/cbt/TestRunner
│       ├── TestRunner.test.tsx      # 2 route tests (paper identity, /pyqs CTA)
│       ├── AnalysisDashboard.tsx     # ~1,364 lines
│       ├── AnalysisDashboard.test.tsx # 3 route tests (mocks attempts/papers/theme/supabase)
│       ├── ReattemptMode.tsx
│       ├── MistakesHub.tsx          # /mistakes hub · filters · cards · blind drill
│       ├── MistakesHub.test.tsx     # 20 route tests (summary/filters/cards/blind drill/pages)
│       ├── UploadPdf.tsx            # extract · review · saved-paper library
│       ├── UploadPdf.test.tsx       # 23 route tests (review/library/theme/quota normalizer)
│       ├── PricingPage.tsx          # public /pricing (no login needed)
│       └── legal/                   # LegalPageLayout + About, Contact, Terms, Privacy, Refund, Shipping
│           └── LegalPages.test.tsx  # 9 tests (headings, compliance clauses, tokens, brand guard)
├── supabase/schema.sql    # the main DB definition (tables, RLS, grants, RPCs)
├── supabase/migrations/   # additive migrations (e.g. 20261207_pyq_difficulty_audits.sql)
├── pyq data/              # source material, NOT served by the app
│   ├── 134230-... physics ... .pdf
│   ├── 134256-... maths ... .pdf
│   ├── 134336-... chemistry ... .pdf
│   ├── jee_main_2026_02apr_shift1.json
│   ├── jee_main_2026_02apr_shift1_diagrams.zip
│   └── jee_main_2026_02apr_shift1_diagrams/
├── .specs/steering/       # all four steering docs (see §5)
├── scripts/               # EMPTY directory
├── dist/                  # build output present on disk, gitignored
├── server.js              # standalone static server for dist (not Vercel)
├── fix_json.cjs           # one-off JSON fixer script at repo root
├── vitest.config.ts       # jsdom + `src/**/*.test.{ts,tsx}`, globals OFF
├── vite.config.ts / vercel.json / tailwind.config.js / postcss.config.js
├── tsconfig.json / tsconfig.app.json / tsconfig.node.json (+ *.tsbuildinfo)
├── index.html             # theme bootstrap inline script, fonts, meta, no favicon
└── knowledge.md, .env, .env.example, package.json, package-lock.json
```

`package.json` name/version: `grinders-club` / `0.1.0`, `"type": "module"`.
Test harness: `npm test` → `vitest run` (config `vitest.config.ts`: jsdom, `src/**/*.test.{ts,tsx}` + `api/**/*.test.js`, `globals` off). Suite total: **29 files / 498 tests** — slice `01-cbt-runner`: `src/lib/scoring.test.ts` (11), `session.test.ts` (36), `attempts.test.ts` (17), `sections.test.ts` (4), `src/components/cbt/TestRunner.test.tsx` (19), `src/routes/TestRunner.test.tsx` (2); slice `02-analysis-dashboard`: `src/lib/analytics.test.ts` (35), `src/lib/benchmarks.test.ts` (17), `src/lib/difficulty.test.ts` (16), `src/lib/hostedPapers.test.ts` (14), `src/components/analysis/ScoreTrendChart.test.tsx` (10), `src/routes/AnalysisDashboard.test.tsx` (22), `src/routes/ReattemptMode.test.tsx` (5); slice `03-pdf-to-cbt`: `src/lib/pdfExtraction.test.ts` (55) and `src/routes/UploadPdf.test.tsx` (23); slice `04-mistakes-hub`: `src/lib/mistakesStore.test.ts` (30) and `src/routes/MistakesHub.test.tsx` (20); slice `07-auth-and-login`: `src/lib/supabase.test.ts`, `src/context/AuthContext.test.tsx` (12), `src/components/auth/AuthModal.test.tsx` (12), `src/components/layout/SiteHeader.test.tsx` (8) and `src/components/account/AccountQuotaCard.test.tsx` (11); slice `08-payments-and-pro`: `src/lib/supabase.test.ts` (50 total), `src/components/paywall/QuotaPaywallModal.test.tsx` (18), `src/components/paywall/PaywallProvider.test.tsx` (7), `src/components/account/AccountQuotaCard.test.tsx` (11), `src/components/layout/SiteHeader.test.tsx` (8), `api/_lib/proWebhook.test.js` (15) and `api/pro-webhook.test.js` (9). `src/lib/hostedPapers.ts` also owns optional external solutions (`HOSTED_SOLUTION_FILES` + lazy `loadPaperSolutions`), which are never imported by the CBT runner and never persisted into attempts. `src/lib/analytics.ts` also owns `solutionBlocks` (math-span-aware Markdown tables) and `painfulSwing`; mistakes/tag persistence goes through `src/lib/mistakesStore.ts` (`getMistake`/`updateMistake`), never ad-hoc storage reads. `src/lib/attempts.ts` owns the only attempt-read path (`parseAttemptHistory` → `findAttemptRecord`, `getAttemptRecord`, `normalizeAttemptRecord`), so no route parses `cbt_attempts_history` directly. `src/lib/sections.ts` owns the canonical tab order (`SUBJECT_SECTION_ORDER`: Mathematics → Physics → Chemistry), so tabs, opening section, flattened `Save & Next` progression and the submit summary all agree.

---

## 2. Active route map (`src/App.tsx` → mounted file)

| URL | Mounted component file | Notes |
| --- | --- | --- |
| `/` | `src/routes/LandingPage.tsx` | left hero copy + `TestAnalyseRepeatShowcase` in the right column |
| `/pyqs` | `src/routes/PyqBank.tsx` | |
| `/dashboard` | `src/routes/Dashboard.tsx` | |
| `/analytics` | `src/routes/Analytics.tsx` | |
| `/test/:testId` | `src/routes/TestRunner.tsx` | wrapper only; drops a cached paper whose id does not match (`paperMatchesTestId`), keeps the recovery CTA on `/pyqs`, and mounts `CbtTestRunner` with `key={paper.paperId}` so a paper switch remounts all runner state |
| `/analysis/:attemptId` | `src/routes/AnalysisDashboard.tsx` | loads by persisted `attemptId`, not `location.state` |
| `/analysis/:attemptId/reattempt` | `src/routes/ReattemptMode.tsx` | Clean Re-Attempt Mode |
| `/upload-pdf` | `src/routes/UploadPdf.tsx` | **mounted** (import at `App.tsx:9`, route at `App.tsx:28`); linked from `SiteHeader`, `Dashboard`, `PyqBank`, `AccountQuotaCard` |
| `/mistakes` | `src/routes/MistakesHub.tsx` | **mounted**; summary, 5-axis filters + custom notebooks, paginated cards, lazy solutions, blind revision drill; linked from `SiteHeader` (`MISTAKES`) and `AnalysisDashboard` |
| `/pricing` | `src/routes/PricingPage.tsx` | public 4-tier INR grid (`PricingPlansView`), no login required |
| `/about` | `src/routes/legal/AboutPage.tsx` | product overview + NTA non-affiliation disclaimer |
| `/contact` | `src/routes/legal/ContactPage.tsx` | operator details, support hours, billing/activation help, grievance officer |
| `/terms` | `src/routes/legal/TermsPage.tsx` | plans, licence, uploads, liability, jurisdiction |
| `/privacy` | `src/routes/legal/PrivacyPage.tsx` | data collected, payments, processors, deletion, grievance officer |
| `/refund-policy` | `src/routes/legal/RefundPolicyPage.tsx` | digital non-refundable policy, exceptions, 5–7 business-day timeline |
| `/shipping-policy` | `src/routes/legal/ShippingPolicyPage.tsx` | 100% digital delivery, ₹0 shipping, activation timing |
| `/test/:testId/analysis` | inline `LegacyAnalysis` in `src/App.tsx` | redirect-only: newest attempt, else `/test/:testId` |
| `*` | inline `NotFound` in `src/App.tsx` | |

Providers are wired in `src/main.tsx` (`ThemeProvider` → `AuthProvider` → `PaywallProvider` → `App`), **not** in `App.tsx`. Paywall needs the auth context for guest sign-in and the post-checkout profile refresh.
No route is defined for a phone/`.env` doc; `dist/` is not routed.

**Test resolution (`src/lib/papers.ts`):** `paperMatchesTestId(paper, testId)` guards every render (also accepts the `sample` alias). `loadPaperById()` → synchronous `getPaperById()` (bundled sample from `lib/pyq.ts`, id alias `sample`, plus PDF imports through the `lib/localPapers.ts` localStorage pointer) → else the single hosted paper `jee-main-2026-04-02-shift-1`, fetched from `/papers/jee_main_2026_02apr_shift1.json` and mapped by `lib/hostedPapers.ts` (module-level `Map` cache, `cache: "force-cache"`). Unknown ids resolve to `null`.

---

## 3. State & storage map

### `localStorage`

| Key | Written by | Read by |
| --- | --- | --- |
| `jee-theme` | `src/context/ThemeContext.tsx` (`STORAGE_KEY`) | same file **and** the inline pre-paint script in `index.html` |
| `cbt_attempts_history` | `src/lib/attempts.ts` (`ATTEMPTS_HISTORY_KEY`, max 60 records) | `lib/attempts.ts`; also read directly by `src/routes/ReattemptMode.tsx:93` |
| `cbt_difficulty_overrides` | `src/lib/difficulty.ts` | `lib/difficulty.ts` (analysis + re-attempt) |
| `p99_benchmarks_v1` | `src/lib/benchmarks.ts` | `lib/benchmarks.ts` |
| `cbt_active_<testId>` | `src/lib/session.ts` (`STORAGE_PREFIX`) | `lib/session.ts`; the runner persists only live, unexpired runs |
| `jee-cbt:guest-pdf-parses` | `src/lib/supabase.ts` (`GUEST_QUOTA_KEY`) | `lib/supabase.ts` (signed-out quota fallback) |
| `jee-cbt:local-paper:<paperId>` | `src/lib/localPapers.ts` (`KEY_PREFIX`) | `lib/localPapers.ts` (via `lib/papers.ts`) |
| `pyq_difficulty_audits_v1` | `src/lib/difficulty.ts` (locked audit cache) | `lib/difficulty.ts` (repeat visits serve the frozen audit without a request) |

### `IndexedDB`

| DB | Version | Stores / indexes | Module |
| --- | --- | --- | --- |
| `jee-cbt` | 1 | `papers` (`by-createdAt`), `attempts` (`by-submittedAt`, `by-paperId`) | `src/lib/indexedDb.ts` |
| `jee-cbt-mistakes` | 1 | `mistakes` (`by-updatedAt`), keyPath `id` | `src/lib/mistakesStore.ts` |

### Supabase tables read/written from `src/`

| Table | Client operation | Module |
| --- | --- | --- |
| `profiles` | `select`, `insert`, `update (email)` | `lib/supabase.ts` |
| `test_attempts` | `insert`, `select` (Pro only for writes) | `lib/supabase.ts` |
| `custom_tests` | `insert`, `select` (Pro only) | `lib/supabase.ts` |
| `mistake_entries` | `upsert` (`onConflict: user_id,id`, Pro only, fire-and-forget) | `lib/mistakesStore.ts` |
| `shift_benchmarks` | read/write from **server only** (`api/fetch-p99.js`); browser only caches the response | `lib/benchmarks.ts` + API |
| `pyq_difficulty_audits` | read/write from **server only** (`api/audit-difficulty.js`, public read policy); browser caches the locked result | `lib/difficulty.ts` + API |
| `billing_events` | **server only** (`api/pro-webhook.js` insert/delete); no client grants | API |
| `revision_notebooks` | **none** (schema only) | — |
| RPC `consume_pdf_parse()` | `rpc` (atomic quota reserve) | `lib/supabase.ts` |

Ordering guarantee in code: attempts are persisted to `localStorage` **first**, then (Pro only) synced inside non-blocking `try/catch`; mistakes are written to IndexedDB first, then mirrored to Supabase for Pro.

---

## 4. Dead / duplicate / rule-violating files

### Dead code

1. **`src/components/landing/ArchwayHeroScene.tsx`** — dead. It exports `ArchwayHeroScene` and nothing imports it (`LandingPage` renders `TestAnalyseRepeatShowcase` instead). Per rules §1 it should be deleted in the task that touches the landing page.
2. **`react-katex` dependency** — declared in `package.json` with only `src/react-katex.d.ts` as a trace; no `import ... from "react-katex"` exists. Rendering is `katex.renderToString` inside `src/lib/tex.tsx`. Likely removable, but verify in a dedicated task (it is out of scope here).
3. **`revision_notebooks` table** — defined with full RLS + grants, but no client query exists in `src/`. The UI it is meant for is missing (see #3 below).
4. **`scripts/`** — empty directory. **`fix_json.cjs`** — one-off root script, unreferenced by any npm script.

### Duplicated data / helpers

5. **The same paper exists three times**: `public/papers/jee_main_2026_02apr_shift1.json` (served), `pyq data/jee_main_2026_02apr_shift1.json` (source), and `src/data/samplePyq.json` (bundled sample). Only the first two are the same paper; keep the served copy authoritative and never edit `pyq data/`.
6. **`readJsonBody()` + `HttpError` + CORS block are still duplicated** in `api/fetch-p99.js` and `api/parse-pdf.js`. `api/_lib/proWebhook.js` now exists, but only the billing webhook uses it.

### Missing route vs. `specs/steering/product.md`

7. Product slice **`04-mistakes-hub`** owns the `/mistakes` route (`src/routes/MistakesHub.tsx`) with summary metrics, five-axis filters, custom notebooks, paginated cards, lazy external solutions and the blind revision drill. The data layer is shared: `components/cbt/TestRunner.tsx` calls `saveMistakesFromAttempt` on submit, `AnalysisDashboard` calls `addToRevisionNotebook` (dynamic import), `ReattemptMode` calls `recordReattemptOutcome` / `addToRevisionNotebook`. Do not build a second data store.

### Deprecated model strings / legacy brand

8. **No deprecated Gemini model strings**: the only literal is `gemini-3.5-flash-lite` (as `process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"`) in `api/parse-pdf.js`, `api/fetch-p99.js`, `api/health.js`, `vite.config.ts`. No `1.5` / `2.0` / `2.5` literal anywhere.
9. **No leftover `"JEE CBT"` / `"JEE MAIN CBT"` / `"Twilight Mock Tests"` strings** in `src/`, `api/`, `index.html` or configs. The only occurrence is the prohibition itself at `specs/steering/product.md:4`. Exam-facing `"JEE Main"` copy is intentional (it names the exam, per the product guardrail).
10. **No logo/icon components**: no `BrandLogo`, `ArchLogo` or favicon; `index.html` has no `rel="icon"` (correct for the "no logo icon" rule).
11. Internal keys retain legacy `jee-cbt*` / `cbt_*` namespaces (`jee-theme`, `cbt_attempts_history`, `jee-cbt-mistakes`, `jee-cbt:*`). These are brand-neutral but legacy-coded — renaming them would drop every saved guest attempt/paper, so leave them unless a migration is explicitly specified.

### Rules violations found

12. **Unguarded division — fixed in slice 03:** `src/components/upload/DiagramCropper.tsx` now computes overlay percentages against `pageWidth` / `pageHeight` clamped with `Math.max(1, …)`, so a zero-width render cannot emit `NaN%`. Every other percent/accuracy site is guarded (`Math.max(1, …)` or a ternary), verified in `lib/analytics.ts`, `lib/scoring.ts`, `AnalysisDashboard.tsx`, `BentoCharts.tsx`, `ReattemptMode.tsx`, `UploadPdf.tsx`, `AccountQuotaCard.tsx`, `QuotaPaywallModal.tsx`.
13. **`q.id` / question ids are not rendered as visible labels**: ids appear only as React `key`s (`key={question.id}`, `key={option.id}`) and as option letters (`{option.id}` where `OptionId = "A" | "B" | "C" | "D"`), plus one anchor `id={`solution-${question.id}`}`. No `Q`-number is emitted from `q.id`.
14. **KaTeX `throwOnError: false`** is configured in exactly one place, `src/lib/tex.tsx` (the only `katex.renderToString` call site). No other KaTeX usage exists to configure.
15. **Not verified in this read-only pass** (do not claim them either way): the `?fresh=1` session wipe, deletion of `cbt_active_<testId>` on submit, and the equality `Positive Score − Marks Lost === Overall Score` at runtime.

---

## 5. Steering-doc location — resolved

The folder move is done: `specs/steering/` **no longer exists** and all four docs now live in **`.specs/steering/`** (`product.md`, `rules.md`, `tech.md`, `structure.md`), matching `knowledge.md`. Read `.specs/steering/` only.

Still open: `knowledge.md` says feature specs live in `.specs/<NN>-<feature-name>/`, but no such folder exists yet — the first feature spec creates it (three files: `requirements.md`, `design.md`, `tasks.md`).
