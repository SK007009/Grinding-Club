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

#### REQ-5.1 empty-filter state (Task 2.18)

`return null` is reserved for `attempts.length === 0`. When `points.length === 0`
after filtering (for example `Full Mocks (300)` while every attempt is a
100-mark custom PDF), the card wrapper, title and both toggle pairs stay
mounted and interactive, and the plot area renders:

> No 300-mark full mocks attempted yet. Switch to All Tests (%) to view custom tests.

The empty box uses the same `isLight` tokens as the rest of the card, and the
toggles only set `mode`/`range`, so switching back to `All Tests (%)` re-plots
immediately with no reload.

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
#### REQ-8.3 extension — External Solutions JSON & screenshot diagrams

Hosted PYQ papers may ship a solutions sidecar; it is optional by design.

```ts
/* src/lib/hostedPapers.ts */
export interface HostedSolutionsEntry {
  solutionsPath: string;      // "/papers/solutions/<shift>.json"
  diagramBasePath?: string;   // "/diagrams/<shift>"
}
export const HOSTED_SOLUTION_FILES: Record<string, HostedSolutionsEntry>;

export interface QuestionSolution {
  solution: string;
  solutionDiagrams: string[];
  keyConcept?: string;
}

/** Root-relative `/diagrams/...`; bare filenames get `diagramBasePath`; "" rejected. */
export function normalizeSolutionDiagramPath(ref: string, diagramBasePath?: string): string;

/** Keyed map (`{solutions:{id:…}}`) or array (`{solutions:[…]}` / `{questions:[…]}`); never throws. */
export function normalizePaperSolutions(raw: unknown, fallbackDiagramBase?: string): Record<string, QuestionSolution>;

/** `question.id` → `String(question.questionNumber)` → inline `question.solution` (no diagrams). */
export function resolveQuestionSolution(
  map: Record<string, QuestionSolution> | null | undefined,
  question: Pick<Question, "id" | "questionNumber" | "solution">,
): QuestionSolution;

/** In-memory cached fetch; 404/network failure → `null`, never throws. */
export function loadPaperSolutions(paperId: string): Promise<Record<string, QuestionSolution> | null>;
```

- `normalizePaperSolutions` accepts `solutionDiagrams`, `diagramRefs` and a single
  `diagramRef`, plus string-only entries; unknown shapes are skipped.
- The CBT runner never imports the solutions path, and attempts never persist
  it: only `paperId` reaches the analysis routes, which lazy-load on demand.
- `ReattemptMode` may prefetch after the paper resolves but renders resolved
  text/diagrams only inside the `solved.revealed` branch (REQ-8.1 preserved).
- A missing file (sample paper, custom PDF, unpublished shift) returns `null`
  and the UI uses the inline solution exactly as before.

