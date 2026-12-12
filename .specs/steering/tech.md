# Tech Steering — Grinder's Club

Audited from the repository as of **2026-12-05** (read-only: no app, API, config or DB file was changed).
Everything below describes what is on disk **right now**, not what the older steering docs assumed.

**Task 0 update:** the Vitest harness was installed (§1) and `package.json` gained `test` / `test:watch`. No feature code was touched.

---

## 1. Runtime stack (exact versions from `package.json`)

### dependencies

| Package | Declared | Role in this repo |
| --- | --- | --- |
| `react` | `^18.3.1` | UI |
| `react-dom` | `^18.3.1` | UI |
| `react-router-dom` | `^6.30.6` | `BrowserRouter` route table in `src/App.tsx` |
| `@supabase/supabase-js` | `^2.45.4` | auth, profiles, attempts, `consume_pdf_parse()` RPC |
| `idb` | `^8.0.0` | IndexedDB wrappers (papers / attempts / mistakes) |
| `katex` | `^0.16.11` | LaTeX rendering via `src/lib/tex.tsx` |
| `react-katex` | `^3.0.1` | Declared, but **no import exists in `src/`**; only a hand-written ambient declaration `src/react-katex.d.ts` remains. Rendering goes through `katex.renderToString` in `src/lib/tex.tsx`. |
| `pdfjs-dist` | `^4.8.69` | Client-side PDF page rasterization (`src/lib/pdfRender.ts`) |

- **No chart library is installed** — no recharts / chart.js / d3 / victory / nivo. `src/components/analysis/BentoCharts.tsx` and `ScoreTrendChart.tsx` draw hand-authored inline SVG.
- **No PDF-writing or PDF-parsing library** on the server: PDFs are only rasterized in the browser; the API receives JPEG page images.

### devDependencies

| Package | Declared |
| --- | --- |
| `@testing-library/jest-dom` | `^6.9.1` |
| `@testing-library/react` | `^16.3.3` |
| `@types/katex` | `^0.16.7` |
| `@types/react` | `^18.3.12` |
| `@types/react-dom` | `^18.3.1` |
| `@vitejs/plugin-react` | `^4.3.3` |
| `autoprefixer` | `^10.4.20` |
| `jsdom` | `^31.0.1` |
| `postcss` | `^8.4.47` |
| `tailwindcss` | `^3.4.14` |
| `typescript` | `^5.6.3` |
| `vite` | `^5.4.10` |
| `vitest` | `^3.2.7` |

Tailwind is **v3** (`tailwind.config.js` + `postcss.config.js` with `tailwindcss`/`autoprefixer`), not v4.

### Testing harness (installed in Task 0)

| Package | Declared | Why this exact major |
| --- | --- | --- |
| `vitest` | `^3.2.7` | **Not 5.x**: Vitest 5 requires `vite` 6.4+/7/8, and this repo stays on Vite 5.4.x. Vitest 3 is the newest major that peers on Vite 5. |
| `jsdom` | `^31.0.1` | DOM environment for `environment: "jsdom"` |
| `@testing-library/react` | `^16.3.3` | ready for component tests; brings `@testing-library/dom ^10` as its own peer |
| `@testing-library/jest-dom` | `^6.9.1` | **Not 8.x**: jest-dom 8 peers on `vitest` 5. Version 6 is the one that works with Vitest 3. |

- `vitest.config.ts` (repo root): `environment: "jsdom"`, `include: ["src/**/*.test.{ts,tsx}", "api/**/*.test.js"]`, `restoreMocks: true`, and **`globals` deliberately OFF**. Tests import `describe` / `it` / `expect` from `"vitest"`, so `tsconfig.app.json` keeps `types: ["vite/client"]` and `npm run build` (`tsc -b`) stays clean without editing any tsconfig.
- Typechecking split: `tsconfig.app.json` includes `src`, so every `src/**/*.test.ts` **is** checked by `tsc -b`; `tsconfig.node.json` includes only `vite.config.ts`, so `vitest.config.ts` is **not** typechecked.
- Scripts: `test` = `vitest run`, `test:watch` = `vitest`.

### Pure helpers added by Slice `01-cbt-runner` (all in existing `src/lib/` modules)

