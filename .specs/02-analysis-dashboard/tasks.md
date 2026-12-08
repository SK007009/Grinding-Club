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

## Task 2.10 — Section toggle wording and radial/heatmap regression lock — DONE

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

## Task 2.13 — Score trend mode filtering + 99%ile normalization (`Full Mocks (300)` / `All Tests (%)`) — DONE

- [x] **Test first:** `src/lib/analytics.test.ts` — `trendSeries` full keeps only `(maxScore || 300) === 300`, percent keeps all; `defaultTrendMode` full for a 300-mark open attempt, percent for 100/null; `trendValue`/`trendMax`/`trendBenchmarkValue` normalize score and cutoff identically (189/300 → 63, raw 189 in full, null stays null); `trendWindow` keeps the newest 10 / everything / an explicit limit. `src/components/analysis/ScoreTrendChart.test.tsx` — both mode and range toggles render, `Full Mocks (300)` hides a 100-mark paper while `All Tests (%)` shows it, default mode follows the open attempt, and the dashed cutoff lands on the same y as a 60/100 score. Failing first: 8 failed (`trendSeries is not a function`, no toggles).
- [x] **Implement:** `TrendMode`/`TrendRange` + `trendSeries`/`defaultTrendMode`/`trendValue`/`trendMax`/`trendBenchmarkValue`/`trendWindow` in `src/lib/analytics.ts`; `ScoreTrendChart` seeds `mode` from `defaultTrendMode(open attempt)`, filters through `trendSeries`/`trendWindow`, and plots score and 99%ile through the same normalization.
- [x] **Verify:** `npx vitest run` → **10 files / 138 passed**; `npm run build` → **0**.
- Covers REQ-5.1 mode filtering, normalization and range (G-5.1).
- Note: `trendWindow` documents the input as newest-first; the chart sorts newest-first for windowing, then ascending for plotting.

## Task 2.14 — Score trend click-through + single-attempt fallback — DONE

- [x] **Test first:** `src/components/analysis/ScoreTrendChart.test.tsx` — clicking another attempt's dot calls `navigate('/analysis/<id>')`; with one attempt the card shows a fallback message, the plotted dot and the dashed target line; the active attempt keeps its ring (`data-active`, three circles vs two). Failing first: 2 failed (no click handler, no fallback message) after temporarily reverting the wiring added with 2.13.
- [x] **Implement:** the dot group has `onClick={() => navigate(`/analysis/${id}`)}` via `useNavigate`; `points.length === 1` renders the message above the chart (dot + dashed 99%ile line were already plotted).
- [x] **Verify:** `npx vitest run` → **10 files / 141 passed**; `npm run build` → **0**.
- Covers REQ-5.1 click/fallback (G-5.1).

## Task 2.15 — Proportional `clampP99` bounds (client **and** cached rows) — DONE

- [x] **Test first:** `src/lib/benchmarks.test.ts` — 300-mark band `[100, 280]` (`320`/`99` → null, `175` kept); proportional band for every other paper (`60/100` kept, `30`/`95` → null, `33`/`94` kept) and `0.63 × max` accepted for `{100, 120, 180, 250, 300}`; `benchmarkFromPayload` throws on 0/missing/out-of-band, nulls an inverted p95, trims the title/URL; `benchmarkFromRow` re-clamps a stored row; `normalizeCachedBenchmark` normalizes/drops entries; cache round-trip + corrupt cache → null; `normalizeShiftKey` day-month-shift. Failing first: 7 failed (helpers not exported).
- [x] **Implement:** `clampP99`, `benchmarkFromPayload`, `benchmarkFromRow`, `normalizeCachedBenchmark` in `src/lib/benchmarks.ts`; `fetchShiftBenchmark` delegates to `benchmarkFromPayload`, `readCache` to `normalizeCachedBenchmark`; `api/fetch-p99.js` `cachedResponse(row, maxScore)` mirrors `clampP99` and falls back to `estimateResponse` when the row is out of band.
- [x] **Verify:** `npx vitest run` → **11 files / 152 passed**; `npm run build` → **0**; `node --check api/fetch-p99.js` → **0**. `api/` is outside Vitest's include glob, so the server change is verified by inspection, syntax check and build only.
- Covers REQ-5.4, REQ-5.2/5.3 mapping (G-5.4).
- Note: cache normalization validates shape only (it has no paper to clamp against); server rows are clamped by `benchmarkFromRow`/`cachedResponse`.