| # | Verdict | Evidence | Gap |
| --- | --- | --- | --- |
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
| `src/lib/hostedPapers.ts` | `HOSTED_SOLUTION_FILES`, `QuestionSolution`, `normalizeSolutionDiagramPath`, `normalizePaperSolutions`, `resolveQuestionSolution`, `loadPaperSolutions` (lazy, cached, 404 → null) | 2.17 |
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
| REQ-5.1 (G-5.1) | `src/components/analysis/ScoreTrendChart.test.tsx` | `All Tests (%)` rescales a 100-mark paper to the same 0–100 axis as a 300-mark paper; `Last 10` drops older attempts; clicking a dot navigates to `/analysis/:id`; a single attempt renders the fallback message + target line instead of nothing; a filtered-empty mode keeps the card/toggles mounted and shows the empty state, then replots on `All Tests (%)`; zero attempts renders nothing |
| REQ-1.1 (G-1.1) | `src/routes/ReattemptMode.test.tsx` | with `cbt_attempts_history` seeded and `lib/attempts` mocked, the route resolves through `getAttemptRecord` (spy called) and never reads `localStorage` directly |
| REQ-8.1 (G-8.1) | `src/routes/ReattemptMode.test.tsx` | the original answer, correct answer and solution stay absent until `Check Answer`; after reveal the original-vs-new block appears |
| REQ-8.2 (G-8.2) | `src/routes/ReattemptMode.test.tsx` | an entry with `notebookIds: ["revision"]` starts with the button already reading `Added to Revision Notebook` |
| REQ-8.3 external solutions (G-8.3) | `src/lib/hostedPapers.test.ts` | keyed-map and array JSON normalize; `id` lookup beats `questionNumber`; bare `q32_sol.webp` → `/diagrams/<shift>/q32_sol.webp` (already-root paths preserved, empty rejected); inline fallback; 404/network → `null`; second call is cached |
| REQ-8.3 external solutions (G-8.3) | `src/routes/AnalysisDashboard.test.tsx` | `Solutions & Mistakes` renders loaded solution text, a Markdown table, the `keyConcept` pill and `<img src="/diagrams/…">`; `loadPaperSolutions → null` falls back to the inline solution |
| REQ-8.1 blind gate (G-8.1) | `src/routes/ReattemptMode.test.tsx` | external solution text and diagram are absent before `Skip / Reveal` and appear after |
| REQ-10.1 (G-10.1) | `src/lib/benchmarks.test.ts` | all 18 keys resolve exact `p99/p95/p90` (`2026-04-02-shift-1` → `175/125/95`, `2026-01-22-shift-1` → `186/129/97`, `2026-04-05-shift-1` → `190/137/103`); titles normalize; `getCachedBenchmark` returns the official row with an empty cache; `estimateShiftPercentile(175, "2026-04-02-shift-1") === 99`, exact bands, monotonic April 4 S1 (96/95.5), 0–90 and 99.9–99.99 extrapolation, `null` for unknown/non-300 |
| REQ-10.2 (G-10.2) | `src/components/analysis/ScoreTrendChart.test.tsx` | one 2026-04-02-shift-1 attempt renders `trend-benchmark-line` at the 175 cutoff with `/api/fetch-p99` rejecting, label `99%ile: 175`, updated one-attempt copy |
| REQ-10.3 (G-10.3) | `src/routes/AnalysisDashboard.test.tsx` | `+ Add to Revision Notebook` with `getMistake → undefined` calls the store with the question seed, flips the button to `Added to Revision Notebook`, persists the entry and stays flipped after remount |
| REQ-10.4 (G-10.4) | `src/routes/AnalysisDashboard.test.tsx` | `Rushed Wrong` and `On-Pace Miss` rows each contain exactly one `timing-progress` bar |
| REQ-11.1 (G-11.1) | `src/routes/AnalysisDashboard.test.tsx` | both hero articles carry `bg-gradient-to-br` (`from-blue-600` / `from-indigo-600`), the document contains no `🏆`, and the score uses `text-5xl font-extrabold sm:text-6xl` |
| REQ-11.2/11.3 (G-11.2) | `src/routes/AnalysisDashboard.test.tsx` | 25 s productive + 25 s wasted gives `25s` in both mini-tiles and no `0m` in the gauge card; active `gauge-tick` strokes are `#10B981`, remaining are `#EF4444`, and no tick is `#38BDF8` |
| REQ-11.4 (G-11.4) | `src/routes/AnalysisDashboard.test.tsx` | `?tab=pacing` renders no `PACING FLAGS` text |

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

## 7. Task 2.19 — official 2026 matrix & reliability fixes

### 7.1 Matrix helpers (`src/lib/benchmarks.ts`)

`OFFICIAL_2026_PERCENTILE_BANDS` (16 bands: 99.9 … 90) plus
`OFFICIAL_2026_SHIFT_MATRICES` keyed by `jee-main-2026-MM-DD-shift-N` (10
January + 8 April shifts). `getOfficialShiftBands(keyOrTitle, maxScore = 300)`
returns `[{percentile, marks}]` or `null` (unknown key, or `maxScore !== 300`).
`getOfficialShiftBenchmark` projects band rows 2/10/15 to
`p99/p95/p90`, `sourceTitle: "JEE Main 2026 Shift Matrix"`,
`isEstimated: false`. Keys may already be canonical or a title normalized by
`normalizeShiftKey` (`JEE Main 2026 - 2nd April Shift 1`, `January 24th Shift
2`). `getCachedBenchmark(shiftKey, maxScore)` checks the official row first.

`estimateShiftPercentile(score, keyOrTitle, maxScore)` interpolates between the
adjacent bands; a flat/inverted pair (April 4 S1: 130 @ 96, 131 @ 95.5) keeps the
higher band so percentiles never rise as marks fall; below the 90 row it scales
linearly to 0, above 99.9 it tapers to 99.99. Unknown shifts return `null`, so
`AnalysisDashboard` keeps its generic `score / maxScore` curve.

### 7.2 Chart and dashboard wiring

