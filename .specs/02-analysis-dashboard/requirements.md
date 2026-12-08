# Requirements — `02-analysis-dashboard` (Analysis Dashboard & Clean Re-Attempt)

## Goal
Lock down deterministic Bento analytics, wire Slice 1's `splitScore` and `intervalMarks` telemetry into the UI, verify live AI 99%ile shift-cutoff fetching/caching, unify attempt storage reads across Analysis and Re-Attempt Mode, and prevent rendering regressions across both Dark and Light themes under Vitest coverage.

---

## Acceptance Criteria (EARS)

### REQ-1: Deterministic Attempt Hydration & Storage Consistency
1. WHEN `/analysis/:attemptId` or `/analysis/:attemptId/reattempt` mounts, THE SYSTEM SHALL load the attempt strictly from persisted storage via `src/lib/attempts.ts` (never reading `cbt_attempts_history` directly in route components and never depending on `location.state`).
2. IF `:attemptId` does not match any stored attempt, THEN THE SYSTEM SHALL render a clean recovery state linking back to `/pyqs` and `/analytics` without crashing.
3. WHEN `/test/:testId/analysis` is visited, THE SYSTEM SHALL redirect to `/analysis/:latestAttemptId` for that `testId` if one exists, or fall back to `/test/:testId`.
4. WHEN an older saved attempt lacks Slice 1's `intervalMarks` or `p99Score` fields, THE SYSTEM SHALL derive safe fallbacks dynamically without throwing or rendering blank charts.

### REQ-2: Bento KPI Summary & Math Invariants
1. THE SYSTEM SHALL render a 2-tier Bento KPI header above the tab bar:
   - **Tier 1 (2 larger highlighted gradient Hero cards):** `TOTAL SCORE` (with inline subject score pills ONLY for subjects present in that paper, plus `Positive: +X | Lost: -Y`) and `EST. PERCENTILE` (with a working `"View >"` modal trigger).
   - **Tier 2 (5 distinct color-coded stat cards):** `CORRECT`, `WRONG`, `SKIPPED`, `ACCURACY`, and `TIME TAKEN`.
2. THE SYSTEM SHALL compute `positiveScore`, `marksLost`, and `netScore` using the shared pure helper `splitScore` (or equivalent verified formula from `src/lib/scoring.ts`) so `positiveScore - marksLost === netScore` holds identically across all PYQs and custom PDFs.
3. IF `attempted === 0` OR `totalTimeSec === 0` OR `totalQuestions === 0`, THEN every percentage, accuracy, average time, and marks-per-minute value SHALL safely compute to `0` / `0.00%` (never `NaN` or `Infinity`).

### REQ-3: Floating Pill Tab Navigation & URL Sync
1. DIRECTLY below the Bento KPI grid, THE SYSTEM SHALL render a horizontal floating pill tab switcher with 5 tabs: `Overview`, `Section & Difficulty`, `Time Analysis`, `Clean Re-Attempt` (with live wrong + unattempted badge count), and `Solutions & Mistakes`.
2. WHEN a user selects a tab, THE SYSTEM SHALL render ONLY that tab's panel and synchronize the active tab with the `?tab=` URL query parameter so browser refresh preserves the selected tab.
3. IF `?tab=` contains an invalid or missing value, THEN THE SYSTEM SHALL default cleanly to `Overview`.

### REQ-4: Overview Charts & Heatmap Fidelity
1. INSIDE the `Overview` tab, THE SYSTEM SHALL render:
   - **Section Performance Grouped Bar Chart** plotting `Correct`, `Incorrect`, and `Unattempted` with a working toggle between `All Present Sections` (hiding empty sections) and `By Subject (P / C / M)`.
   - **Segmented Radial Arc Gauge** with a working toggle between `Productive Time %` and `Overall Accuracy %`, paired with `Productive Time` and `Wasted Time` mini-tiles.
   - **Time Per Question Heatmap** displaying strictly integer `Q{questionNumber}` (`Q1`..`QN`, NEVER raw `q.id`) with `overflow-hidden` tiles; clicking any tile SHALL switch to `Solutions & Mistakes` focused on that question. Tiles SHALL be generously sized (~10 per row on desktop instead of 17 cramped cells), use larger readable typography for both the `Q{n}` label and the duration, and show the exact duration with seconds (`0s`, `42s`, `1m 15s`, `2m`) instead of flooring sub-minute times to `0m`.