| Helper | Module | Role |
| --- | --- | --- |
| `hydrateSession`, `parseFreshFlag`, `stripFreshFlag`, `bootExam`, `canTick`, `shouldAutoSubmit`, `flushActiveQuestion`, `shouldPersistSession`, `finalizeSession` | `src/lib/session.ts` | pure boot/`?fresh=1`/clock/persist/submit decisions |
| `ScoreSplit`, `splitScore`, `scoreIdentityHolds` | `src/lib/scoring.ts` | positive / lost / net split (REQ-6.2) |
| `IntervalMarkBucket`, `IntervalMarks`, `buildIntervalMarks`, `AttemptWriters`, `persistAttemptRecord` | `src/lib/attempts.ts` | per-window marks (REQ-7.2) and local-first + IndexedDB persistence (REQ-8.1); `AttemptRecord` now carries `intervalMarks` next to `intervalJourney` |
| `MIN_AUDIT_SOLUTION_COVERAGE`, `SolutionCoverage`, `checkAuditSolutionCoverage` | `src/lib/difficulty.ts` | the 80% non-empty-trimmed-solution gate that must pass before a permanent PYQ difficulty audit can run (REQ-13); external sidecar resolves by question id then question number |
| `HOSTED_SOLUTION_FILES`, `QuestionSolution`, `normalizeSolutionDiagramPath`, `normalizePaperSolutions`, `resolveQuestionSolution`, `loadPaperSolutions` | `src/lib/hostedPapers.ts` | optional external Solutions JSON (`/papers/solutions/<shift>.json`) with screenshot diagrams; lazy + cached, 404/network → `null`, inline `question.solution` fallback (REQ-8.3) |
| `clampP99`, `benchmarkFromPayload`, `benchmarkFromRow`, `normalizeCachedBenchmark` | `src/lib/benchmarks.ts` (also owns the verified `OFFICIAL_2026_SHIFT_MATRICES` tables behind `getOfficialShiftBenchmark` / `estimateShiftPercentile`) | 99%ile bounds (literal `[100, 280]` at 300 marks, proportional `0.33–0.94 × max` otherwise), payload/row validation and cache normalization (REQ-5.4); mirrored in `api/fetch-p99.js` |
| `parseAttemptHistory`, `findAttemptRecord`, `normalizeAttemptRecord` | `src/lib/attempts.ts` | one parse/validate/lookup path for stored attempts (REQ-1.1/1.4); legacy records without `intervalMarks` get six derived buckets and absent 99%ile fields become `null` |
| `paperMatchesTestId` | `src/lib/papers.ts` | route guard so a cached paper never renders under another `testId` |
| `globalQuestionNumbers` | `src/lib/sections.ts` | single global 1..N number per question id (REQ-4.7) |
| `DashboardTabId`, `DASHBOARD_TAB_IDS`, `parseTabId` | `src/lib/analytics.ts` | `?tab=` whitelist so an unknown tab falls back to Overview (REQ-3.3) |
| `scoreSplit`, `analysisScoreIdentityHolds`, `AnalysisSnapshot.scoreSplit` | `src/lib/analytics.ts` | earned-marks split reused from `scoring.ts` so `positiveScore - marksLost === netScore` (REQ-2.2) |
| `percentOrZero` | `src/lib/analytics.ts` | zero-safe percentages; an empty paper reports `0`, never `100` or `NaN` (REQ-2.3) |
| `formatTileDuration` | `src/lib/analytics.ts` | exact per-question duration for heatmap tiles and the gauge mini-tiles (`0s`, `42s`, `1m 15s`, `2m`), never flooring sub-minute times to `0m` (REQ-4.1) |
| `classifyTiming`, `timingRows`, `TimingRow`, `IDEAL_SECONDS`, `TIMING_CATEGORIES` | `src/lib/analytics.ts` | pure six-way timing classification (REQ-6.1): Chemistry ≤90s / Physics ≤120s / Mathematics ≤150s / default 120s, `<30s` rushed or smart skip, `>120s` overtime; `AnalysisSnapshot.timing` sums to `questions.length` |
| `intervalRows` | `src/lib/analytics.ts` | 30-minute rows merging `session.intervalStats` elapsed time with `attempt.intervalMarks` marks (`positiveScore`/`marksLost`/`netScore`), `answeredBucket` count fallback for legacy records (REQ-6.3) |
| `solutionBlocks`, `SolutionBlock` | `src/lib/analytics.ts` | splits a solution into prose + GFM tables; `|` inside `$...$` never splits a cell, malformed tables fall back to text (REQ-8.3) |
| `painfulSwing`, `PainfulSwing` | `src/lib/analytics.ts` | disjoint Easy-wrong / Easy-skip / High-Effort recovery totals, each `correctMark - marks` (+5 wrong, +4 skip) (REQ-7.2) |
| `Question.questionNumber?` | `src/types.ts` | authored global number (mapped from the hosted JSON in `src/lib/hostedPapers.ts`) |