## Task 2.16 — Steering sync + slice gate — DONE

- [x] Update `.specs/steering/structure.md` and `.specs/steering/tech.md`: five new slice-2 test files (`analytics.test.ts`, `AnalysisDashboard.test.tsx`, `ReattemptMode.test.tsx`, `ScoreTrendChart.test.tsx`, `benchmarks.test.ts`) and the new pure helpers in `analytics`/`benchmarks`/`attempts`; suite total **11 files / 152 tests**; no new dependencies and no duplicate route/component.
- [x] **Verify:** `npx vitest run` → **11 files / 152 passed**; `npm run build` → **0**; Tasks 2.1–2.15 all `[x]` (grep: no unchecked task box remains).
- Covers the knowledge.md rule "update steering docs in the same task".

## Task 2.17 — External Solutions JSON & solution diagram screenshots — DONE

- [x] **Test first:** new `src/lib/hostedPapers.test.ts` (14) — keyed-map + array (`solutions`/`questions`) normalization, `id` beats `questionNumber`, bare filename → `/diagrams/<shift>/…`, root-relative paths preserved, empty rejected, inline fallback, `loadPaperSolutions` 404/network → `null`, manifest-less paper never fetches, repeat call cached. `src/routes/AnalysisDashboard.test.tsx` — Solutions tab renders loaded text + Markdown table + `keyConcept` pill + `<img loading="lazy" src="/diagrams/…">`, and falls back to inline text on `null`. `src/routes/ReattemptMode.test.tsx` — external text/diagram absent before `Skip / Reveal`, present after. Failing first: 1 dashboard + 1 re-attempt + 14 loader failures.
- [x] **Implement:** `HOSTED_SOLUTION_FILES`, `QuestionSolution`, `normalizeSolutionDiagramPath`, `normalizePaperSolutions`, `resolveQuestionSolution`, `loadPaperSolutions` (in-memory cache, 404/throw → `null`) in `src/lib/hostedPapers.ts`; Solutions tab lazy-loads `paper.paperId` with a fetching note and renders external text/tables/key concept/diagram frames on a white backing; `ReattemptMode` lazy-loads after the paper resolves and renders inside the `revealed` branch only.
- [x] **Verify:** `npx vitest run` → **12 files / 169 passed**; `npm run build` → **0**.
- Covers REQ-8.3 extension, REQ-8.1 blind gate.
- Note: solutions never touch `cbt_attempts_history` or the runner bundle (the runner only imports `mapHostedPaper`); a text-node note means the pill reads `Key idea · <concept>`.

## Task 2.18 — `ScoreTrendChart` empty-filter state — DONE

- [x] **Test first:** `src/components/analysis/ScoreTrendChart.test.tsx` — a single 100-mark custom attempt defaults to `All Tests (%)` with one dot; clicking `Full Mocks (300)` keeps the card mounted (both toggle pairs still in the DOM), shows `No 300-mark full mocks attempted yet`, and clicking `All Tests (%)` re-plots the dot; zero attempts render nothing. Failing first: 1 failed (`Full Mocks (300)` disappeared with the card).
- [x] **Implement:** `src/components/analysis/ScoreTrendChart.tsx` — `return null` only when `attempts.length === 0`; `points.length === 0` renders the normal card/header/toggles plus a themed inline empty box (`isLight` tokens) in place of the SVG.
- [x] **Verify:** `npx vitest run` → **12 files / 171 passed**; `npm run build` → **0**.
- Covers REQ-5.1 empty-filter state.

## Task 2.19 — Official 2026 shift matrix + notebook & timing fixes — DONE

