# Design — `02-analysis-dashboard` (Analysis Dashboard & Clean Re-Attempt)

Read-only gap audit of the existing Analysis Dashboard / Re-Attempt code against
`.specs/02-analysis-dashboard/requirements.md`. **No application file was edited
while writing this document** (knowledge.md §Execution Rules).

Audited on **2026-12-05** against the code on disk:

- `src/routes/AnalysisDashboard.tsx` (1,364 lines)
- `src/routes/ReattemptMode.tsx` (757 lines)
- `src/components/analysis/BentoCharts.tsx` (1,262 lines)
- `src/components/analysis/ScoreTrendChart.tsx` (600 lines)
- `src/lib/analytics.ts`, `src/lib/benchmarks.ts`, `src/lib/difficulty.ts`,
  `src/lib/attempts.ts`, `src/lib/mistakesStore.ts`, `src/lib/scoring.ts`,
  `src/lib/tex.tsx`, `src/App.tsx`, `api/fetch-p99.js`

Every line number below was read from the current file, not from a previous doc.

**Verdict tally — 24 clauses: 11 `PASS`, 9 `PARTIAL`, 4 `FAIL`.**

---

## 1. Requirement-by-requirement gap audit

### REQ-1 — Deterministic attempt hydration & storage consistency

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
| 1.1 Attempt loads strictly from persisted storage via `src/lib/attempts.ts` | **FAIL** | `/analysis/:attemptId` is correct: `getAttemptRecord` at `AnalysisDashboard.tsx:12` + `:112`, cloud fallback only after the local miss (`:150`). **`/analysis/:attemptId/reattempt` is not**: `ReattemptMode.tsx:93` calls `JSON.parse(localStorage.getItem("cbt_attempts_history") ?? "[]")` and `.find(...)` inline (`:95-103`), bypassing `getAttemptRecord` (`attempts.ts:264`) entirely. No `location.state` dependency in either route (`AnalysisDashboard.tsx:87-160`, `ReattemptMode.tsx:85-160`). | Route reads raw storage directly (REQ-1.1 violation) and duplicates the parse/validate/filter logic that `attempts.ts` owns (`listAttemptRecords` `attempts.ts:249`). |
| 1.2 Missing `:attemptId` → recovery state linking `/pyqs` **and** `/analytics` | **PARTIAL** | `AnalysisMessage` (`AnalysisDashboard.tsx:1310-1334`) offers `Back to dashboard` + `Browse PYQ bank` (`:1325-1330`). `ReattemptMode` error card (`:230-250`) offers only `Back to analysis`. | No `/analytics` link exists anywhere in `src/` (grep for `/analytics` link targets: 0 matches), and the Re-Attempt error state does not link back to `/pyqs`. |
| 1.3 `/test/:testId/analysis` redirects to newest attempt or `/test/:testId` | **PASS** | `App.tsx:27` mounts inline `LegacyAnalysis` (`App.tsx:35-43`), `latestAttemptForTest` at `App.tsx:37`, `<Navigate>` to `/analysis/${latest.attemptId}` else `/test/${testId ?? "sample"}` (`:38-41`). | — (fallback uses the `sample` alias, which `paperMatchesTestId` accepts; acceptable). |
| 1.4 Older attempts without `intervalMarks` / `p99Score` degrade safely | **PARTIAL** | `p99Score`/`p95Score`/`p90Score`/`p99Source*` are optional (`attempts.ts:220-226`) and guarded by `benchmarkFromRecord` (`ScoreTrendChart.tsx:70-88`, `typeof … !== "number"`). `intervalMarks` is declared **required** (`attempts.ts:219`) but is never read by any consumer (grep `intervalMarks` in `src/`: only `attempts.ts:130,219,450`), so a legacy record missing it renders nothing and throws nothing. | No normalization step fills `intervalMarks` from `buildIntervalMarks(questionMetrics)`, so the required field can be `undefined` at runtime for pre-Slice-1 records; the Interval Journey silently falls back to `session.intervalStats`/`answeredBucket` (`analytics.ts:371-395`) instead of the persisted marks. |

### REQ-2 — Bento KPI summary & math invariants

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
| 2.1 Two-tier Bento header (2 gradient heroes + 5 stat cards) | **PASS** | Tier 1: Total Score gradient card with subject pills gated on `presentSubjects` (`AnalysisDashboard.tsx:240-243`, pills `:331-345`) and `Positive: +X \| Lost: -Y` (`:347`); Est. Percentile card `:352-375` with working `View >` trigger (`:359`) opening the modal (`:430-450`). Tier 2: five toned `StatCard`s `CORRECT`/`WRONG`/`SKIPPED`/`ACCURACY`/`TIME TAKEN` (`:385-426`). | — |
| 2.2 `splitScore`/identity used for positive, lost, net | **PARTIAL** | Dashboard imports only `SUBJECTS` from `scoring` (`AnalysisDashboard.tsx:39`), then hand-rolls `correctMark`/`incorrectMark`/`correctMarks`/`negativeMarks` (`:251-254`); net score comes from `buildAnalysis` summing per-question marks (`analytics.ts:327`). `splitScore` (`scoring.ts:144-154`) needs a `TestResult`, which `AttemptRecord` no longer stores. | Formula is equivalent but unverified: no shared helper, no `positiveScore - marksLost === netScore` assertion anywhere in the dashboard path, so a paper whose `marking.correct/incorrect` differ from `+4/-1` (custom PDFs) can drift silently. |
| 2.3 Zero denominators → `0` / `0.00%`, never `NaN`/`Infinity` | **PASS** | `percent()` returns `0` for `total <= 0` (`analytics.ts:154-157`); `totalSec` clamped `Math.max(…, 1)` (`analytics.ts:237`); accuracy `analysis.attempted === 0 ? "0.00%"` (`AnalysisDashboard.tsx:409-413`); skipped `%` and per-question average both use `Math.max(1, …)` (`:400`, `:415-420`); difficulty accuracy `attempted === 0 ? 0` (`analytics.ts:263-270`); `marksPerMinute` guarded by `minutes < 0.5` (`analytics.ts:~480`). | None (note: `totalSec` is forced to `>= 1`, so the `totalTimeSec === 0` case reports `0%` rather than being exactly the zero branch — no `NaN`). |