- The runner now persists at most every 5 s (`shouldPersistSession`) plus forced saves on answer/navigation/mark/clear/`pagehide`/submit, flushes real wall-clock seconds (`flushActiveQuestion` + `takeClock()`), and writes attempts through `persistAttemptRecord` (local first, IndexedDB best-effort).
- Baseline suite: `src/lib/scoring.test.ts` — **11** tests pinning `+4 / -1 / 0`, the zero-attempt `0` score / `0` accuracy (no `NaN`), and `positiveScore - marksLost === totalScore` (now exposed as `splitScore` / `scoreIdentityHolds`).
- **Suite (all green): 26 files / 478 tests** — `src/lib/scoring.test.ts` (11), `src/lib/session.test.ts` (36), `src/lib/attempts.test.ts` (17), `src/lib/sections.test.ts` (4), `src/components/cbt/TestRunner.test.tsx` (19 component), `src/routes/TestRunner.test.tsx` (2 route), slice `02-analysis-dashboard`: `src/lib/analytics.test.ts` (35), `src/lib/benchmarks.test.ts` (17), `src/lib/difficulty.test.ts` (16; `isOfficialPyqPaper`, `normalizeAuditTags`, `mergeDifficultyMaps`, `checkAuditSolutionCoverage`, `fetchPyqDifficultyAudit`, `runPyqDifficultyAudit`), `src/lib/hostedPapers.test.ts` (14), `src/components/analysis/ScoreTrendChart.test.tsx` (10), `src/routes/AnalysisDashboard.test.tsx` (22 route; mocks `lib/attempts`, `lib/papers`, `lib/indexedDb`, `lib/supabase`, `lib/mistakesStore`, `lib/difficulty`, `lib/fullscreen`, `AuthContext`, `ThemeContext`, `lib/tex`, `SiteHeader`, `AccountQuotaCard`, `ScoreTrendChart`) and `src/routes/ReattemptMode.test.tsx` (5 route; mocks `lib/attempts` record lookup, `lib/papers`, `lib/indexedDb`, `lib/difficulty`, `lib/mistakesStore`, `lib/tex`, `SiteHeader`), slice `04-mistakes-hub`: `src/lib/mistakesStore.test.ts` (30; normalisers, merge/counters, filters, summary, notebook helpers/custom notebooks, pagination), `src/routes/MistakesHub.test.tsx` (20 route; mocks `lib/mistakesStore` writers, `lib/supabase`, `AuthContext`, `ThemeContext`, `PaywallProvider`, `lib/tex`), slice `07-auth-and-login`: `src/lib/supabase.test.ts` (50; error mapping, return paths, OAuth URL, display-name metadata, callback stripping, reset/update helpers, `ensureProfileRow`, `handle_new_user` fallback contract), `src/context/AuthContext.test.tsx` (12; hydration dedupe, token refresh, unsubscribe, unconfigured mode, sign-out `finally`, callback cleanup/auto-open, `PASSWORD_RECOVERY`, profile bootstrap, return-path capture, guest-data preservation), `src/components/auth/AuthModal.test.tsx` (12; reset/update/recovery modes, mapped errors, Google redirect + busy reset, callback banner, brand lock), `src/components/layout/SiteHeader.test.tsx` (3; one-time safe restore, same-path skip, guest/unsafe ignore) and `src/components/account/AccountQuotaCard.test.tsx` (3; name fallback, Twilight tokens, guest/logout wiring), plus slice `03-pdf-to-cbt`: `src/lib/pdfExtraction.test.ts` (55; intake/batch/JSON/answer-key/normalisation/warnings/config/provenance/pointer/IndexedDB reconstruction, `MAX_EXTRACT_PAGES === 30`, printed answers/solutions and tail-key merge) and `src/routes/UploadPdf.test.tsx` (15 route; mocks `lib/pdfRender`, `lib/indexedDb`, `lib/localPapers`, `lib/supabase`, `AuthContext`, `ThemeContext`, `PaywallProvider`, `lib/tex`; stubs `fetch`).
- **Slice 08 payments + Pro contracts:** `src/lib/supabase.ts` also exports the four-tier helpers `resolveEffectiveTier`, `trialDaysRemaining`, `canUseCloudSync`, `canUsePdfToCbt`, `getCheckoutUrlForTier` (Pro / Pro Plus / Ultra env URLs), `quotaRemaining`, `quotaFromApiPayload`, `buildCheckoutUrl`, `readCheckoutReturn`, and `PaywallReason` is `"pdf_limit" | "cloud_sync" | "pricing"`. Custom notebooks mirror into `public.revision_notebooks` through `syncRevisionNotebooks` / `deleteRevisionNotebookFromCloud`: local write first, cloud only when `canUseCloudSync` allows it, errors swallowed, and a downgrade never deletes local data. `QuotaPaywallModal` is a full-viewport Early Bird pricing page: centered hero with a reason pill and a 14-day trial note, a hairline divider, and four tall cards (`grid-cols-1 sm:grid-cols-2 xl:grid-cols-4`) that sit on the canvas with hairline borders (Pro Plus highlighted by default, Ultra for `pdf_limit` / Pro Plus users). Pro, Pro Plus and Ultra show an `Early Bird Offer` badge and a slashed regular price (`₹299` / `₹499` / `₹799`) beside `₹0` / `₹99` / `₹149`; CTAs are `Upgrade to Pro`, `Upgrade to Pro Plus` and `Upgrade to Ultra`, disabled as `Current plan` for the active tier. It gates guests through `onRequireAuth`, validates checkout URLs and handles popup blocking; `PaywallProvider` refreshes the profile once on `?upgraded=1` and cleans only checkout query keys. `src/main.tsx` is `ThemeProvider → AuthProvider → PaywallProvider → App`. `SiteHeader`/`AccountQuotaCard` use the shared tier helpers, and `UploadPdf` uses `quotaFromApiPayload`/`quotaRemaining`. The provider-agnostic webhook is `POST /api/pro-webhook` with `X-Pro-Signature: sha256=<hex>` + `X-Pro-Timestamp` (±300 s, `PRO_WEBHOOK_TOLERANCE_SECONDS`), idempotent in `public.billing_events`; a failed or zero-row `profiles.plan_tier` update deletes that event row and returns 503. Quota caps are `GUEST_PDF_PARSE_LIMIT = 3`, `PRO_PDF_PARSE_LIMIT = 10`, `PRO_PLUS_PDF_PARSE_LIMIT = 30`, `PRO_TRIAL_DAYS = 14`; Ultra stays uncapped, and `canUsePdfToCbt` is true for every non-Starter tier. Slice 8 tests: `src/lib/supabase.test.ts` (50), `QuotaPaywallModal.test.tsx` (18), `PaywallProvider.test.tsx` (7), `AccountQuotaCard.test.tsx` (11), `SiteHeader.test.tsx` (8), `UploadPdf.test.tsx` (23), `api/_lib/proWebhook.test.js` (15) and `api/pro-webhook.test.js` (9).
- **Slice 03 contracts:** PDF intake is validated (`validatePdfFile`), batches respect `MAX_BATCH_BASE64 = 3_500_000`, and the model response goes through `parseExtractionJson` → `normalizeExtraction`. `MAX_EXTRACT_PAGES = 30` (client) and `MAX_PAGES = 30` (`api/parse-pdf.js`) let one extraction cover a full 75-question paper while requests stay 2 pages / ≤ 3.5 MB base64. `src/lib/pdfRender.ts` loads the pdf.js worker through Vite's `?worker` import and creates one `PdfWorker` per `renderPdfToJpeg` call (`GlobalWorkerOptions.workerPort`), destroying the document and terminating the port in `finally`; `PasswordException` maps to a friendly encrypted-PDF message. Answer keys are type-aware (`normalizeAnswerKeyAnswer`); the model may return only what a page prints (`sourceNumber`, `correctOption`, `solution`) and never solves or guesses. Tail/standalone Answer-Key pages return an `answerKey` map that the client merges through `mergeExtractedAnswerKeys` (sourceNumber first, then the sequential draft number, never overwriting an inline answer). `DraftEditor` renders a live KaTeX preview for any MCQ option containing `$` or `\`.
- **Slice 04 contracts (Batch 4A):** `src/lib/mistakesStore.ts` exports `normalizeMistakeEntry`/`normalizeMistakeEntries` (legacy rows default `questionNumber` to `1`; `MistakeEntry.questionNumber` stays optional so locked mocks compile), `mergeMistakeEntry`, reattempt counters, `ERROR_TAGS`, `MistakeFilters`/`EMPTY_MISTAKE_FILTERS`/`hasActiveMistakeFilters`/`mistakeSearchText`/`filterMistakes`, `mistakeSummary`, `hasNotebook`/`toggleNotebookMembership`/`notebookCounts`, `deleteMistake`/`removeNotebookMembership`, localStorage custom notebooks under `gc_custom_notebooks_v1` (`listNotebooks`/`createCustomNotebook`/`deleteCustomNotebook`, default `"revision"` undeletable), and `paginateMistakes` (`MISTAKE_PAGE_SIZE = 12`). `listMistakes`/`getMistake` degrade to `[]`/`undefined` when storage fails. **Batch 4B:** `src/routes/MistakesHub.tsx` mounts at `/mistakes` (nav label `MISTAKES`), renders the zero-safe summary and two empty states, filters on all five axes plus custom notebooks (`gc_custom_notebooks_v1`), and routes card tag/note/mastery/notebook/delete edits through `updateMistake`/`deleteMistake` with non-blocking `syncMistakeEntries`; `listMistakes` rejection falls back to an empty workspace. `AnalysisDashboard` seeds `questionSnapshot.questionNumber`/`solution` when adding to the Revision Notebook. **Batch 4C:** cards render prompts/options through `MathText`, diagrams and solution images in `bg-white` figures inside `twilight-*` shells, and a `Show Solution` toggle lazily calls `loadPaperSolutions(testId)` once (null → inline `questionSnapshot.solution`) resolved by `resolveQuestionSolution` and rendered via `solutionBlocks`. `Revise filtered set` / per-card `Revise` open an inline blind panel with a strict pre-reveal gate, `isCorrectAnswer` scoring, `recordReattemptOutcome` persistence and a completion state. The card list is paginated with `paginateMistakes` (`MISTAKE_PAGE_SIZE = 12`), reset on filter change and clamped after deletes; `Revise` still queues the full filtered set.
- **Slice 07 auth contracts (Batches 7A–7B):** `src/lib/supabase.ts` exports `AUTH_RETURN_PATH_KEY`, `mapAuthErrorMessage`, `sanitizeAuthReturnPath`, `buildOAuthRedirectUrl`, `resolveDisplayNameFromMetadata`, `stripAuthCallbackParams`, `readOAuthCallbackError`, `requestPasswordReset`, `updatePassword`, `insertMinimalProfile`, `ProfileBootstrapGateway` and `ensureProfileRow` (minimal `{id,email}` insert only, `23505` race tolerant, retrieval errors never insert). `AuthContext` dedupes the profile read per user, clears session/profile in `finally`, strips OAuth callback params after hydration, auto-opens a modal banner for callback errors and opens `update-password` mode on `PASSWORD_RECOVERY`. `AuthModal` supports `signin | signup | reset | update-password`, maps every provider error to curated copy, always resets `busy` in `finally` (Google included), and builds the OAuth redirect from `AUTH_RETURN_PATH_KEY` or the current path. `openAuthModal` captures the sanitized current path; `SiteHeader` clears the key and restores it once with `navigate(..., { replace: true })`, skipping same-path navigation. `handle_new_user()` falls back `full_name` → `name` → email local-part. `AccountQuotaCard` uses Twilight tokens and the email local-part name fallback.
- `api/parse-pdf.js` cascades its ordered Gemini model chain (`gemini-3.5-flash-lite` → `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.1-flash-lite`) and then Groq `meta-llama/llama-4-scout-17b-16e-instruct`; retryable `429/500/502/503/504`/timeouts advance the chain, non-transient `4xx` fail fast, and `pdf_parses_used` increments only after a successful `isFinalBatch` request (`429 rate_limited` / `502 upstream_timeout` / `503 model_overloaded` otherwise). `api/parse-pdf.js` is stateless-atomic: only `isFinalBatch: true` increments `pdf_parses_used`, a blank tail with `hasPriorQuestions` returns `200 { questions: [] }`, and 429/timeouts map to `429 rate_limited` / `502 upstream_timeout`. Custom papers persist `source: "custom"`, duration, marking and questions in IndexedDB; `localStorage` holds only `{ paperId, title, questionCount }`, and `loadPaperById` falls back to `getPaper(id)` when that pointer is the only local entry.
- Because `globals` are OFF, component/route tests call `cleanup()` in `afterEach`; renderer tests also call `localStorage.clear()` in `beforeEach`, otherwise a stored `cbt_active_*` resume slot changes the boot path. `src/components/cbt/TestRunner.test.tsx` mocks `lib/attempts`, `lib/supabase`, `lib/indexedDb`, `lib/mistakesStore`, `lib/fullscreen`, `lib/tex` and `AuthContext`; `src/routes/TestRunner.test.tsx` mocks `lib/papers` (including a mirror of `paperMatchesTestId`) and `CbtTestRunner`.
- Install noise that is safe to ignore: npm reports 9 vulnerabilities in the pre-existing tree and asks to approve install scripts for `esbuild@0.21.5` and `canvas@3.2.3` (pulled by jsdom). Tests pass without approving them.