- [x] **Test first:** `src/lib/benchmarks.test.ts` — all 18 shifts resolve exact `p99/p95/p90`, titles normalize, official rows beat an empty cache, `estimateShiftPercentile` exact/interpolated/monotonic (`2026-04-02-shift-1` @175 → 99; April 4 S1 96/95.5), `null` for unknown and non-300. `src/components/analysis/ScoreTrendChart.test.tsx` — one 2026-04-02-shift-1 attempt plots `trend-benchmark-line` at 175 with `fetchShiftBenchmark` rejecting. `src/routes/AnalysisDashboard.test.tsx` — notebook add with `getMistake → undefined` persists and hydrates on remount; each timing row has exactly one `timing-progress`. Failing first: 4 failed / 37 passed across the three files (band edges + cache shadowing).
- [x] **Implement:** `src/lib/benchmarks.ts` (`OFFICIAL_2026_PERCENTILE_BANDS`, `OFFICIAL_2026_SHIFT_MATRICES`, `getOfficialShiftBands`, `getOfficialShiftBenchmark`, `estimateShiftPercentile`, official-first `getCachedBenchmark`); `src/components/analysis/ScoreTrendChart.tsx` (official-first resolution, full-width dashed line + label, copy, legend wrap); `src/routes/AnalysisDashboard.tsx` (official percentile hero + band table, `RevisionNotebookSeed` and hydrating button); `src/lib/mistakesStore.ts` (create-on-first-add); `src/components/analysis/BentoCharts.tsx` (one bar per row).
- [x] **Verify:** `npx vitest run` → **12 files / 180 passed**; `npm run build` → **0**.
- Covers REQ-10.1–10.4.

## Task 2.20 — Hero polish, green/red gauge, sub-minute durations, pacing flags — DONE

- [x] **Test first:** `src/routes/AnalysisDashboard.test.tsx` — hero cards have gradient classes, no `🏆`, and `text-5xl font-extrabold sm:text-6xl`; 25 s/25 s renders `25s` twice with no `0m` in the gauge card; every `gauge-tick` is `#10B981` (active) or `#EF4444` (remaining), never `#38BDF8`; `?tab=pacing` contains no `PACING FLAGS`. Failing first: 3 failed (trophy + flat gradient, `0m` + cyan ticks, pacing banner).
- [x] **Implement:** `src/routes/AnalysisDashboard.tsx` (multi-stop gradients, larger type, trophy deleted, `pacing.flags` card removed); `src/components/analysis/BentoCharts.tsx` (`formatGaugeDuration`, green/red/grey tick rule, `gauge-tick` test hooks).
- [x] **Verify:** `npx vitest run` → **12 files / 183 passed**; `npm run build` → **0**.
- Covers REQ-11.1–11.4.

## Task 2.21 — One-time AI PYQ difficulty audit + permanent lock — DONE

- [x] **Test first:** new `src/lib/difficulty.test.ts` (13) — `isOfficialPyqPaper` accepts `jee-main-…` / `source: "pyq"` and rejects `pdf-…` / `source: "custom_pdf"`; `normalizeAuditTags` is strict (invalid label, empty map, incomplete id set → `null`, unknown ids dropped); `mergeDifficultyMaps` prefers the override; `fetchPyqDifficultyAudit` caches a locked GET and reports unaudited/failed papers; `runPyqDifficultyAudit` posts every question with its resolved solution, accepts `alreadyAudited`, and throws + caches nothing on a partial or failed batch. `src/routes/AnalysisDashboard.test.tsx` (3 new) — a `pdf-…` paper hides the control, an unaudited PYQ audit flips to disabled `Tags Locked` and recomputes the split, and an already-audited PYQ mounts frozen with zero POSTs. Failing first: **15 failed / 18 passed** (12 of 13 difficulty helpers, 3 dashboard) — the helpers did not exist.
- [x] **Implement:** `src/lib/difficulty.ts` (`PyqDifficultyAudit`, `isOfficialPyqPaper`, `normalizeAuditTags`, `mergeDifficultyMaps`, `fetchPyqDifficultyAudit`, `runPyqDifficultyAudit`, `pyq_difficulty_audits_v1` cache); `src/routes/AnalysisDashboard.tsx` (mount-time audit load only for a PYQ, merged overrides into `buildAnalysis`, `Tag Questions` → `Auditing...` → permanent disabled `Tags Locked`, inline error retry, lazy `loadPaperSolutions`); `api/audit-difficulty.js` (GET + POST, idempotent read-first, 25-question Gemini batches on the 4-factor rubric, strict all-ids validation, one `ignoreDuplicates` insert); `supabase/migrations/20261207_pyq_difficulty_audits.sql` (table + RLS + public read-only policy).
- [x] **Verify:** `node --check api/audit-difficulty.js` → **0**; `npx vitest run` → **13 files / 199 passed**; `npm run build` → **0**.
- Covers REQ-12.1–12.6.
- Note: `api/` and `supabase/` are outside Vitest's include glob, so the endpoint and migration are verified by syntax check, review and build only (no live Gemini/Supabase call was made).

