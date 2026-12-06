# Tasks — `02-analysis-dashboard`

**Rules for every task:** write the failing Vitest test FIRST, implement until it
passes, then verify `npx vitest run` **and** `npm run build` both exit 0. Mark
`[x]` only when both pass. One task at a time; stop for review between tasks.
No new application page, route, component or lib module — every fix edits the
file named in `.specs/02-analysis-dashboard/design.md` §4.

Harness: `vitest@^3.2.7`, jsdom, `@testing-library/react`, globals OFF.
Existing gate baseline: **6 files / 79 tests**, `npm run build` exit 0.
Batch 2A status: Tasks 2.1–2.3 are `[x]`.
Batch 2B status: Tasks 2.4–2.6 are `[x]`; the suite is now **9 files / 102 tests** (`src/lib/attempts.test.ts` 17, `src/lib/analytics.test.ts` 9, `src/routes/AnalysisDashboard.test.tsx` 4, `src/routes/ReattemptMode.test.tsx` 2).
Batch 2C status: Tasks 2.7–2.9 are `[x]`; the suite was **9 files / 117 tests**.
Batch 2D status: Tasks 2.10–2.12 are `[x]`; the suite is now **9 files / 130 tests** (`src/lib/analytics.test.ts` 29, `src/routes/AnalysisDashboard.test.tsx` 10, `src/routes/ReattemptMode.test.tsx` 4).

Task order follows the gap severity: storage consistency → math → URL →
pure timing → interval marks → painful → charts → benchmarks → steering.

---

## Task 2.1 — `?tab=` whitelist (`parseTabId`), no blank tab body — DONE

- [x] **Test first:** `src/lib/analytics.test.ts` — `parseTabId` returns each id in `DASHBOARD_TAB_IDS` unchanged and `"overview"` for `null`, `""`, `"nope"`, `"Overview"`, `"pacing "`. Also `src/routes/AnalysisDashboard.test.tsx` — `?tab=foo` renders the Overview panel content, never a blank body. Failing first: 3 failed / 1 passed (`parseTabId is not a function`, and the `?tab=foo` body rendered no panel).
- [x] **Implement:** add `DashboardTabId`, `DASHBOARD_TAB_IDS`, `parseTabId` to `src/lib/analytics.ts`; in `src/routes/AnalysisDashboard.tsx` replace the cast at `:95` with `parseTabId(searchParams.get("tab"))` and keep `TabId` as an alias so `TABS`/panels compile unchanged.
- [x] **Verify:** `npx vitest run` → **8 files / 83 passed**; `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Covers REQ-3.3 (G-3.3).

## Task 2.2 — `scoreSplit` wiring + score identity guard — DONE

- [x] **Test first:** `src/lib/analytics.test.ts` — `scoreSplit` on mixed marks gives `positive 8 / lost 2 / net 6` (and `5 / 2 / 3` for `[5, -2]`); `analysisScoreIdentityHolds` true for a built analysis, false when the score is tampered. `src/routes/AnalysisDashboard.test.tsx` — the hero renders `Positive: +4 | Lost: -1` from the split while the paper's marking is `+5/-2`. Failing first: 5 failed / 4 passed (`scoreSplit is not a function`, hero read `Positive: +5`).
- [x] **Implement:** `scoreSplit`/`analysisScoreIdentityHolds` in `src/lib/analytics.ts` (reusing `ScoreSplit` from `scoring.ts`, no duplicate formula); `AnalysisSnapshot` gains `scoreSplit`; `src/routes/AnalysisDashboard.tsx:251-254` renders from `analysis.scoreSplit` and shows a discreet `Score check mismatch` pill when the identity fails.
- [x] **Verify:** `npx vitest run` → **8 files / 88 passed**; `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Covers REQ-2.2 (G-2.2).

## Task 2.3 — Zero-division audit (`percentOrZero`) with no `NaN` — DONE