`ScoreTrendChart` effect resolution: `getOfficialShiftBenchmark` → local cache →
record fields → `/api/fetch-p99`; official rows are neither cached nor refetched.
With one point the SVG draws a full-width dashed `<line>` at
`trendBenchmarkValue(...)` plus a `99%ile: <value>` label; the legend container
keeps `flex-wrap` with no `ml-auto` hint. `AnalysisDashboard` computes the hero
`percentile` from `estimateShiftPercentile ?? score/maxScore`, and the breakdown
modal renders the 99.9 / 99.5 / 99 / 98 / 95 / 90 rows from
`getOfficialShiftBands` when present.

### 7.3 Revision notebook

Root cause: `addToRevisionNotebook(id)` returned `null` whenever the question
had no Mistakes Hub entry (every correctly answered question), and
`ErrorTagSelector` ignored the returned value, so the button never changed.
The store now accepts `RevisionNotebookSeed` and creates the entry with
`notebookIds: [DEFAULT_REVISION_NOTEBOOK]`; `ErrorTagSelector` passes the
question snapshot, flips to `Added to Revision Notebook` optimistically and
reconciles with the result, and hydrates from `getMistake` on mount.

### 7.4 Bento timing rows

The second `h-1` time-burned track is removed, leaving one `timing-progress`
bar per category (`count / maxCount`), with count + minutes on the right.

---

## 8. Task 2.20 — hero polish, gauge colours, duration format, pacing flags

Hero cards (`AnalysisDashboard.tsx`) use `bg-gradient-to-br from-blue-600 via-blue-700
to-indigo-800` (score) and `from-indigo-600 via-violet-600 to-purple-700`
(percentile), `p-6 md:p-7`, title `text-sm font-semibold uppercase
tracking-wider`, digits `text-5xl font-extrabold tracking-tight sm:text-6xl`,
denominators `text-xl sm:text-2xl`, pills `text-sm px-3 py-1`, rank caption
`text-sm`. The trophy badge (`🏆` + wrapper) is deleted.

`RadialGaugeCard` (`BentoCharts.tsx`) replaces the SKY→GREEN fill with
`hasData = mode === "productive" ? analysis.time.totalSec > 0 :
analysis.attempted > 0`; ticks are `GREEN` when `index < activeSegments` and
`#EF4444` otherwise, or the theme neutral when `!hasData`. Each `<line>` carries
`data-testid="gauge-tick"` + `data-active` for the test. Mini-tiles use the new
`formatGaugeDuration` (`0s`, `24s`, `1m 12s`, `5m`), while `formatMinutes` is
unchanged for the other charts.

The Time Analysis `analysis.pacing.flags` card is removed; the pure helper still
returns `flags` for future use, so no analytics tests change. `TestRunner.tsx`
and `.nta-exam-scope` are untouched.

---

## 9. Task 2.21 — one-time AI PYQ difficulty audit + permanent lock

### 9.1 Pure helpers (`src/lib/difficulty.ts`)

`PyqDifficultyAudit { paperId, locked, tags, auditedAt? }` is the frozen
contract. `isOfficialPyqPaper` accepts `source === "pyq"` or a `jee-main-…`
`paperId`, and rejects `source === "custom_pdf"` plus the `pdf-…` / `custom-…`
ids minted by the upload flow (`pdfExtraction.ts:115`).
`normalizeAuditTags(raw, validQuestionIds?)` is strict: any value outside
`Easy | Medium | Hard`, an empty map, or (when ids are supplied) one missing
question returns `null`, so a partial payload can never lock the UI. Unknown
extra ids are dropped. `mergeDifficultyMaps(ai, overrides)` is
`{ ...ai, ...overrides }`, preserving the existing `resolveDifficulty`
precedence. `fetchPyqDifficultyAudit` serves a locally cached lock
(`pyq_difficulty_audits_v1`) without a request and falls back to `null` on any
failure; `runPyqDifficultyAudit` posts `{ paperId, isPyq, questions }` with the
resolved external solution folded in, re-validates the complete tag map, then
caches the lock. A failed/partial response throws and caches nothing.

### 9.2 Serverless endpoint (`api/audit-difficulty.js`)