## Task 2.22 — Require solutions before a PYQ difficulty audit — DONE

- [x] **Test first:** `src/lib/difficulty.test.ts` (3 new) — `checkAuditSolutionCoverage` is not ready for zero questions, 0/5 and 3/5, is ready at the exact 4/5 (`0.8`) boundary, ignores whitespace-only solutions, and counts a sidecar keyed by `questionNumber` (or `id`) when inline solutions are empty. `src/routes/AnalysisDashboard.test.tsx` (1 new + 2 strengthened) — an unlocked PYQ with `loadPaperSolutions → null` renders disabled `Solutions Required to Tag` (`title` + note `Upload solutions first (0/2 available)`) and clicking makes no audit call; a sidecar covering the paper enables `Tag Questions` and audits with that map; an already-locked PYQ stays disabled `Tags Locked` with null solutions. Failing first: **4 failed / 33 passed** (`checkAuditSolutionCoverage` missing; no solutions gate in the header).
- [x] **Implement:** `src/lib/difficulty.ts` (`MIN_AUDIT_SOLUTION_COVERAGE`, `SolutionCoverage`, `checkAuditSolutionCoverage`); `src/routes/AnalysisDashboard.tsx` (difficulty/solutions-tab sidecar load with a loading flag, coverage-driven four-state button, audit posts `externalSolutions` directly); `api/audit-difficulty.js` (HTTP `422` with `coveredCount`/`totalCount` before Gemini and before any write when coverage is under 80%).
- [x] **Verify:** `node --check api/audit-difficulty.js` → **0**; `npx vitest run` → **13 files / 203 passed**; `npm run build` → **0**.
- Covers REQ-13.1–13.3.
- Note: the server gate runs after the idempotent read, so an already-frozen paper still returns its stored tags without requiring solutions; no live Gemini/Supabase call was made and the UI was not visually inspected.

## Task 2.23 — Heatmap size, typography & exact seconds — DONE

- [x] **Test first:** `src/lib/analytics.test.ts` (2 new) — `formatTileDuration` returns `0s` for `0`/`-5`/`NaN`, `7s`, `59s`, `1m`, `1m 15s`, `2m 5s`, and rounds the nearest second first (`7.4 → 7s`, `59.6 → 1m`). `src/routes/AnalysisDashboard.test.tsx` (1 new) — a 3-question attempt with 42 s / 75 s / 0 s tiles renders `42s`, `1m 15s`, `0s` (never `0m`) with `Q1..Q3`, `overflow-hidden` + `min-h-[68px]`, a `lg:grid-cols-10 gap-2.5` grid, `text-sm sm:text-base` labels, and a tile click still opens `Solutions & Mistakes`. Failing first: **3 failed / 54 passed** (`formatTileDuration` missing; tiles still showed `Q11m`).
- [x] **Implement:** `src/lib/analytics.ts` (`formatTileDuration`); `src/components/analysis/BentoCharts.tsx` (10-per-row responsive grid, `min-h-[68px]` tiles, larger `Q{n}`/duration type, `formatTileDuration` in the tile and its `title`, `formatGaugeDuration` delegates to the shared formatter).
- [x] **Verify:** `npx vitest run` → **13 files / 206 passed**; `npm run build` → **0**.
- Covers REQ-4.1 (heatmap sizing, typography and exact seconds).

---

## Definition of Done (per task)

1. The new failing test was written first and failed for the reason described.
2. The fix lives in the existing file named in `design.md` §4 — no duplicate
   page, route, component or lib module was created.
3. `npx vitest run` exits 0 with every previous test still passing.
4. `npm run build` (`tsc -b && vite build`) exits 0.
5. No unrelated file and no `.nta-exam-scope` style was touched.