### REQ-3 — Floating pill tabs & URL sync

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
| 3.1 Five pill tabs below the KPI grid, Re-Attempt badge | **PASS** | `TABS` at `AnalysisDashboard.tsx:59-77` (`Overview`, `Section & Difficulty`, `Time Analysis`, `Clean Re-Attempt` with `badge: a.targetCount`, `Solutions & Mistakes`); pill nav `:452-500`. | — |
| 3.2 Selection renders only that panel and syncs `?tab=` | **PASS** | `activeTab = searchParams.get("tab")` (`:95`), `setTab` writes `?tab=` with `{ replace: true }` (`:96-100`), panels rendered exclusively at `:502-528`. | — |
| 3.3 Invalid/missing `?tab=` defaults to `Overview` | **FAIL** | Missing value works (`:95` `|| "overview"`), but the value is a bare cast (`as TabId`), so `/analysis/:id?tab=foo` passes validation and **every** panel guard at `:502-528` is false → the tab body renders empty (only `AccountQuotaCard` at `:531`). | No whitelist parser; invalid values silently produce a blank dashboard. |

### REQ-4 — Overview charts & heatmap fidelity

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
| 4.1 Grouped section bars + radial gauge + heatmap | **PARTIAL** | Section bars `BentoCharts.tsx:84-210` filter absent sections in both modes (`:95-122`); radial gauge two modes `:366-470` with `Productive Time`/`Overall Accuracy` toggle (`:369-410`) and `Productive`/`Wasted` mini-tiles (`:450-464`); heatmap `:1205-1258` labels `Q${row.number ?? index + 1}` (`:1231`), `overflow-hidden` tiles (`:1249`), click → `jumpToQuestion` (`:1247`). | Section toggle label is hardcoded **`All 6 Sections`** (`:164`) instead of `All Present Sections`, and the mode name is `sections` while custom PDFs may have fewer than six — the chart hides them correctly, the label lies. |
| 4.1 heatmap click focuses Solutions | **PASS** | `jumpToQuestion` (`AnalysisDashboard.tsx:230-238`) sets `tab=solutions` then `scrollIntoView` on `solution-${qId}`; card anchor `id={solution-${question.id}}` at `:1086`. | — |

### REQ-5 — Score trend vs 99%ile & live AI cutoff fetch

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
| 5.1 Chart + `Full Mocks (300)`/`All Tests (%)` + `Last 10`/`All` toggles + active ring + click-to-navigate + single-attempt fallback | **FAIL** | `ScoreTrendChart.tsx` plots raw `attempt.score` only (`:232-244`), has **no** mode or range toggle (grep `Full Mocks\|All Tests\|Last 10`: 0 matches), hover only (`:500-505`) with **no** `onClick`/`navigate` to `/analysis/:otherAttemptId`, active ring exists (`:509-530`), single-attempt case centers the dot (`:257-259`) but prints **no** message and no target-line label, and `points.length === 0 → null` (`:236`) removes the card entirely. | Normalization (`All Tests %`), `Last 10` window, click-to-navigate, and the explicit single-attempt fallback message/target all missing. |
| 5.2 Background AI fetch + local cache, non-blocking | **PASS** | Effect (`:107-200`) resolves cached rows first via `getCachedBenchmark` (`benchmarks.ts:175`), then fetches un-cached shifts in a `void (async …)()` loop (`:155-190`) and patches state; `saveCachedBenchmark` (`benchmarks.ts:181`) writes `p99_benchmarks_v1`; in-flight dedupe map (`:122-145`, `benchmarks.ts:194-206`); errors surface in an inline `role="status"` line (`:190-198`, `:566-570`). | — (refresh also mutates the stored attempt via `applyBenchmarkToAttempts`, `:60-88`, which is durable but acceptable). |
| 5.3 Custom PDF / failed fetch → `Math.round(maxScore * 0.63)` labelled `Estimated` | **PASS** | Server `isOfficialJeeShift` (`api/fetch-p99.js:106-125`) → `estimateResponse` (`:77-89`, `Math.round((maxScore \|\| 300) * 0.63)`, `isEstimated: true`), also on lookup failure (`:297`); badge `Estimated` in the tooltip (`ScoreTrendChart.tsx:400-410`); errors never unhandled (`:164-186`). | — |
| 5.4 `p99` bounds `100..280` (300-mark), cache-before-Gemini unless `forceRefresh`, no server secrets | **PARTIAL** | Server bound `Math.min(280, Math.max(100, maxScore \|\| 300))` with `p99 < 100 \|\| p99 > upperBound` → reject (`api/fetch-p99.js:214-215`); `shift_benchmarks` read first and `forceRefresh` bypasses it (`:260-283`); upsert only on a grounded hit (`:301-315`); `GEMINI_API_KEY` read only server-side (`:150-152`). Cached rows are served without re-clamping (`cachedResponse`, `:60-72`). | Client `fetchShiftBenchmark` (`benchmarks.ts:196-260`) accepts **any** positive `p99` (`:229-232`) and overwrites the local cache, so a stale/corrupt Supabase row (or a custom-PDF `maxScore`) can paint an out-of-range dashed line; no band guard on the client or on cached rows. Fix target = **proportional** band (design §3.2): `[100, 280]` is the `maxScore === 300` shape only; every other paper scales, so a 100-mark PDF accepts `33..94` and the `0.63 × maxScore` estimate always passes. |