---

## 2. npm scripts (exact, current)

| Script | Command |
| --- | --- |
| `dev` | `vite` |
| `build` | `tsc -b && vite build` |
| `preview` | `vite preview` |
| `start` | `node server.js` |
| `typecheck` | `tsc --noEmit` |
| `test` | `vitest run` |
| `test:watch` | `vitest` |

No `lint` and no `format` script exists.

---

## 3. `vite.config.ts` (dev middleware + env bridge)

- **Plugins:** `react()` and a locally defined `apiDevMiddleware()` plugin (no other plugins).
- `apiDevMiddleware()` serves **four** handlers in dev:

  | Dev URL | Handler file |
  | --- | --- |
  | `/api/parse-pdf` | `api/parse-pdf.js` |
  | `/api/fetch-p99` | `api/fetch-p99.js` |
  | `/api/audit-difficulty` | `api/audit-difficulty.js` |
  | `/api/pro-webhook` | `api/pro-webhook.js` |

  `/api/health` is **not** mapped, so it is unavailable under `npm run dev` (dev-only gap; it works on Vercel).
- It patches `res.status()` / `res.json()` onto Node's response to imitate Vercel, imports the handler with a cache-busted `pathToFileURL(...)` dynamic import, and answers `500 {"error":"Unexpected API error."}` if the handler throws.
- `bridgeServerEnv(mode)` calls `loadEnv(mode, process.cwd(), "")` and copies these keys into `process.env` **only when not already set**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VISION_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_VISION_MODEL`, `PRO_WEBHOOK_SECRET`, `PRO_WEBHOOK_TOLERANCE_SECONDS`. It also defaults `process.env.GEMINI_MODEL` to `gemini-3.5-flash-lite`.
- `server`: fixed `host: "127.0.0.1"`, `port: 5173`. `build`: `outDir: "dist"`, `sourcemap: false`.

---

## 4. Vercel config (`vercel.json`)

- `framework: "vite"`, `buildCommand: "npm run build"`, `outputDirectory: "dist"`.
- `functions: { "api/*.js": { "maxDuration": 60 } }` — the 60 s budget covers all three handlers (two sequential Groq vision calls already budget for it).
- `rewrites`: `/((?!api/|papers/|diagrams/|assets/).*)` → `/index.html`. So `/api/*` hits functions, `/papers/`, `/diagrams/`, `/assets/` are served statically, everything else is the SPA.

`server.js` (`npm start`) is a **separate** static file server for `dist` (`PORT` or `3000`, binds `0.0.0.0`, MIME map, SPA fallback, path-traversal guard). It does **not** execute `/api/*` handlers, so it is not a Vercel substitute.

---

## 5. API inventory — `/api/*.js`

All are Vercel-style `export default async function handler(req, res)` with no framework and no router. `readJsonBody()`, `HttpError` and the CORS preflight block remain duplicated in `fetch-p99.js`, `parse-pdf.js` and `audit-difficulty.js`; the payment webhook uses the shared `api/_lib/proWebhook.js` helper.

### `api/health.js` — GET /api/health

| Item | Value |
| --- | --- |
| Methods | `GET` → 200, `OPTIONS` → 204, anything else → 405 (`Allow: GET, OPTIONS`) |
| Auth | none |
| Payload | none |
| Env read | `SUPABASE_URL` ∥ `VITE_SUPABASE_URL`, `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY` — reported as booleans only, never values |
| Headers | `Cache-Control: no-store` |

### `api/fetch-p99.js` — POST /api/fetch-p99

| Item | Value |
| --- | --- |
| Methods | `POST` → 200, `OPTIONS` → 204, else 405 (`Allow: POST, OPTIONS`) |
| Auth | **none** (no bearer token) |
| Request body | `{ shiftKey: string (≤200 chars), paperTitle: string, maxScore?: number, forceRefresh?: boolean }` — 400 when `shiftKey`/`paperTitle` missing |
| Response | `{ p99Score, p95Score, p90Score, sourceTitle, sourceUrl, isEstimated, cached }` |
| Env read | `GEMINI_API_KEY` (required, else 503), `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `SUPABASE_URL` ∥ `VITE_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (optional `shift_benchmarks` cache) |
| Upstream | Gemini `v1beta/models/{model}:generateContent` with `tools: [{ google_search: {} }]`, `temperature: 0.1`, `maxOutputTokens: 1024`, 45 s `AbortSignal.timeout` |
| Fallback | `Math.round(maxScore * 0.63)` estimate when the title is not a dated official shift; cached row served first unless `forceRefresh` |
| Errors | 400, 405, 502 (upstream), 503 (no key) |
| `config` | `bodyParser.sizeLimit: "1mb"` |

### `api/audit-difficulty.js` — GET/POST /api/audit-difficulty

| Item | Value |
| --- | --- |
| Methods | `GET`/`POST` → 200, `OPTIONS` → 204, else 405 (`Allow: GET, POST, OPTIONS`) |
| Auth | none; writes use the server `service_role` key, never the browser |
| `GET` query | `?paperId=<id>` — 400 when missing; returns `{ locked: true, paperId, tags, auditedAt }` or `{ locked: false, paperId, tags: null }` |
| `POST` body | `{ paperId, isPyq: true, questions: [{ id, questionNumber?, subject, type, prompt, solution? }] }` — 400 for a non-PYQ, missing `paperId`, empty/duplicate ids, or >400 questions |
| Response | `{ locked: true, alreadyAudited, paperId, tags, auditedAt }`; an existing audit returns `alreadyAudited: true` without calling Gemini |
| Env read | `GEMINI_API_KEY` (503 when unset), `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `SUPABASE_URL` ∥ `VITE_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (503 when unset) |
| Upstream | Gemini `generateContent` with `responseMimeType: "application/json"`, `temperature: 0.1`, `maxOutputTokens: 8192`, 60 s timeout, at most 25 questions per call |
| Rubric | 4 factors (concept count, solution length, solution depth, calculation length) → `Easy` / `Medium` / `Hard` |
| Solutions gate | Fewer than 80% non-empty trimmed solutions → **422** `{ error, coveredCount, totalCount }` before Gemini and before any write (checked after the idempotent read) |
| Atomicity | Any failed batch or missing/invalid question id → 502 and **no write**; the single insert uses `ignoreDuplicates` so a concurrent audit is never overwritten |
| Storage | Supabase `pyq_difficulty_audits` (`paper_id` PK, `tags_json`, `audited_at`) |
| Errors | 400, 405, 422 (solution coverage), 500, 502, 503 |
| `config` | `bodyParser.sizeLimit: "4mb"` |

### `api/pro-webhook.js` — POST /api/pro-webhook

| Item | Value |
| --- | --- |
| Methods | `POST` → 200, `OPTIONS` → 204, else 405 |
| Auth | HMAC-SHA256 `X-Pro-Signature: sha256=<64 hex>` over the raw body plus `X-Pro-Timestamp` (unix seconds, ±`PRO_WEBHOOK_TOLERANCE_SECONDS`, default 300) |
| Request body | Raw JSON event. `id`/`event_id`, `type`/`event_type`, and `client_reference_id` or `data.user_id` (UUID) are required; upgrade = `order_created`, `order_paid`, `subscription_created`, `subscription_updated` with `paid`/`active`; downgrade = `subscription_cancelled`, `subscription_expired`, `order_refunded` |
| Idempotency | Inserts into server-only `public.billing_events` (`event_id` PK). Duplicate → `200 { received: true, duplicate: true }` without touching `profiles` |
| Plan update | `profiles.plan_tier` only (`pro`/`free`), never `pdf_parses_used`/`pdf_parse_limit`; `.select("id")` must affect one row. Failure/zero rows → delete the event row and return 503 so the provider retry is processed |
| Env | `PRO_WEBHOOK_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (any missing → 503), optional `PRO_WEBHOOK_TOLERANCE_SECONDS` |
| Limits | Raw body capped at 32 KB; `config.api.bodyParser: false` |
| Errors | 400 (bad JSON/event), 401 (signature), 405, 413, 503 — generic messages only, no secret/provider payload echoed |

### `api/parse-pdf.js` — POST /api/parse-pdf

| Item | Value |
| --- | --- |
| Methods | `POST` → 200, `OPTIONS` → 204, else 405 |
| Auth | **required**: `Authorization: Bearer <supabase access token>` → 401 if missing/invalid (`admin.auth.getUser`); 503 if `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` are unset |
| Request body | `{ images: [{ page: number, data: string /* base64 JPEG */ }], isFirstBatch?: boolean (default `true`), fileName?: string }` |
| Limits | `MAX_PAGES = 30`; `MAX_TOTAL_BASE64 = 4_000_000`; images must be base64 JPEG (`0xFF 0xD8`) else 415 |
| Response | `{ questions, meta: { pages, provider, model, batches, extractedCount, isFirstBatch }, quota: { used, limit, tier } }` |
| Env read | `SUPABASE_URL` ∥ `VITE_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VISION_PROVIDER` (`gemini` default, `groq`), `GEMINI_API_KEY`, `GEMINI_MODEL`, optional `GEMINI_FALLBACK_MODELS`, `GROQ_API_KEY`, `GROQ_VISION_MODEL` (default `meta-llama/llama-4-scout-17b-16e-instruct`). Gemini chain: `gemini-3.5-flash-lite` → `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.1-flash-lite` → Groq fallback; retryable `404/429/500/502/503/504`/timeout cascade, non-transient `4xx` (e.g. `400`) fail fast |
| Batching | Gemini: 3 pages per call; Groq: 1 page per call. Timeouts: 18 s per Gemini attempt, 15 s Groq |
| Quota | 402 + `code: "pdf_limit"` when `isFirstBatch` and a Free profile is at `pdf_parse_limit`; `profiles.pdf_parses_used` is incremented **only** when `isFirstBatch !== false` |
| Errors | 400, 401, 402, 403, 405, 413, 415, 422 (no questions), 500, 502, 503 |
| `config` | `bodyParser.sizeLimit: "8mb"` |

The vision model can never set an answer key: `normaliseQuestions()` forces `correctOption: null` on every question.

### Gemini model strings currently in code

`gemini-3.5-flash-lite` is the primary/default in **`api/parse-pdf.js`, `api/fetch-p99.js`, `api/health.js` and `vite.config.ts`**. `api/parse-pdf.js` additionally owns the default vision fallback chain `gemini-3.5-flash-lite` → `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.1-flash-lite`, then Groq `meta-llama/llama-4-scout-17b-16e-instruct` (`GROQ_VISION_MODEL` overrides it). No `gemini-1.5-*`, `gemini-2.0-*` or `gemini-2.5-*` string exists anywhere (the only mention of those legacy names is the prohibition in `specs/steering/rules.md`).

---

## 6. Environment variables (`.env.example`)

Never read `.env` itself; it exists locally and is gitignored (`/.env*`, `!/.env.example`).

**Frontend (`VITE_*`, browser-safe):**

| Variable | Notes |
| --- | --- |
| `VITE_SUPABASE_URL` | public project URL |
| `VITE_SUPABASE_ANON_KEY` | public anon key (RLS protects every table) |
| `VITE_PYQ_CDN_BASE` | *optional*; read in `src/lib/pyq.ts` as `CDN_BASE` and declared in `src/vite-env.d.ts` / `src/types.ts` |
| `VITE_PRO_CHECKOUT_URL` | *optional*; Pro checkout page opened by the paywall |

**Server-only (never `VITE_`-prefixed):**
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VISION_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_VISION_MODEL`, `PRO_WEBHOOK_SECRET`, `PRO_WEBHOOK_TOLERANCE_SECONDS` (default 300).