Same Vercel handler shape, env and CORS block as `api/fetch-p99.js`, plus a
`GET`. `GET ?paperId=` reads `pyq_difficulty_audits` and returns the frozen row
or `{ locked: false, tags: null }`. `POST` requires `isPyq === true`, a
`paperId` and 1–400 well-formed, uniquely identified questions; it re-reads the
row first (idempotent `alreadyAudited: true`, no Gemini call), then audits in
batches of 25 with `GEMINI_MODEL || "gemini-3.5-flash-lite"` and
`responseMimeType: "application/json"`. `normalizeBatchTags` accepts an array
or map but demands a valid tag for every id in the batch; any failure raises
`502` before the write. The insert is
`upsert(..., { onConflict: "paper_id", ignoreDuplicates: true })` followed by a
re-read and `alreadyAudited: false`, so a concurrent winner is returned rather
than overwritten. `supabase/migrations/20261207_pyq_difficulty_audits.sql`
creates the table with RLS + a public `select` policy and no client write.

### 9.3 Dashboard wiring (`src/routes/AnalysisDashboard.tsx`)

`ReadyDashboard` computes `officialPyq = isOfficialPyqPaper(paper)`, loads
`fetchPyqDifficultyAudit(paper.paperId)` on mount only for a PYQ, and feeds
`mergeDifficultyMaps(aiAudit?.tags, overrides)` into `buildAnalysis`, so the
Difficulty table and Painful Questions recompute as soon as a lock arrives.
`DifficultyTab` shows the control only when `officialPyq` is true: an active
`Tag Questions` button (label `Auditing...`, disabled, while running) that loads
`loadPaperSolutions(paper.paperId)` first and then
`runPyqDifficultyAudit(paper, solutions)`; on error an inline message and a
re-enabled button. Once `aiAudit.locked` the button is permanently disabled,
`aria-disabled`, and reads `Tags Locked` with a subtle dot indicator — never
clickable again for that `paperId`. Custom PDFs render no control at all.

### 9.4 Test matrix

| Requirement | Test file | Test case |
| --- | --- | --- |
| REQ-12.1 | `src/lib/difficulty.test.ts` | `isOfficialPyqPaper` true for `jee-main-…` and `source: "pyq"`, false for `pdf-…` and `source: "custom_pdf"` |
| REQ-12.3 | `src/lib/difficulty.test.ts` | `normalizeAuditTags` accepts complete valid maps, rejects invalid labels, incomplete sets and empty maps, drops unknown ids |
| REQ-12.4 | `src/lib/difficulty.test.ts` | `mergeDifficultyMaps` prefers user overrides and fills the rest from the AI audit |
| REQ-12.2/12.5 | `src/lib/difficulty.test.ts` | `fetchPyqDifficultyAudit` caches a locked GET (single request), reports unaudited, nulls malformed/failed; `runPyqDifficultyAudit` posts every question with its resolved solution, accepts `alreadyAudited`, throws + caches nothing on incomplete/502/network |
| REQ-12.1 | `src/routes/AnalysisDashboard.test.tsx` | a `pdf-…` paper renders neither `Tag Questions` nor `Tags Locked` and never fetches an audit |
| REQ-12.2/12.3/12.4 | `src/routes/AnalysisDashboard.test.tsx` | clicking `Tag Questions` calls `runPyqDifficultyAudit(paper, null)`, flips to disabled `Tags Locked`, recomputes both Easy rows as Hard, and a second click makes no call |
| REQ-12.2/12.4 | `src/routes/AnalysisDashboard.test.tsx` | an already-audited PYQ mounts with disabled `Tags Locked`, calls `fetchPyqDifficultyAudit(paperId)`, applies the frozen tags immediately and issues zero audit POSTs |

API/SQL are outside Vitest's include glob: verified by `node --check`, the
migration review and `npm run build`.

---

## 10. Task 2.22 — solutions required before a permanent difficulty audit

### 10.1 Coverage helper (`src/lib/difficulty.ts`)

`MIN_AUDIT_SOLUTION_COVERAGE = 0.8` and `SolutionCoverage { ready, coveredCount,
totalCount, ratio }`. `checkAuditSolutionCoverage(questions, solutionsMap?,
minCoverage)` resolves each solution as
`solutionsMap[q.id]?.solution ?? solutionsMap[String(q.questionNumber)]?.solution
?? q.solution` (no circular import into `hostedPapers.ts`), counts only
non-empty **trimmed** strings, returns `ready: false` for zero questions, and
otherwise `ready = coveredCount / totalCount >= minCoverage` (4/5 passes exactly).

### 10.2 Server gate (`api/audit-difficulty.js`)

After the idempotency read (an existing audit always returns) and before
`runAudit`, the handler counts non-empty trimmed `solution` values. A ratio
below `0.8` returns HTTP `422`
`{ error, coveredCount, totalCount }` — Gemini is never called and nothing is
written, so a prompt-only paper can never acquire an irreversible lock.