### REQ-6 — Time Analysis & stamina suite

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
| 6.1 Deterministic classification via **pure helpers in `src/lib/analytics.ts`**, thresholds `Chem ≤90 / Phy ≤120 / Math ≤150 / default ≤120`, five categories + remainder, counts sum to `totalQuestions` | **PARTIAL** | Thresholds `IDEAL_SECONDS` = `{Chemistry: 90, Physics: 120, Mathematics: 150}` (`BentoCharts.tsx:13-17`); classification `timingCategory` (`:557-568`) returns exactly one key per question — `perfect`, `overtimeCorrect`, `rushedWrong` (`<30` incorrect), `smartSkip` (`<30` unattempted), `overtimeMiss` (`>120`), plus the `onPace` catch-all (`:551-556`), so the six rows always sum to `analysis.questions.length`; rows built at `:568-600`. | Lives in a **component** file, not `analytics.ts`, and is untested, so the threshold order (e.g. `incorrect > 120s` reaching `overtimeMiss`, `incorrect 30–120s` landing in `onPace`) is guarded by nothing. |
| 6.2 Clicking a timing bar filters a linked inspection list | **PASS** | Bar `onClick` toggles `active` (`:625-630`); inspection panel `:672-716` lists `Q{row.number}` + subject/chapter + seconds + verdict and jumps to the solution (`:681`). | — |
| 6.3 Quality of Time Spent + Top 5 Sinks + Subject split vs recommended + 30-min journey **consuming `attempt.intervalMarks`** with `questionMetrics` fallback | **FAIL** | Quality panel (`:728-855`) with stacked productive/negative/zero bar (`:766`) and `Top 5 Time Sinks` (`:808-830`); subject split (`:865-1025`) with `RECOMMENDED_MINUTES` = `{Physics: 55, Chemistry: 40, Mathematics: 85}` (`:859-861`, window `:856-940`) and `marks/min` (`:1016`). Journey consumes **`analysis.pacing.intervals`** (`:1039`), which `buildPacing` derives from `attempt.session.intervalStats` and `answeredBucket` (`analytics.ts:371-420`). `attempt.intervalMarks` (`attempts.ts:130-160`, `:450`) is **never read**. | The persisted per-window marks (Slice 1 REQ-7.2) are dead data; the journey can only show correct/incorrect counts from session stats, never the API's `positiveScore`/`marksLost`/`netScore`, so a legacy attempt and a fresh one are indistinguishable. |

### REQ-7 — Section & difficulty analysis, painful questions

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
| 7.1 `Easy/Medium/Hard` table honoring local overrides | **PASS** | Overrides loaded (`AnalysisDashboard.tsx:129-131`), tagging writes via `setDifficultyOverride` (`:180-190`), `buildAnalysis(paper, attempt, overrides)` (`:223`) → `resolveDifficulty` (`difficulty.ts:63-70`) applied per question (`analytics.ts:214-216`); table renders the three rows (`AnalysisDashboard.tsx:742-812`). | — (note: `ReadyDashboard` takes `overridesVersion` to force recompute, `:225`). |
| 7.2 Painful Questions (Easy Wrong `+5`, Easy Unattempted `+4`, `>120s` sinks) + total recoverable marks + `Re-Attempt Painful Only` CTA | **PARTIAL** | Groups `easyIncorrect` / `easyUnattempted` / `highEffort` (`analytics.ts:270-300`), `highEffort` = `difficulty !== "Easy" && timeSec > 120 && status !== "correct"` (`:281-287`), `painfulQuestions` (`:301-308`), `easyMarksLeft = count * 4` (`:310-311`); CTA `/analysis/:id/reattempt?filter=painful` (`AnalysisDashboard.tsx:905-912`), filter honoured (`ReattemptMode.tsx:63-70`, `:165-180`). | `easyMarksLeft` counts **only** Easy questions × +4; the `+5` swing for an Easy wrong answer (the −1 penalty plus the +4 foregone) is stated in the group copy (`analytics.ts:139-149`) but never summed, so "total recoverable marks" understates a wrong Easy miss by 1 mark each and omits `highEffort` questions entirely. |