### REQ-5: Score Progression vs. 99%ile Line Graph & Live AI Cutoff Fetch
1. INSIDE the `Overview` tab, `ScoreTrendChart` SHALL plot chronological attempted papers comparing **Your Score** against each paper's **99%ile Benchmark** with:
   - Toggle between `Full Mocks (300)` (raw score) and `All Tests (%)` (normalized `0–100%` so shorter PDFs never distort 300-mark mocks).
   - Toggle between `Last 10` and `All` attempts.
   - Active-attempt highlight ring for the current `:attemptId` and click-to-navigate to `/analysis/:otherAttemptId`.
   - Single-attempt fallback rendering the plotted dot + dashed 99%ile target line + clear message instead of an empty chart.
   - WHEN there are zero total attempts, THE SYSTEM SHALL render nothing for the card.
   - WHEN attempts exist but the active mode/range filter yields zero points (e.g. `Full Mocks (300)` with only custom 100-mark tests), THE SYSTEM SHALL keep the card container, title and both toggle pairs (`Full Mocks (300)`/`All Tests (%)`, `Last 10`/`All`) mounted and interactive, and SHOW a compact inline empty state (styled for both Twilight Dark and Sky-Blue Light) such as `No 300-mark full mocks attempted yet. Switch to All Tests (%) to view custom tests.` so the user can switch straight back without refreshing.
2. WHEN an official JEE Main shift attempt has no cached AI-verified 99%ile benchmark in `p99_benchmarks_v1`, THE SYSTEM SHALL call `POST /api/fetch-p99` in the background, cache the result locally, and update the chart's 99%ile line and tooltip source link without blocking page render.
3. WHEN an attempt is a non-official custom PDF OR `/api/fetch-p99` fails/returns unfound, THE SYSTEM SHALL gracefully fall back to `Math.round(maxScore * 0.63)` labeled `Estimated` without surfacing unhandled errors.
4. `api/fetch-p99.js` SHALL validate `p99` within realistic bounds (`100..280` for 300-mark papers), serve cached rows from Supabase `shift_benchmarks` before calling Gemini unless `forceRefresh === true`, and never expose server secrets.

### REQ-6: Time Analysis & Stamina Suite
1. INSIDE the `Time Analysis` tab, THE SYSTEM SHALL classify every question deterministically via pure helpers in `src/lib/analytics.ts` into:
   - `Perfectly Timed` (Correct within subject threshold: `<= 90s` Chem, `<= 120s` Phy, `<= 150s` Math, default `<= 120s`)
   - `Overtimed — Correct` (Correct above threshold)
   - `Overtimed — Wrong/Skipped` (`> 120s` with `0` or `-1` marks)
   - `Rushed Wrong` (Incorrect in `< 30s`)
   - `Smart Skip` (Unattempted in `< 30s`)
   - *(plus any remaining normal unattempted/wrong questions cleanly accounted for so category counts sum to `totalQuestions`)*
2. CLICKING any timing classification bar SHALL filter a linked question inspection list below the chart.
3. THE SYSTEM SHALL display **Quality of Time Spent** (`Correct %`, `Incorrect %`, `Unattempted %`, explicit `Unproductive Time = Incorrect % + Unattempted %`, and **Top 5 Time Sinks**), **Subject Time Split** (actual vs. recommended P/C/M minutes + Marks/Min), and **30-Minute Interval Time Journey** consuming `attempt.intervalMarks` (with fallback from `questionMetrics` for legacy attempts).

### REQ-7: Section & Difficulty Analysis + Painful Questions
1. INSIDE the `Section & Difficulty` tab, THE SYSTEM SHALL display an `Easy / Medium / Hard` breakdown table honoring per-question user overrides from `src/lib/difficulty.ts`.
2. THE SYSTEM SHALL surface **Painful Questions** (Easy Wrong `+5` swing, Easy Unattempted `+4` lost, and `> 120s` wrong/unattempted time sinks) with total recoverable marks and a `"Re-Attempt Painful Only"` CTA opening Clean Re-Attempt filtered to painful questions.