- [x] **Test first:** `src/lib/analytics.test.ts` — `percentOrZero(3, 0) === 0`, `percentOrZero(0, 0) === 0`, `percentOrZero(5, -2) === 0`, `percentOrZero(1, 3) === 33.3`; `buildAnalysis` on a zero-question attempt yields `accuracy 0` and `time.productivePct/negativePct/zeroPct/unproductivePct === 0` and contains no `NaN`/`Infinity`. Failing first: 3 failed / 6 passed — `percentOrZero is not a function`, and the empty paper reported **`zeroPct 100`** (real bug: the `totalSec` clamp made all 1 s "zero return").
- [x] **Implement:** export `percentOrZero` from `src/lib/analytics.ts` (replacing the private `percent`), keep the `totalSec` clamp; when `questions.length === 0` the time block now uses a zero base so every percentage is `0` instead of `100`; `src/routes/AnalysisDashboard.tsx` uses it for the skipped `%` pill and the accuracy value (`0` → `0.00%` without a ternary).
- [x] **Verify:** `npx vitest run` → **8 files / 91 passed**; `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Covers REQ-2.3 (G-2.3).

## Task 2.4 — One attempt-read path (`getAttemptRecord`) in Re-Attempt — DONE

- [x] **Test first:** `src/lib/attempts.test.ts` — `parseAttemptHistory` tolerates `null`/bad JSON/non-array and keeps newest-first; `findAttemptRecord` returns the match or `null`; `listAttemptRecords`/`getAttemptRecord` read the store. `src/routes/ReattemptMode.test.tsx` — with `lib/attempts` mocked, the route calls `getAttemptRecord` and never reads `localStorage` itself; an unknown id shows the recovery card. Failing first: 4 failed / 11 passed (`parseAttemptHistory is not a function`).
- [x] **Implement:** add `parseAttemptHistory`/`findAttemptRecord` to `src/lib/attempts.ts` and delegate `listAttemptRecords` and `getAttemptRecord` to them; `src/routes/ReattemptMode.tsx` deletes the inline `JSON.parse(localStorage…)` block and uses `getAttemptRecord(attemptId)`.
- [x] **Verify:** `npx vitest run` → **9 files / 97 passed**; `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Covers REQ-1.1 (G-1.1).
- Deviation: the new `ReattemptMode` suite mocks `lib/difficulty` with `{...actual}` because the real `analytics` module imports `resolveDifficulty`/`DIFFICULTIES` from it.

## Task 2.5 — Recovery state links `/pyqs` **and** `/analytics` — DONE

- [x] **Test first:** `src/routes/AnalysisDashboard.test.tsx` — an unknown `:attemptId` renders the recovery card with `href`s to `/pyqs` and `/analytics`; `ReattemptMode`'s unknown-id card links to `/analysis/:attemptId` **and** `/pyqs`. Failing first: 2 failed / 4 passed (both new links missing).
- [x] **Implement:** `src/routes/AnalysisDashboard.tsx` `AnalysisMessage` gains an `Open analytics` link next to `Browse PYQ bank`; `src/routes/ReattemptMode.tsx`'s error card wraps both links in a flex row and gains `Browse PYQ bank` targeting `/pyqs`.
- [x] **Verify:** `npx vitest run` → **9 files / 98 passed**; `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Covers REQ-1.2 (G-1.2).

## Task 2.6 — Legacy attempt normalization (`intervalMarks`, `p99`) — DONE

- [x] **Test first:** `src/lib/attempts.test.ts` — `normalizeAttemptRecord` fills a missing `intervalMarks` with six ordered buckets + a total derived from `questionMetrics`, keeps an existing object untouched (same reference), and coerces absent `p99Score`/`p95Score`/`p90Score` to `null`; `listAttemptRecords` returns normalized records. Failing first: 4 failed / 13 passed (`normalizeAttemptRecord is not a function`, then a missing `intervalMarks`).
- [x] **Implement:** `normalizeAttemptRecord` added to `src/lib/attempts.ts`, reusing `buildIntervalMarks(record.questionMetrics ?? [])` only when `intervalMarks` is absent/incomplete; `parseAttemptHistory` maps every validated record through it.
- [x] **Verify:** `npx vitest run` → **9 files / 102 passed**; `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Covers REQ-1.4 (G-1.4).
- Note: normalization allocates a new record object (so absent 99%ile fields can become explicit `null`), but keeps the original `intervalMarks` object by reference.