### REQ-8 — Clean Re-Attempt & Solutions / Mistakes

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
| 8.1 Previous answer, key and solution hidden until submit/Reveal (inline tab **and** route) | **PASS** | Route: `FreshSolve.revealed` (`ReattemptMode.tsx:53-60`) gates the answer field, `Check Answer`/`Skip / Reveal` (`:516-540`), comparison block and solution (`:600-700`); stopwatch stops on reveal (`:186-199`). Inline `ReattemptTab` (`AnalysisDashboard.tsx:921-965`) is a CTA only — it renders no question text, so nothing leaks. | — |
| 8.2 After reveal: Original vs New, error tag, `+ Add to Revision Notebook`, persisted through `attempts.ts` + `mistakesStore.ts` | **PARTIAL** | Route: Original/Clean cards (`ReattemptMode.tsx:605-660`), five error tags (`:34-40`, `:665-700`), `+ Add to Revision Notebook` (`:352-360`) → `addToRevisionNotebook` (`mistakesStore.ts:236-247`), progress persisted with `updateAttemptRecord` (`ReattemptMode.tsx:240-318`) + `recordReattemptOutcome`. `ErrorTagSelector` in `SolutionsTab` (`AnalysisDashboard.tsx:1218-1266`) only calls local `setActive` — never `updateMistake`. | Solutions-tab error tags are cosmetic (not persisted); `ReattemptMode` never restores `notebookIds` (state `{}` at `:79`, set only on click at `:358`), so an already-tagged question still shows the add button, and resume does not reflect the saved notebook flag. |
| 8.3 Solutions filters, safe KaTeX, Markdown tables, question + option `diagramRef`, never raw `q.id` | **PARTIAL** | Filters `All/Correct/Incorrect/Unattempted/Bookmarked` + subject select (`AnalysisDashboard.tsx:1000-1055`), pagination (`:1057-1069`); KaTeX `throwOnError: false` (`tex.tsx:9-13`); question diagram `<img>` (`:1098-1110`), option diagram `<img src={option.diagramRef}>` (`:1150-1165`, same in `ReattemptMode.tsx:540-560`); labels use `row.number` (`:1094`, `Q${row.number}`). | **No Markdown rendering exists**: `MathText` renders KaTeX + plain text only (`tex.tsx:1-40`), so `| … |` tables inside a solution print as raw pipes. |

### REQ-9 — Theme fidelity & brand compliance

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
| 9.1 Both themes, `Grinder's Club`, zero logo icons/legacy strings, `.nta-exam-scope` untouched | **PASS** | Every card branches on `isLight` (`AnalysisDashboard.tsx:281-290`, `BentoCharts.tsx:130-140`, `ScoreTrendChart.tsx:89-95`), base `bg-twilight-bg text-twilight-ink`; brand lives in `SiteHeader` (no SVG/PNG mark, no `rel="icon"` in `index.html`); no legacy brand strings in `src/`; neither route imports or applies `.nta-exam-scope` (exam CSS untouched in `src/index.css`). | — (the audited files were not run in a browser in this pass; theme claims come from the code branches only). |

---

## 2. Targeted verification (the seven checks requested)

1. **`ReattemptMode.tsx:93` direct `cbt_attempts_history` read → confirmed, FAIL.** `localStorage.getItem("cbt_attempts_history")` at `:93`, `JSON.parse` at `:94`, `.find(...)` at `:95-103`, bypassing `getAttemptRecord` (`attempts.ts:264-270`). This is the single REQ-1.1 violation.
2. **Does `AnalysisDashboard.tsx` use Slice 1's `splitScore`? → No.** Imports from `scoring` are limited to `SUBJECTS` (`:39`); `splitScore`/`scoreIdentityHolds` (`scoring.ts:144-160`) appear nowhere in the Analysis path. Positive/lost marks are recomputed locally (`:251-254`).
3. **Does it use Slice 1's `intervalMarks`? → No.** Grep `intervalMarks` in `src/`: `attempts.ts:130` (builder), `:219` (type), `:450` (assignment) only. `buildPacing` instead reads `attempt.session?.intervalStats` and `questionMetric.answeredBucket` (`analytics.ts:371-395`).
4. **Does timing classification sum to `totalQuestions`? → Yes, arithmetically.** `timingCategory` (`BentoCharts.tsx:557-568`) returns one of six keys for every row and the `onPace` catch-all (`:551-556`) absorbs `incorrect` in `30..120s` and `unattempted` in `30..120s`, so `Σ count === analysis.questions.length`. It is unverified by any test and lives outside `src/lib/`.
5. **Are empty sections hidden in `BentoCharts`? → Yes**, both in `sections` and `subjects` modes (`BentoCharts.tsx:95-122`), but the toggle label hardcodes `All 6 Sections` (`:164`).
6. **Does option-level `diagramRef` render in Solutions? → Yes**, `AnalysisDashboard.tsx:1150-1165` (`<img src={option.diagramRef}>` inside a wrapper, placeholder text `[Diagram Option A]` suppressed) and again in `ReattemptMode.tsx:540-560`.
7. **Do `ScoreTrendChart` + `api/fetch-p99.js` handle custom PDFs and cache/bounds?** Custom PDFs: yes, non-official titles get the `0.63 × maxScore` estimate server-side (`api/fetch-p99.js:106-125`, `:286-297`) and render an `Estimated` badge (`ScoreTrendChart.tsx:400-410`). Cache: yes, Supabase first (`:268-283`), `forceRefresh` bypass (`:260`), local `p99_benchmarks_v1` cache (`benchmarks.ts:175-192`). Bounds: server-side only (`:214-215`); the client and cached rows are unclamped (gap G-5.4).