### REQ-8: Clean Re-Attempt Mode & Solutions / Mistakes Integration
1. IN `Clean Re-Attempt` (both inline tab and `/analysis/:attemptId/reattempt`), THE SYSTEM SHALL hide the user's previous answer, official answer key, and solution until the user submits a fresh answer or clicks Reveal. External Solutions JSON (text, key concept and screenshot diagrams) SHALL be kept behind the same blind gate: it MAY be prefetched lazily, but nothing from it SHALL render before `revealed === true`, so no solution text or diagram can leak the answer.
2. AFTER checking a re-attempted question, THE SYSTEM SHALL show Original vs. New outcome, allow setting an Error Tag (`Conceptual Gap`, `Formula Forgotten`, `Silly Mistake`, `Time Pressure`, `Misread Question`), allow `"+ Add to Revision Notebook"`, and persist updates through `src/lib/attempts.ts` and `src/lib/mistakesStore.ts`.
3. INSIDE `Solutions & Mistakes`, THE SYSTEM SHALL support filtering (`All`, `Correct`, `Incorrect`, `Unattempted`, `Bookmarked` + Subject), render KaTeX safely (`throwOnError: false`), render Markdown tables, render BOTH question-level and option-level `diagramRef` images as `<img />` (never printing `[Diagram Option A]`), and never display raw `q.id`.
   - Hosted PYQ papers MAY ship a separate Solutions JSON at `/papers/solutions/<shift>.json` with unpacked diagram screenshots inside `/diagrams/<shift>/`. THE SYSTEM SHALL lazy-load that file only on demand (when the Solutions tab opens, or after a Re-Attempt reveal) and SHALL NEVER bundle it into the CBT exam runner or write it into `cbt_attempts_history` in `localStorage`.
   - Each solution screenshot SHALL render as `<img src="/diagrams/…" loading="lazy" />` inside a light-backed frame so black-ink PDF diagrams stay legible in dark mode.
   - IF the Solutions JSON is missing or 404s (for example `samplePyq.json`, custom PDFs, or a shift without a solutions file yet), THEN THE SYSTEM SHALL fall back to inline `question.solution` with `solutionDiagrams: []`, with zero unhandled errors and no blocking of the dashboard render.

### REQ-9: Theme Fidelity & Brand Compliance
1. ALL Analysis and Re-Attempt views SHALL support both Twilight Horizon Dark Mode (`#0B121B`) and Sky-Blue Light Mode (`#EAF5FC`), display `"Grinder's Club"` with zero logo icons and zero legacy brand strings, and leave `.nta-exam-scope` untouched.