## Task 2.7 — Timing classification as pure analytics (`classifyTiming`, `timingRows`) — DONE

- [x] **Test first:** `src/lib/analytics.test.ts` — every threshold boundary (Chem 90/91, Phy 120/121, Math 150/151, default 120 for an unknown subject; 29s/30s incorrect; 29s/30s unattempted; 121s → `overtimeMiss`), `timingRows` partitioning a paper across all six categories, and `analysis.timing` on the snapshot. Failing first: 6 failed / 13 passed (`classifyTiming`/`timingRows` not exported).
- [x] **Implement:** `TimingKey`, `IDEAL_SECONDS`, `TIMING_CATEGORIES`, `TimingRow`, `classifyTiming`, `timingRows` now live in `src/lib/analytics.ts`; `AnalysisSnapshot.timing` is filled by `buildAnalysis`; `BentoCharts.tsx` imports them and keeps only a presentation `TIMING_COLORS` map (no duplicated thresholds or category list).
- [x] **Verify:** `npx vitest run` → **9 files / 108 passed**; `npm run build` → **0**.
- Covers REQ-6.1 (G-6.1).

## Task 2.8 — Interval journey merges per-window **time** with **marks** — DONE

- [x] **Test first:** `src/lib/analytics.test.ts` — `intervalRows` merges `timeSec` (Σ of `intervalStats` slices) with `attempted`/`correct`/`incorrect`/`positiveScore`/`marksLost`/`netScore`; `netScore === positiveScore - marksLost`; `intervalRows(null, …)` keeps time and recounts marks from `answeredBucket`; out-of-range buckets are ignored; empty stats keep marks; `buildPacing` reads the record's `intervalMarks`. Failing first: 5 failed / 13 passed (`intervalRows is not a function`).
- [x] **Implement:** `intervalRows` added to `src/lib/analytics.ts` with `IntervalRow` now carrying `positiveScore`/`marksLost`/`netScore` (`netMarks` removed); `buildPacing` delegates to it; `BentoCharts` Interval Journey reads `netScore` above each window.
- [x] **Verify:** `npx vitest run` → **9 files / 113 passed**; `npm run build` → **0**.
- Covers REQ-6.3 (G-6.3).
- Note: the fallback derives marks from each question's `marks` (so a custom marking still counts correctly), not a hard-coded +4/-1.

## Task 2.9 — Painful-questions exact recovery math (`correctMark - q.marks`) — DONE

- [x] **Test first:** `src/lib/analytics.test.ts` — `painfulSwing` on 2 easy-wrong + 1 easy-skip + 1 non-Easy slow wrong returns `easyIncorrect 10`, `easyUnattempted 4`, `highEffort 5`, `total 19`; an Easy wrong over 120s stays ONLY in `easyIncorrect` (groups disjoint); an Easy correct, a fast non-Easy wrong and a correct high-effort row contribute 0; `buildAnalysis.easyMarksLeft` stays the Easy-only +4 figure; group labels/notes unchanged. Failing first: 4 failed (`painfulSwing is not a function`).
- [x] **Implement:** `PainfulSwing`/`painfulSwing` added to `src/lib/analytics.ts`, computing `QUESTION_MARKING.single.correct - row.marks` (`+5` incorrect, `+4` unattempted) identically in every group and exposed as `analysis.swing`; the Painful header shows `+{swing.total} recoverable marks` next to `+{easyMarksLeft} easy marks`; the CTA label is unchanged.
- [x] **Verify:** `npx vitest run` → **9 files / 117 passed**; `npm run build` → **0**.
- Covers REQ-7.2 (G-7.2).
- Correction: the earlier illustrative `highEffort 4 / total 18` contradicted the `correctMark - marks` formula (a slow wrong answer recovers +5). The design matrix now reads `highEffort 5 / total 19`.

## Task 2.10 — Section toggle wording and radial/heatmap regression lock