---

## 3. Pure logic contracts

All new logic goes into the **existing** `src/lib/` modules (rules §5 "Pure Logic Extraction"); no new lib module is needed. Signatures below are the exact contracts Tasks 2.1–2.15 implement.

### 3.1 `src/lib/analytics.ts` (pure, no React, no storage)

```ts
/** Tab ids in URL order; the single source for `?tab=` parsing. */
export type DashboardTabId = "overview" | "difficulty" | "pacing" | "reattempt" | "solutions";
export const DASHBOARD_TAB_IDS: readonly DashboardTabId[];

/** Invalid, missing or repeated `?tab=` falls back to "overview". */
export function parseTabId(value: string | null | undefined): DashboardTabId;

/** Zero-safe percentage rounded to 1 decimal (0 when total <= 0). */
export function percentOrZero(part: number, total: number): number;

/** `positiveScore - marksLost === netScore`, from per-question marks. */
export function scoreSplit(rows: Pick<AnalysisQuestion, "marks">[]): ScoreSplit;
/** True when `scoreSplit(analysis.questions).netScore === analysis.score`. */
export function analysisScoreIdentityHolds(analysis: AnalysisSnapshot): boolean;

/* Timing classification (moved out of BentoCharts.tsx, REQ-6.1) */
export type TimingKey = "perfect" | "overtimeCorrect" | "overtimeMiss" | "rushedWrong" | "smartSkip" | "onPace";
export const IDEAL_SECONDS: Record<Subject, number>;
export const TIMING_CATEGORIES: readonly { key: TimingKey; label: string; note: string }[];

/** One key per question: correct ≤ ideal → perfect, correct > ideal → overtimeCorrect,
 *  incorrect <30s → rushedWrong, unattempted <30s → smartSkip,
 *  non-correct >120s → overtimeMiss, otherwise onPace. */
export function classifyTiming(
  row: Pick<AnalysisQuestion, "subject" | "status" | "timeSec">,
): TimingKey;

/** Six rows; `Σ count === questions.length` by construction. */
export function timingRows(questions: AnalysisQuestion[]): TimingRow[];

/** Six rows merging per-window elapsed time with per-window marks (REQ-6.3). */
export interface IntervalRow {
  index: number;
  label: string;
  /** Real seconds spent in this window (session.intervalStats, summed). */
  timeSec: number;
  /* Marks side: attempt.intervalMarks.buckets, answeredBucket count fallback. */
  attempted: number;
  correct: number;
  incorrect: number;
  positiveScore: number;
  marksLost: number;
  netScore: number;
}

export function intervalRows(
  marks: IntervalMarks | null | undefined,
  intervalStats: Record<string, number[]> | null | undefined,
  questions: AnalysisQuestion[],
): IntervalRow[];
/* `timeSec` always comes from `intervalStats` (Σ intervalStats[qId][bucket]).
   Marks come from `marks.buckets` when present, else recounted from
   `question.answeredBucket` (legacy fallback). Buckets 0..5 only; never throws. */

/** Painful groups with the full recoverable swing (REQ-7.2). */
export interface PainfulSwing {
  easyIncorrect: number;
  easyUnattempted: number;
  highEffort: number;
  total: number;
}
export function painfulSwing(questions: AnalysisQuestion[]): PainfulSwing;
/* Groups are strictly DISJOINT: Easy incorrect / Easy unattempted / and
   "high effort" = difficulty !== "Easy" with timeSec > 120 and not correct.
   Recoverable marks per question = correctMark - question.marks, i.e. +5 for an
   incorrect answer and +4 for an unattempted one, applied identically to the
   Easy and High-Effort groups. total = the three groups summed. */

/** Split a solution into text / GFM-table blocks so a table renders as a real table. */
export type SolutionBlock =
  | { kind: "text"; text: string }
  | { kind: "table"; head: string[]; rows: string[][] };
export function solutionBlocks(text: string): SolutionBlock[];
/* Pipe-splitting ignores `|` inside a `$...$` math span, so an absolute value
   such as `$\vert{}x\vert{}$` never creates a column break. A block that does
   not parse falls back to { kind: "text" }. The renderer puts every <th> and
   <td> through <MathText />, so math inside table cells is still KaTeX. */

/** Score-trend series (REQ-5.1). `percent` normalizes value 0..100 and max 100. */
export type TrendMode = "full" | "percent";
export type TrendRange = "last10" | "all";

/** `full` keeps only 300-mark papers; `percent` keeps every attempt. */
export function trendSeries(attempts: AttemptRecord[], mode: TrendMode): AttemptRecord[];

/** Initial mode: `full` only when the open attempt is a 300-mark paper. */
export function defaultTrendMode(
  attempt: Pick<AttemptRecord, "maxScore"> | null | undefined,
): TrendMode;

export function trendValue(attempt: Pick<AttemptRecord, "score" | "maxScore">, mode: TrendMode): number;
export function trendMax(attempt: Pick<AttemptRecord, "maxScore">, mode: TrendMode): number;

/** 99%ile line value: raw score in `full`, `p99Score / maxScore * 100` in `percent`. */
export function trendBenchmarkValue(
  p99Score: number | null | undefined,
  maxScore: number,
  mode: TrendMode,
): number | null;

export function trendWindow<T>(items: T[], range: TrendRange, limit?: number): T[];
```