### 10.3 Dashboard wiring (`src/routes/AnalysisDashboard.tsx`)

`ReadyDashboard` keeps `externalSolutions` + `solutionsLoading` and loads
`loadPaperSolutions(paper.paperId)` whenever the paper is an unlocked official
PYQ and the active tab is `difficulty` or `solutions` (the loader's module cache
makes tab switches free). `solutionCoverage =
checkAuditSolutionCoverage(paper.questions, externalSolutions)` drives the four
button states, in priority order:

1. `aiAudit.locked` → disabled `Tags Locked` (skip the solutions fetch entirely).
2. `solutionsLoading` → disabled `Checking solutions...`.
3. `!solutionCoverage.ready` → disabled `Solutions Required to Tag`, `title` and
   a visible note `Upload solutions first (<covered>/<total> available)`.
4. otherwise active `Tag Questions`, which posts `externalSolutions` directly
   (no second load) and freezes to `Tags Locked` on success.

### 10.4 Test matrix

| Requirement | Test file | Test case |
| --- | --- | --- |
| REQ-13.1 | `src/lib/difficulty.test.ts` | `checkAuditSolutionCoverage([])` → not ready/0/0/0; 0/5 and 3/5 (`0.6`) not ready; 4/5 (`0.8`) ready; whitespace-only ignored; external maps keyed by `questionNumber` or `id` count; the constant is `0.8` |
| REQ-13.2 | `src/routes/AnalysisDashboard.test.tsx` | unlocked PYQ with `loadPaperSolutions → null` renders disabled `Solutions Required to Tag`, `title` `0/2 available`, helper note, and a click makes zero `runPyqDifficultyAudit` calls; with sidecar solutions for both questions `Tag Questions` is enabled, runs the audit with that map, and freezes |
| REQ-13.2 | `src/routes/AnalysisDashboard.test.tsx` | an already-locked PYQ renders disabled `Tags Locked` even when `loadPaperSolutions → null` |

API is outside Vitest's glob: verified by `node --check`, review and build.

---

## 11. Task 2.23 — heatmap size, typography and exact seconds

`formatTileDuration(seconds)` in `src/lib/analytics.ts` is the single
per-question duration formatter: non-finite or `<= 0` → `0s`; round to whole
seconds; under 60 → `Ns`; exact minutes → `Nm`; otherwise `Nm Ss` (`1m 15s`).
`BentoCharts.tsx` delegates `formatGaugeDuration` to it (so both surfaces agree
and `NaN` can never render as `NaNs`), while `formatMinutes` stays for the
larger minute summaries.

`QuestionHeatmap` replaces the `auto-fill minmax(58px,1fr)` grid with
`grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 gap-2.5`, and every
tile is `min-h-[68px] px-2.5 py-3 flex flex-col items-center justify-center gap-1
rounded-xl overflow-hidden`. The `Q{n}` label is `text-sm sm:text-base font-bold
leading-tight`; the duration is `text-xs sm:text-sm font-semibold tabular-nums
whitespace-nowrap` and renders `formatTileDuration(row.timeSec)`. Status tones,
the `onClick → jumpToQuestion(row.qId)` navigation and the `title` tooltip
(now with exact seconds) are unchanged.

### 11.1 Test matrix

| Requirement | Test file | Test case |
| --- | --- | --- |
| REQ-4.1 duration | `src/lib/analytics.test.ts` | `formatTileDuration` → `0s` for `0` / `-5` / `NaN`, `7s`, `59s`, `1m`, `1m 15s`, `2m 5s`, and nearest-second rounding (`7.4 → 7s`, `59.6 → 1m`) |
| REQ-4.1 heatmap | `src/routes/AnalysisDashboard.test.tsx` | three tiles read `42s`, `1m 15s`, `0s` (never `0m`) in both text and `title`, keep `Q1..Q3`, carry `overflow-hidden` + `min-h-[68px]`, sit in a `lg:grid-cols-10 gap-2.5` grid with `text-sm sm:text-base` labels, and clicking a tile opens `Solutions & Mistakes` focused on that question |

---

## 6. Out of scope

- `/mistakes` (`04-mistakes-hub`), `/upload-pdf` (`03-pdf-to-cbt`),
  `TestRunner.tsx` (`01-cbt-runner` is locked — only its persisted output is read).
- New chart libraries, new dependencies, new routes/pages/components.
- Redesigning the Bento visual language; the audit fixes behaviour only.