The two stray `[TEMPLATE]` lines were removed in Task 8.5.

---

## 7. Supabase schema (`supabase/schema.sql`)

Single multi-tenant project. Tenancy is isolated by RLS on `auth.uid()`, **never** by per-user projects. Every table has `ENABLE ROW LEVEL SECURITY`, including server-only `billing_events`.

| Table | Columns (abridged) |
| --- | --- |
| `profiles` | `id` → `auth.users`, `email`, `full_name`, `plan_tier` (`free`\|`pro`), `pdf_parses_used`, `pdf_parse_limit` (default 3), `created_at` |
| `test_attempts` | `id`, `user_id`, `test_source` (`pyq`\|`custom_pdf`), `test_title`, `score`, `max_score`, `accuracy` (0–100), `responses_json` (array **or** object), `created_at`; index `(user_id, created_at desc)` |
| `custom_tests` | `id`, `user_id`, `title`, `questions_json` (array), `created_at` |
| `mistake_entries` | PK `(user_id, id)`; `question_id`, `test_id`, `test_title`, `subject`, `chapter`, `difficulty`, `question_snapshot` (object), `wrong_count ≥ 1`, `last_status`, `error_tag`, `mastery_status`, `notebook_ids text[]`, `personal_note`, `updated_at` |
| `revision_notebooks` | `id`, `user_id`, `name`, `subject`, `created_at`, `updated_at` |
| `shift_benchmarks` | PK `shift_key`, `paper_title`, `p99_score`, `p95_score`, `p90_score`, `source_title`, `source_url`, `is_estimated`, `updated_at` |
| `pyq_difficulty_audits` | PK `paper_id`, `tags_json` (id → `Easy`/`Medium`/`Hard`), `audited_at`; created by `supabase/migrations/20261207_pyq_difficulty_audits.sql`, server-written, public read |
| `billing_events` | server-only idempotency log: `event_id text PK`, `provider`, `event_type`, `payload_hash`, `received_at`; RLS on, no client grants and no policies |