Both series (`score` and `p99Score`) are normalized with the **same**
`value / maxScore * 100` divisor in `percent` mode, so a 100-mark custom PDF and
a 300-mark mock share one 0–100 axis; `full` mode plots raw marks and drops
non-300 papers entirely.

`buildAnalysis` keeps its signature and gains the derived fields
`scoreSplit: ScoreSplit`, `swing: PainfulSwing`, and
`timing: TimingRow[]` — additive only, so every existing consumer keeps
compiling (no duplicate analysis type).

### 3.2 `src/lib/benchmarks.ts`

```ts
/** Realistic `p99` band, **proportional** to the paper: null outside it.
 *  300-mark papers keep the literal `[100, 280]` band (≈ `[0.33, 0.94] × 300`);
 *  every other paper uses
 *    low  = Math.max(1, Math.round(maxScore * 0.33))
 *    high = Math.min(maxScore, Math.round(maxScore * 0.94))
 *  so `clampP99(60, 100) === 60`, `clampP99(30, 100) === null`,
 *  `clampP99(99, 300) === null`, `clampP99(175, 300) === 175`, and the
 *  `Math.round(0.63 * maxScore)` estimate always passes for any maxScore. */
export function clampP99(value: number | null | undefined, maxScore: number): number | null;

/** Pure payload → benchmark mapping; throws Error on a missing/invalid score. */
export function benchmarkFromPayload(payload: unknown, input: FetchP99Input): ShiftBenchmark;

/** Supabase row → benchmark, re-clamped to the realistic band. */
export function benchmarkFromRow(row: unknown): ShiftBenchmark | null;

/** Cached/localStorage row → benchmark (same guard as readCache today). */
export function normalizeCachedBenchmark(value: unknown): ShiftBenchmark | null;
```

`fetchShiftBenchmark` (`:196`) keeps its promise/dedupe contract and delegates
the mapping to `benchmarkFromPayload` + `clampP99`; `getCachedBenchmark`
(`:175`) returns `normalizeCachedBenchmark(readCache()[shiftKey])`.
`normalizeShiftKey` (`:95`) stays unchanged (already pure and stable).

### 3.3 `src/lib/attempts.ts`

```ts
/** Pure JSON → validated, normalized, newest-first records; never throws. */
export function parseAttemptHistory(raw: string | null | undefined): AttemptRecord[];

/** Fills a missing `intervalMarks` from `buildIntervalMarks(questionMetrics)`
 *  and coerces absent `p99Score` fields to `null` (REQ-1.4). */
export function normalizeAttemptRecord(record: AttemptRecord): AttemptRecord;

/** Pure lookup used by both routes (REQ-1.1). */
export function findAttemptRecord(
  records: readonly AttemptRecord[],
  attemptId: string | undefined,
): AttemptRecord | null;
```

`listAttemptRecords` (`:249`) becomes `parseAttemptHistory(localStorage.getItem(KEY))`;
`getAttemptRecord` (`:264`) delegates to `findAttemptRecord`;
`latestAttemptForTest` (`:273`) and `latestAttemptRecord` keep their signatures.
`buildIntervalMarks` (`:130`) and `persistAttemptRecord` (`:337`) are unchanged.

### 3.4 `api/fetch-p99.js` (server, not unit-testable by Vitest)

One change only: `cachedResponse(row)` re-clamps `p99_score` with the same
`100..upperBound` rule as the Gemini path before answering, and returns
`estimateResponse` when a stored row is out of band. Node is not in the Vitest
`include` glob, so this is verified by reading + `npm run build`, not by a test
(stated as a limitation, never claimed as covered).

---

## 4. Exact file modification plan

Existing files edited (no new page, route, component or lib module — rules §1):

| File | Change | Tasks |
| --- | --- | --- |
| `src/lib/analytics.ts` | `parseTabId`/`DASHBOARD_TAB_IDS`, `percentOrZero`, `scoreSplit`/`analysisScoreIdentityHolds`, `classifyTiming`/`timingRows`/`IDEAL_SECONDS`/`TIMING_CATEGORIES` (moved out of `BentoCharts`), `intervalRows` (time **and** marks merged), `painfulSwing`, `solutionBlocks` (math-span aware), `trendSeries`/`defaultTrendMode`/`trendValue`/`trendMax`/`trendBenchmarkValue`/`trendWindow`; `buildAnalysis` gains `scoreSplit`/`swing`/`timing` fields | 2.1, 2.2, 2.3, 2.7, 2.8, 2.9, 2.11, 2.13 |
| `src/lib/benchmarks.ts` | `clampP99` (proportional band), `benchmarkFromPayload`, `benchmarkFromRow`, `normalizeCachedBenchmark`; `fetchShiftBenchmark` and `getCachedBenchmark` delegate | 2.15 |
| `src/lib/attempts.ts` | `parseAttemptHistory`, `normalizeAttemptRecord`, `findAttemptRecord`; `listAttemptRecords`/`getAttemptRecord` delegate | 2.4, 2.6 |
| `src/routes/AnalysisDashboard.tsx` | `parseTabId` for `?tab=`; `scoreSplit` wiring + identity guard; recovery card links `/pyqs` **and** `/analytics`; Solutions uses `solutionBlocks` tables and persists/hydrates error tags through `mistakesStore`; swing total in the Painful header | 2.1, 2.2, 2.5, 2.9, 2.11 |
| `src/routes/ReattemptMode.tsx` | Replace the inline `cbt_attempts_history` read with `getAttemptRecord`; restore `notebook` flags from `getMistake(...).notebookIds` | 2.4, 2.12 |
| `src/components/analysis/BentoCharts.tsx` | Delete the local `timingCategory`/`IDEAL_SECONDS`/`TIMING_CATEGORIES` in favour of the `analytics` helpers; Interval Journey shows `intervalRows` **and a `netScore` label per window**; section toggle label `All Present Sections` | 2.7, 2.8, 2.10 |
| `src/components/analysis/ScoreTrendChart.tsx` | `Full Mocks (300)` / `All Tests (%)` and `Last 10` / `All` toggles via `trendSeries`/`defaultTrendMode`/`trendBenchmarkValue`/`trendWindow`; dot click → `navigate('/analysis/:id')`; single-attempt message + target line | 2.13, 2.14 |
| `api/fetch-p99.js` | `cachedResponse` re-clamps stored rows to the same proportional band | 2.15 |