- [x] **Test first:** `src/routes/AnalysisDashboard.test.tsx` — Overview shows `All Present Sections` (never `All 6 Sections`) for a two-question Physics paper, the gauge shows `Productive Time` and toggles to `Overall Accuracy`, and every heatmap tile label matches `/^Q\d+$/` with no `jm_` id. Failing first: the toggle assertion (the gauge/heatmap locks already held).
- [x] **Implement:** `src/components/analysis/BentoCharts.tsx` section toggle label → `All Present Sections`; no other behaviour change.
- [x] **Verify:** `npx vitest run` → **9 files / 120 passed**; `npm run build` → **0**.
- Covers REQ-4.1 (G-4.1).
- Test-harness note: `Productive Time` also appears in the time-quality legend, so the assertion uses `findAllByText` instead of `findByText`.

## Task 2.11 — KaTeX-safe Markdown tables + hydrated error tags — DONE

- [x] **Test first:** `src/lib/analytics.test.ts` — `solutionBlocks` returns prose + one table for a pipe table, keeps empty cells, ignores `|` inside `$...$` (`$|x - 1|$`, `$\vert{}x\vert{}$` stay one cell), and falls back to the whole text for a malformed table. `src/routes/AnalysisDashboard.test.tsx` — a table solution renders a `<table>` whose `<th>`/`<td>` all pass through `MathText` (the mock marks them `data-math`); a tag click calls `updateMistake(mistakeId, { errorTag })`; a pre-saved `errorTag` renders pressed on mount. Failing first: 8 failed (`solutionBlocks is not a function`, no `<table>`, tag not persisted/hydrated).
- [x] **Implement:** `SolutionBlock` + `solutionBlocks` in `src/lib/analytics.ts` (math-span-aware pipe splitting, separator row required, malformed → text); `SolutionCard` renders text and every table cell through `MathText`; `ErrorTagSelector` hydrates from `getMistake` on mount and persists clicks with `updateMistake` (static imports, no dynamic import left).
- [x] **Verify:** `npx vitest run` → **9 files / 128 passed**; `npm run build` → **0**.
- Covers REQ-8.3, REQ-8.2 tag persistence (G-8.3).
- Note: hydration never overwrites a tag clicked before the async lookup resolves (`setActive(prev => prev ?? saved)`).

## Task 2.12 — Re-Attempt restores saved notebook flags — DONE

- [x] **Test first:** `src/routes/ReattemptMode.test.tsx` — with a revealed queue, a stored entry carrying `notebookIds: ["revision"]` renders the button as `Added to Revision Notebook` and disabled (and `getMistake` is called with the entry id); without it the button stays `+ Add to Revision Notebook` enabled. Failing first: 1 failed / 3 passed (button still offered to add).
- [x] **Implement:** `src/routes/ReattemptMode.tsx` resolves `getMistake(mistakeId(testId, qId))` for every queued question once `buildAnalysis` is available and seeds `notebook` from `notebookIds.includes(DEFAULT_REVISION_NOTEBOOK)`; a click made while loading wins over the stored flag.
- [x] **Verify:** `npx vitest run` → **9 files / 130 passed**; `npm run build` → **0**.
- Covers REQ-8.2 notebook clause (G-8.2).

## Task 2.13 — Score trend mode filtering + 99%ile normalization (`Full Mocks (300)` / `All Tests (%)`)

- [ ] **Test first:** `src/lib/analytics.test.ts` — `trendSeries(list, "full")` keeps only attempts with `(maxScore || 300) === 300` and `"percent"` keeps every attempt; `defaultTrendMode` is `"full"` for a 300-mark open attempt and `"percent"` for a 100-mark one (so a custom PDF never opens on an empty 300 axis); `trendValue` percent normalizes a 100- and a 300-mark paper onto the same 0–100 axis; `trendBenchmarkValue(189, 300, "percent") === 63`, `trendBenchmarkValue(null, 300, "percent") === null`, full mode keeps raw `189`/`null`; `trendWindow(records, "last10")` keeps ≤10 newest, `"all"` keeps everything. `src/components/analysis/ScoreTrendChart.test.tsx` — both toggles render; with a 100-mark + a 300-mark attempt, `Full Mocks (300)` hides the 100-mark point while `All Tests (%)` shows both, and the 99%ile line uses the same normalized scale as the score.
- [ ] **Implement:** add `trendSeries`/`defaultTrendMode`/`trendValue`/`trendMax`/`trendBenchmarkValue`/`trendWindow` to `src/lib/analytics.ts`; `src/components/analysis/ScoreTrendChart.tsx` adds the two toggles, seeds `mode` from `defaultTrendMode(active attempt)`, filters points through `trendSeries`, and plots **both** the score and each paper's `p99Score` through `trendValue`/`trendBenchmarkValue` so `percent` mode normalizes the student and the cutoff identically.
- [ ] **Verify:** both gates exit 0; mark `[x]`.
- Covers REQ-5.1 mode filtering, normalization and range (G-5.1).