**Functions / triggers**

- `public.handle_new_user()` — `SECURITY DEFINER`, `AFTER INSERT ON auth.users`; creates a Free profile with `pdf_parse_limit = 3`.
- `public.protect_profile_billing_columns()` + trigger `trg_profiles_protect_billing` — `BEFORE INSERT OR UPDATE`; deliberately `SECURITY INVOKER` so `current_user` reflects the real caller; clients cannot change `plan_tier`, `pdf_parse_limit` or `pdf_parses_used` (raises `42501`).
- `public.consume_pdf_parse()` — `SECURITY DEFINER` RPC, `SELECT ... FOR UPDATE`, returns `(allowed, used, max_allowed)`; Free users stop at the limit, Pro is uncapped.

**RLS policies**

| Table | Policies |
| --- | --- |
| `profiles` | `select`/`insert`/`update` self (`auth.uid() = id`) |
| `test_attempts` | `select`/`insert`/`update` own (`auth.uid() = user_id`); no delete |
| `custom_tests` | `select`/`insert`/`update` own; no delete |
| `mistake_entries` | `select`/`insert`/`update`/`delete` own |
| `revision_notebooks` | `select`/`insert`/`update`/`delete` own |
| `shift_benchmarks` | `select` to `anon, authenticated` with `using (true)` (public read; writes are server/`service_role` only) |
| `pyq_difficulty_audits` | `select` to `anon, authenticated` with `using (true)`; no client write grants (server/`service_role` only) |
| `billing_events` | no policies; `anon` and `authenticated` are fully revoked (server/`service_role` only) |

**Grants (column-level hardening):** all `anon` access revoked; `profiles` = `select` + `insert (id, email)` + `update (email)`; explicit `revoke update` on `plan_tier` / `pdf_parse_limit` / `pdf_parses_used`; `test_attempts` & `custom_tests` = `select, insert, update` (no delete); `mistake_entries` & `revision_notebooks` = `select, insert, update, delete`; `shift_benchmarks` = `select` only; `execute` on `consume_pdf_parse()` for `authenticated` only; trigger functions revoked from `public, anon, authenticated`.

**Client usage (`src/lib/supabase.ts`):** `profiles` select + insert + update(email); RPC `consume_pdf_parse`; `test_attempts` insert/select; `custom_tests` insert/select; `billing_events` is server-only (never queried by `src/`); `mistake_entries` upsert (`onConflict: "user_id,id"`). **No client query for `revision_notebooks` exists in `src/`** — it is schema-only today.
`createClient()` is called **without** a KaTeX-style `throwOnError` option (supabase-js has none); the only `throwOnError: false` in the codebase is the KaTeX config in `src/lib/tex.tsx`.
