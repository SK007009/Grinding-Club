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
   - **Time Per Question Heatmap** displaying strictly integer `Q{questionNumber}` (`Q1`..`QN`, NEVER raw `q.id`) with `overflow-hidden` tiles; clicking any tile SHALL switch to `Solutions & Mistakes` focused on that question.

### REQ-5: Score Progression vs. 99%ile Line Graph & Live AI Cutoff Fetch
1. INSIDE the `Overview` tab, `ScoreTrendChart` SHALL plot chronological attempted papers comparing **Your Score** against each paper's **99%ile Benchmark** with:
   - Toggle between `Full Mocks (300)` (raw score) and `All Tests (%)` (normalized `0–100%` so shorter PDFs never distort 300-mark mocks).
   - Toggle between `Last 10` and `All` attempts.
   - Active-attempt highlight ring for the current `:attemptId` and click-to-navigate to `/analysis/:otherAttemptId`.
   - Single-attempt fallback rendering the plotted dot + dashed 99%ile target line + clear message instead of an empty chart.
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
1. IN `Clean Re-Attempt` (both inline tab and `/analysis/:attemptId/reattempt`), THE SYSTEM SHALL hide the user's previous answer, official answer key, and solution until the user submits a fresh answer or clicks Reveal.
2. AFTER checking a re-attempted question, THE SYSTEM SHALL show Original vs. New outcome, allow setting an Error Tag (`Conceptual Gap`, `Formula Forgotten`, `Silly Mistake`, `Time Pressure`, `Misread Question`), allow `"+ Add to Revision Notebook"`, and persist updates through `src/lib/attempts.ts` and `src/lib/mistakesStore.ts`.
3. INSIDE `Solutions & Mistakes`, THE SYSTEM SHALL support filtering (`All`, `Correct`, `Incorrect`, `Unattempted`, `Bookmarked` + Subject), render KaTeX safely (`throwOnError: false`), render Markdown tables, render BOTH question-level and option-level `diagramRef` images as `<img />` (never printing `[Diagram Option A]`), and never display raw `q.id`.

### REQ-9: Theme Fidelity & Brand Compliance
1. ALL Analysis and Re-Attempt views SHALL support both Twilight Horizon Dark Mode (`#0B121B`) and Sky-Blue Light Mode (`#EAF5FC`), display `"Grinder's Club"` with zero logo icons and zero legacy brand strings, and leave `.nta-exam-scope` untouched.

---

## Out of Scope for This Slice
- Building the standalone `/mistakes` page (`04-mistakes-hub`).
- Modifying `TestRunner.tsx` (`01-cbt-runner` is locked—only read its persisted output).
- Refactoring `/upload-pdf` (`03-pdf-to-cbt`).