New **test** files only (allowed by the slice, not application surface):

| File | Purpose |
| --- | --- |
| `src/lib/analytics.test.ts` | all pure analytics contracts |
| `src/lib/benchmarks.test.ts` | shift-key normalization, bounds, cache round-trip, payload mapping |
| `src/components/analysis/ScoreTrendChart.test.tsx` | toggles, percent scale, click-through, single-attempt fallback |
| `src/routes/AnalysisDashboard.test.tsx` | invalid `?tab=`, recovery links, split rendering, table rendering, panels |
| `src/routes/ReattemptMode.test.tsx` | blind mode, resume, storage helper usage, notebook restore |

Steering sync (same tasks): `.specs/steering/structure.md` (new test files +
route notes) and `.specs/steering/tech.md` (new pure helpers, suite counts).

---

## 5. Vitest test matrix

`globals` are OFF (explicit `vitest` imports), `cleanup()` in `afterEach`,
`localStorage.clear()` in `beforeEach` for anything touching attempts.

| Requirement / gap | Test file | Test case |
| --- | --- | --- |
| REQ-3.3 (G-3.3) | `src/lib/analytics.test.ts` | `parseTabId` returns every id in `DASHBOARD_TAB_IDS`, and `"overview"` for `null`, `""`, `"nope"`, `"Overview"`, `"pacing "` |
| REQ-1.1 (G-1.1) | `src/lib/attempts.test.ts` | `parseAttemptHistory` tolerates `null`/bad JSON/non-array; `findAttemptRecord` returns the id match or `null`; `listAttemptRecords` sorts newest-first |
| REQ-1.4 (G-1.4) | `src/lib/attempts.test.ts` | `normalizeAttemptRecord` fills `intervalMarks` with 6 zero buckets + a total from `questionMetrics`, keeps an existing `intervalMarks` object identity |
| REQ-2.2 (G-2.2) | `src/lib/analytics.test.ts` | `scoreSplit` on a mixed 5-question row set gives `positive 8 / lost 2 / net 6`; `scoreSplit` on `marks [5, -2]` gives `5 / 2 / 3`; `analysisScoreIdentityHolds` true for a built analysis and false when `score` is tampered |
| REQ-2.3 (G-2.3) | `src/lib/analytics.test.ts` | `percentOrZero(x, 0) === 0`; `buildAnalysis` with zero questions → `accuracy 0`, `time.*Pct 0`, no `NaN`/`Infinity` anywhere |
| REQ-6.1 (G-6.1) | `src/lib/analytics.test.ts` | `classifyTiming` boundaries: Chemistry 90s correct = perfect / 91s = overtimeCorrect; Physics 120 / 121; Mathematics 150 / 151; default 120 for an unknown subject; 29s incorrect = rushedWrong, 30s = onPace; 29s unattempted = smartSkip, 30s = onPace; unattempted 121s = overtimeMiss; `timingRows` counts sum to `questions.length` |
| REQ-6.3 (G-6.3) | `src/lib/analytics.test.ts` | `intervalRows(marks, intervalStats, questions)` merges `timeSec` from `intervalStats` with `netMarks/positiveScore/marksLost` from `intervalMarks.buckets` in one row set; `intervalRows(null, stats, questions)` falls back to `answeredBucket` counting while keeping the time; unknown buckets ignored; never throws |
| REQ-7.2 (G-7.2) | `src/lib/analytics.test.ts` | `painfulSwing` on 2 easy-wrong + 1 easy-skip + 1 non-Easy slow wrong → `easyIncorrect 10 / easyUnattempted 4 / highEffort 5 / total 19` (the slow wrong answer recovers `4 - (-1) = +5`); an Easy wrong over 120s stays in `easyIncorrect` (groups disjoint, no double count); an Easy correct contributes 0; `buildAnalysis.easyMarksLeft` still counts Easy rows only |
| REQ-8.3 (G-8.3) | `src/lib/analytics.test.ts` | `solutionBlocks("intro\n\| a \| b \|\n\| --- \| --- \|\n\| 1 \| 2 \|")` → text + one table; `$\vert{}x\vert{}$` inside a cell never splits columns (`\| $\vert{}x\vert{} \| 4 \|` → 2 cells); a malformed table falls back to `text`; empty cells preserved |
| REQ-5.1 (G-5.1) | `src/lib/analytics.test.ts` | `trendSeries(list, "full")` keeps only `(maxScore \|\| 300) === 300` papers, `"percent"` keeps all; `defaultTrendMode` = `full` for a 300-mark attempt and `percent` for a 100-mark one; `trendValue` percent = `score/maxScore*100` for both 100- and 300-mark papers; `trendBenchmarkValue(189, 300, "percent") === 63`; `trendWindow(list, "last10")` keeps ≤10 newest, `"all"` keeps everything |
| REQ-5.4 (G-5.4) | `src/lib/benchmarks.test.ts` | `clampP99(320, 300) === null`, `clampP99(99, 300) === null`, `clampP99(175, 300) === 175` (300-mark band stays `[100, 280]`); proportional band: `clampP99(60, 100) === 60`, `clampP99(30, 100) === null`, `clampP99(95, 100) === null`, and `clampP99(Math.round(0.63 * maxScore), maxScore)` is never null for `maxScore ∈ {100, 120, 180, 250, 300}`; `benchmarkFromRow` clamps an out-of-band stored `p99_score` |
| REQ-5.2/5.3 (G-5.3) | `src/lib/benchmarks.test.ts` | `benchmarkFromPayload` maps p95/p90 nulls, trims `sourceTitle`, throws on `p99Score: 0`; `normalizeShiftKey` for `January 24th Shift 2` and a generic mock; cache round-trip through `saveCachedBenchmark`/`getCachedBenchmark` |
| REQ-1.2 (G-1.2) | `src/routes/AnalysisDashboard.test.tsx` | unknown attempt renders the recovery card with links to `/pyqs` **and** `/analytics` |
| REQ-3.3 + REQ-3.2 (G-3.3) | `src/routes/AnalysisDashboard.test.tsx` | `?tab=foo` renders the Overview panel (not a blank body); `?tab=pacing` renders `Time Analysis`; clicking a pill updates `?tab=` |
| REQ-2.2 (G-2.2) | `src/routes/AnalysisDashboard.test.tsx` | a mixed attempt renders `Positive: +X \| Lost: -Y` from `scoreSplit`, not from `marking.correct × count` |
| REQ-4.1 (G-4.1) | `src/routes/AnalysisDashboard.test.tsx` | Overview section toggle reads `All Present Sections`; heatmap tiles read `Q1…QN` and never `jm_` ids |
| REQ-8.3 (G-8.3) | `src/routes/AnalysisDashboard.test.tsx` | a solution with a pipe table renders `<table>`; option `diagramRef` renders an `<img>`; no `[Diagram Option A]` text |
| REQ-5.1 (G-5.1) | `src/components/analysis/ScoreTrendChart.test.tsx` | `All Tests (%)` rescales a 100-mark paper to the same 0–100 axis as a 300-mark paper; `Last 10` drops older attempts; clicking a dot navigates to `/analysis/:id`; a single attempt renders the fallback message + target line instead of nothing |
| REQ-1.1 (G-1.1) | `src/routes/ReattemptMode.test.tsx` | with `cbt_attempts_history` seeded and `lib/attempts` mocked, the route resolves through `getAttemptRecord` (spy called) and never reads `localStorage` directly |
| REQ-8.1 (G-8.1) | `src/routes/ReattemptMode.test.tsx` | the original answer, correct answer and solution stay absent until `Check Answer`; after reveal the original-vs-new block appears |
| REQ-8.2 (G-8.2) | `src/routes/ReattemptMode.test.tsx` | an entry with `notebookIds: ["revision"]` starts with the button already reading `Added to Revision Notebook` |