### REQ-10: Official 2026 Shift Matrix & Dashboard Reliability
1. THE SYSTEM SHALL ship verified, built-in JEE Main 2026 (January 10 shifts + April 8 shifts) percentile-vs-marks tables in `src/lib/benchmarks.ts` (`OFFICIAL_2026_PERCENTILE_BANDS`, `OFFICIAL_2026_SHIFT_MATRICES`) and SHALL resolve a known 2026 300-mark shift instantly (`getOfficialShiftBenchmark`) before any local cache or `/api/fetch-p99` call, for BOTH `ScoreTrendChart` and the shift-specific `Est. Percentile` hero/breakdown in `AnalysisDashboard.tsx` (`estimateShiftPercentile`, exact or linearly interpolated, monotonic across flat/inverted rows). Non-2026 and custom papers SHALL keep the existing `/api/fetch-p99` and `0.63 × maxScore` fallbacks, and the breakdown modal SHALL list the shift's 99.9 / 99.5 / 99 / 98 / 95 / 90 marks when available.
2. WITH exactly one attempt and a known benchmark, `ScoreTrendChart` SHALL render a full-width horizontal dashed 99%ile line with a `99%ile: <score>` label, the copy `"Only one attempt so far — the dashed line shows this paper's 99%ile cutoff. Take another test to see a trend."`, and legend items SHALL wrap (`flex-wrap`) so nothing clips at the right edge.
3. `+ Add to Revision Notebook` inside `Solutions & Mistakes` SHALL work for every question: when `getMistake` returns nothing, the store SHALL create the entry with `notebookIds: [DEFAULT_REVISION_NOTEBOOK]` and the seeded question snapshot; the button SHALL switch to `Added to Revision Notebook` immediately, persist across refresh, and hydrate from `getMistake` on mount.
4. `Question Timing Classification` SHALL render exactly ONE horizontal progress bar per category (scaled by that category's question count) beside its count/minutes summary, with no second stacked time-burned bar.

### REQ-11: Hero Polish, Two-Colour Gauge, Sub-Minute Durations & Pacing-Flag Removal
1. The Tier-1 hero cards (`TOTAL SCORE`, `EST. PERCENTILE`) SHALL use multi-stop gradient backgrounds readable in both themes, larger display typography (score/percentile digits, denominators, titles, pills, rank caption), and SHALL contain no trophy emoji (`🏆`) or icon badge.
2. The segmented horseshoe gauge SHALL use strictly two colours whenever data exists — Green (`#10B981`) for the filled productive/accurate ticks and Red (`#EF4444`) for the remaining wasted/inaccurate ticks — falling back to neutral grey ticks only when `totalSec === 0` (Time mode) or `attempted === 0` (Accuracy mode). Cyan/blue and green SHALL NOT mix on one arc.
3. The `Productive Time` / `Wasted Time` mini-tiles SHALL format durations exactly: `0s` for zero, `${sec}s` for 1–59 s, `${mins}m ${rem}s` for ≥ 60 s with a remainder, and `${mins}m` when the remainder is 0 — never `0m` when seconds are non-zero.
4. The `PACING FLAGS` banner/card SHALL be removed completely from the Time Analysis UI (`analysis.pacing.flags` may stay in the pure analytics output).

---

### REQ-12: One-Time AI PYQ Difficulty Audit + Permanent Lock
1. THE `Tag Questions` control SHALL render ONLY for official/hosted PYQ papers (identified by `isOfficialPyqPaper`), and SHALL be completely absent for custom uploaded PDF papers.
2. WHEN a student clicks `Tag Questions`, THE SYSTEM SHALL run a server-side Gemini audit scored on the 4-factor rubric (number of concepts used, length of solution, depth of solution, length of calculation involved), persist the result permanently in Supabase `pyq_difficulty_audits`, and freeze the control (`disabled`, `aria-disabled`, labeled `Tags Locked`) for that `paperId` across refreshes and sessions.
3. A partial or failed AI batch SHALL NOT write to the database and SHALL NOT lock the control; the paper locks ONLY when every question receives a valid `"Easy" | "Medium" | "Hard"` tag.
4. ONCE an audit is loaded from Supabase or freshly produced, the `Easy / Medium / Hard` table and the `Painful Questions` section SHALL recompute immediately from the frozen AI tags (per-question user overrides still win).
5. `GET /api/audit-difficulty?paperId=<id>` SHALL return `{ locked: true, paperId, tags, auditedAt }` for a stored audit or `{ locked: false, paperId, tags: null }` otherwise. `POST /api/audit-difficulty` SHALL reject non-PYQs (`isPyq !== true`), missing `paperId` and empty `questions` with HTTP `400`, return an existing audit idempotently (`200`, `alreadyAudited: true`) without calling Gemini, audit in batches of at most 25 questions, return HTTP `502` and write nothing when any batch or question id is invalid, and insert exactly once without overwriting a concurrent audit.
6. `supabase/migrations/20261207_pyq_difficulty_audits.sql` SHALL create `pyq_difficulty_audits` (`paper_id` primary key, `tags_json`, `audited_at`) with RLS enabled and a public read-only policy; only the server `service_role` writes it.

### REQ-13: Solutions Required Before a Permanent Difficulty Audit
1. A PYQ difficulty audit SHALL NOT run — and SHALL NOT lock the paper — unless at least **80%** (`MIN_AUDIT_SOLUTION_COVERAGE = 0.8`) of the paper's questions have non-empty trimmed `solution` text, resolved from the external solutions sidecar (`solutionsMap[q.id]` then `solutionsMap[String(q.questionNumber)]`) or the inline `question.solution`.
2. The `Tag Questions` control for an unlocked PYQ SHALL render exactly one of: `Checking solutions...` (disabled) while the sidecar loads, `Solutions Required to Tag` (disabled, with a `title` / helper note `Upload solutions first (<covered>/<total> available)`) when coverage is below 80%, or an active `Tag Questions` when coverage is sufficient. An audited paper SHALL keep showing `Tags Locked` (disabled) without needing a solutions fetch.
3. `api/audit-difficulty.js` SHALL enforce the same threshold on `POST` before calling Gemini or writing to Supabase, returning HTTP `422` with `{ error: "At least 80% of questions must include solutions before running a permanent difficulty audit.", coveredCount, totalCount }` when unmet.

---

## Out of Scope for This Slice
- Building the standalone `/mistakes` page (`04-mistakes-hub`).
- Modifying `TestRunner.tsx` (`01-cbt-runner` is locked—only read its persisted output).
- Refactoring `/upload-pdf` (`03-pdf-to-cbt`).