## Task 2.14 — Score trend click-through + single-attempt fallback

- [ ] **Test first:** `src/components/analysis/ScoreTrendChart.test.tsx` — clicking a dot calls `navigate('/analysis/:otherAttemptId')`; with one attempt the card renders the fallback message plus the dashed target line instead of an empty plot; the current attempt keeps its highlight ring.
- [ ] **Implement:** `src/components/analysis/ScoreTrendChart.tsx` — `onClick` on the dot group (`:500-545`) navigates via `useNavigate`, and the `points.length === 1` branch (`:236-259`) renders the message + target line instead of returning the bare chart.
- [ ] **Verify:** both gates exit 0; mark `[x]`.
- Covers REQ-5.1 click/fallback (G-5.1).

## Task 2.15 — Proportional `clampP99` bounds (client **and** cached rows)

- [ ] **Test first:** `src/lib/benchmarks.test.ts` — 300-mark papers keep the literal band: `clampP99(320, 300) === null`, `clampP99(99, 300) === null`, `clampP99(175, 300) === 175`; every other paper is proportional (`low = max(1, round(0.33 * maxScore))`, `high = min(maxScore, round(0.94 * maxScore))`): `clampP99(60, 100) === 60`, `clampP99(30, 100) === null`, `clampP99(95, 100) === null`, and `clampP99(round(0.63 * maxScore), maxScore)` is never null for `maxScore ∈ {100, 120, 180, 250, 300}`; `benchmarkFromRow` clamps an out-of-band stored row; `benchmarkFromPayload` throws on `p99Score: 0`, nulls an inverted `p95 > p99`, trims `sourceTitle`; `normalizeShiftKey("January 24th Shift 2")` → `jee-main-<year>-01-24-shift-2`; `saveCachedBenchmark`/`getCachedBenchmark` round-trip and ignore a corrupt cache entry.
- [ ] **Implement:** add `clampP99` (proportional band above, `[100, 280]` implied at `maxScore === 300`)/`benchmarkFromPayload`/`benchmarkFromRow`/`normalizeCachedBenchmark` to `src/lib/benchmarks.ts`, delegating from `fetchShiftBenchmark:196` and `getCachedBenchmark:175`; `api/fetch-p99.js` `cachedResponse` (`:60-72`) re-clamps with the **same proportional formula** before answering.
- [ ] **Verify:** both gates exit 0; mark `[x]` (server change verified by reading + build only — Node is outside the Vitest include glob, stated as a limitation).
- Covers REQ-5.4, REQ-5.2/5.3 mapping (G-5.4).

## Task 2.16 — Steering sync + slice gate

- [ ] Update `.specs/steering/structure.md` (five new test files, route-notes) and `.specs/steering/tech.md` (new pure helpers in `analytics`/`benchmarks`/`attempts`, new suite counts, no new dependencies).
- [ ] **Verify:** `npx vitest run` and `npm run build` exit 0; every task 2.1–2.15 is `[x]`.
- Covers the knowledge.md rule "update steering docs in the same task".

---

## Definition of Done (per task)

1. The new failing test was written first and failed for the reason described.
2. The fix lives in the existing file named in `design.md` §4 — no duplicate
   page, route, component or lib module was created.
3. `npx vitest run` exits 0 with every previous test still passing.
4. `npm run build` (`tsc -b && vite build`) exits 0.
5. No unrelated file and no `.nta-exam-scope` style was touched.