Existing suites must stay green: `scoring.test.ts` (11), `session.test.ts` (36),
`attempts.test.ts` (9, grows), `sections.test.ts` (4),
`components/cbt/TestRunner.test.tsx` (17), `routes/TestRunner.test.tsx` (2).

**Harness notes for every new test:** jsdom, explicit `vitest` imports,
`cleanup()` in `afterEach`; `localStorage.clear()` per test; dashboard and
re-attempt tests mount inside `MemoryRouter` with routes for
`/analysis/:attemptId`, `/analysis/:attemptId/reattempt`, `/pyqs`, `/analytics`
and mock `lib/attempts`, `lib/papers`, `lib/indexedDb`, `lib/supabase`,
`context/AuthContext`, `context/ThemeContext` (fixed `light`/`dark`), `lib/tex`
and `lib/mistakesStore`; `ScoreTrendChart` mocks `lib/benchmarks` and
`useNavigate`; no network, no IndexedDB, no timers left running
(`vi.useRealTimers()` in `afterEach` wherever fake timers are used).

---

## 6. Out of scope

- `/mistakes` (`04-mistakes-hub`), `/upload-pdf` (`03-pdf-to-cbt`),
  `TestRunner.tsx` (`01-cbt-runner` is locked — only its persisted output is read).
- New chart libraries, new dependencies, new routes/pages/components.
- Redesigning the Bento visual language; the audit fixes behaviour only.
