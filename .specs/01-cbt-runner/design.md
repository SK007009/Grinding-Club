# Design — `01-cbt-runner` Gap Audit

**Read-only audit.** No file in `src/`, `api/`, `public/`, `supabase/` or any config was modified to produce this document.

**Evidence base:** `.specs/01-cbt-runner/requirements.md`, `.specs/steering/{product,rules,tech,structure}.md`, and the current contents of `src/routes/TestRunner.tsx`, `src/components/cbt/TestRunner.tsx`, `QuestionPalette.tsx`, `NumericKeypad.tsx`, `SubmitConfirmModal.tsx`, `src/lib/{session,scoring,attempts,fullscreen,status,sections}.ts`, plus `.nta-exam-scope` in `src/index.css:257-267`.

Line numbers are from the current files and will move as tasks land; each task re-verifies its anchor.

---

## 1. Requirement-by-Requirement Gap Audit

Legend: **PASS** = implemented as written · **PARTIAL** = works but diverges on a stated clause · **FAIL** = clause not implemented.

### REQ-1 — Lifecycle state machine & zero-skip

| # | Verdict | Evidence / divergence |
| --- | --- | --- |
| 1.1 `phase` machine | **PASS** | `components/cbt/TestRunner.tsx:19` (`type TestPhase`) and `:70` (`useState<TestPhase>("loading")`); transitions at `:136`, `:145`, `:357`, inside `submitTest` (`:361+`). |
| 1.2 no timer / auto-submit unless running + loaded | **PASS (implicit `paperLoaded`)** | Countdown guard `:157-161` (`phase !== "running" \|\| !session \|\| timeLeft === null`); auto-submit guard requires `phase === "running" && timeLeft === 0 && orderedQuestions.length > 0`. There is **no explicit `paperLoaded` boolean** — `paper` is a required prop and `routes/TestRunner.tsx:48` gates rendering, so the guard is structural rather than named. |
| 1.3 `timeLeft` `null` until paper resolves | **PASS** | Declared `null` at `:72`; set only from `created.remainingSeconds` (`:144`) or a validated resume (`:130-137`). |
| 1.4 missing/failed paper → recovery screen | **PARTIAL** | `routes/TestRunner.tsx:48` renders `TestNotFound`, which is the right idea, **but its CTA is `Link to="/test/sample"`** (`~:66-72`) instead of `/pyqs`. Also the stale-paper bug in A1 below can render the *previous* paper instead of the recovery screen. |
| 1.5 auto-submit exactly once | **PASS (fragile)** | `submittingRef` (`:95`) + early return (`:361`) + `phase` guard. Fragility: `submittingRef` is reset only in `startFresh` (`:351`) and `submitTest` has **no `try/catch/finally`** — any throw (e.g. `exitFullscreen` rejection path, storage error) leaves the runner permanently unable to submit. |

### REQ-2 — Persistence, `?fresh=1` wipe, resume

| # | Verdict | Evidence / divergence |
| --- | --- | --- |
| 2.1 persist only while `running` and `timeLeft > 0` | **PASS** | `:149-154`: `if (phase !== "running" \|\| !session \|\| timeLeft === null \|\| timeLeft <= 0) return;` then `saveSession({ ...session, remainingSeconds: timeLeft })`. Note: writes **once per second** for 3 hours (~10 800 writes). |
| 2.2 `?fresh=1` wipes **before** hydration | **PASS (2 caveats)** | `:120` parses `fresh`, `:122` `clearSession(paper.paperId)`, `:127` `loadSession` is skipped when fresh. Caveats: **(a)** `window.history.replaceState({}, "", window.location.pathname)` drops **all** query params, not just `fresh`; **(b)** the bootstrap effect early-returns when `session \|\| resumeCandidate` already exist, so a second `?fresh=1` navigation while the runner is mounted never wipes. |
| 2.3 explicit Resume vs Start Fresh | **PASS** | `:130-142` sets `resumeCandidate` + `phase: "ready"`; the choice screen offers `Resume Previous Session` / `Start Fresh`, wired to `resumePrevious` / `startFresh`. |
| 2.4 delete `cbt_active_<testId>` on submit | **PASS** | `clearSession(paper.paperId)` runs inside `submitTest` **before** `evaluate`/navigation, and the persist effect can no longer re-save because `phase` is already `"submitting"`. |

Verified trigger wiring for `?fresh=1`: `routes/PyqBank.tsx:139-140`, `routes/UploadPdf.tsx:353-354`, `routes/Dashboard.tsx:81-82`, `routes/Analytics.tsx:53-54` — all call `enterFullscreen()` **inside the click handler** then `navigate('/test/<id>?fresh=1')`.

### REQ-3 — Full screen

| # | Verdict | Evidence / divergence |
| --- | --- | --- |
| 3.1 `enterFullscreen()` on Start Test | **PASS** | `lib/fullscreen.ts:32-51` swallows every rejection; called from the four entry points above. Divergence: `routes/UploadPdf.tsx:316` also calls `void enterFullscreen()` **outside** a user gesture (after async parsing), which browsers silently ignore. |
| 3.2 header toggle alongside A−/A+/Magnifier | **PASS** | `components/cbt/TestRunner.tsx` header buttons (`A-`, `A+`, `Screen Magnifier`, `Full Screen` / `Exit Full Screen`). |
| 3.3 `fullscreenchange` sync | **PASS** | `:101-116` listens to `fullscreenchange`, `webkitfullscreenchange`, `mozfullscreenchange`, `MSFullscreenChange` and syncs `fullScreen`. |
| 3.4 `exitFullscreen()` on submit | **PASS** | `await exitFullscreen()` immediately before `navigate('/analysis/...')` (`~:394-395`). |

### REQ-4 — NTA visual isolation & layout fidelity

| # | Verdict | Evidence / divergence |
| --- | --- | --- |
| 4.1 `.nta-exam-scope` isolation, Arial stack | **PASS** | `routes/TestRunner.tsx:58` wraps the runner; `src/index.css:261-267` hard-codes white bg, `color-scheme: light`, `isolation: isolate`, `Arial, Helvetica, "Liberation Sans", sans-serif`. |
| 4.2 Sections header + rectangular tabs, only present sections, canonical M → P → C order | **PASS** | Header text and `rounded-[3px]` tabs are correct; `presentSections` (`components/cbt/TestRunner.tsx`) keeps only sections with questions (Task 1.12), and `buildSections` (`lib/sections.ts`) sorts them by the canonical NTA order `Mathematics → Physics → Chemistry` (each subject `Single Correct` before `Numerical`, Task 1.16), so tabs, section opening, flattened `Save & Next` progression and the `SubmitConfirmModal` rows all share one order. |
| 4.3 marking strip `+4 \| -1.0` | **PARTIAL** | Negative marks always `-1.0` ✅; for **numerical** questions the positive marks render as `4` (no `+`), so the strip is not identical across types. |
| 4.4 instruction card (`rounded-none`, `1px solid #4A4A4A`, count, `maxMarks`) | **PASS** | Card markup in `components/cbt/TestRunner.tsx`; `maxMarks` computed as `sectionQuestions.length * 4` in `lib/sections.ts:76`; both Single Correct and Numerical variants show Full/Zero/Negative Marks with `<u>according to the following marking scheme</u>`. |
| 4.5 unboxed options, native circular radios, no letter badges | **PASS** | `<label>` + `<input type="radio">` with `accent-[#1976D2]`; no bordered option cards, no `(A)` badges. |
| 4.6 `diagramRef` → `<img>`, never placeholders | **PASS** | Option-level `option.diagramRef` → `<img>`; question-level uses `currentQuestion.diagram.src`; `isDiagramPlaceholder()` suppresses `[Diagram Option A]` text. |
| 4.7 integer `questionNumber`, never `q.id` | **PARTIAL** | No raw `q.id` is ever printed ✅, **but** the header shows `Question No. {localIndex + 1}` **plus** a redundant `#q{localIndex + 1}` badge, and the number is **section-relative** rather than a single `Q{n}` label as required by REQ-4.7 / rules §4. |
| 4.8 `NumericKeypad` digits / `.` / `−` / Backspace / Clear | **PASS** | `components/cbt/NumericKeypad.tsx`: key grid, `⌫`, `Clear`, regex `^-?\d*\.?\d*$`. |
| 4.9 bottom bar `z-30` clearance | **PASS** | `<footer className="sticky bottom-0 z-30 ... pb-[calc(env(safe-area-inset-bottom)+2rem)]">`. |

### REQ-5 — Palette & navigation

| # | Verdict | Evidence / divergence |
| --- | --- | --- |
| 5.1 five official states | **PASS** | `lib/status.ts:18-44` labels/colours; `lib/session.ts:deriveStatus` (marked wins → visited → answered). Shapes in `QuestionPalette.tsx` (`SHAPES`, green/red pentagons, grey square, purple circle + green dot). |
| 5.2 Save & Next locks answer, updates palette, records elapsed + bucket, advances | **PARTIAL** | `saveNext` (`:329-348`) advances and unmarks, but **it stamps neither elapsed time nor an interval bucket on click**; `answeredAtElapsedSec` is stamped earlier in `setAnswer`, and bucket seconds accumulate only via the 1 s tick (`:168-198`). Requirement wording ("record elapsed time + interval bucket" on Save & Next) is not met literally. Last-question behaviour: `Math.min(index+1, len-1)` over the flattened list, so it crosses into the next section ✅ but does not wrap at the very end. |
| 5.3 Clear Response → Not Answered (or Marked) | **PASS** | `clearResponse` sets `answers[id] = null`, deletes `answeredAtElapsedSec`, keeps `visited: true` and keeps `marked` (state falls back to `notAnswered` / `marked`). |
| 5.4 Submit modal per-section counts (Total / Answered / Not Answered / Marked / Not Visited) | **PARTIAL** | `SubmitConfirmModal.tsx:26-44`: per-section rows show **Attempted / Unattempted / Total** only; the five official states are shown **globally** via `counts` from `statuses`. Per-section Not Answered / Marked / Not Visited are missing. |

### REQ-6 — Deterministic scoring

| # | Verdict | Evidence / divergence |
| --- | --- | --- |
| 6.1 `+4 / -1 / 0`, Answered & Marked scored as answered | **PASS** | `lib/scoring.ts:6-10`, `evaluate` (`:108-155`); `evaluate` reads `session.answers` only, so `marked` cannot change marks. Covered by `src/lib/scoring.test.ts`. |
| 6.2 `positiveScore - marksLost === totalScore` | **PARTIAL** | The identity **holds mathematically** (sums of `row.marks`), and the baseline test asserts it, **but no production helper computes `positiveScore` / `marksLost`** — nothing in the runner or `attempts.ts` exposes the split, so it is unverifiable at runtime. |
| 6.3 `accuracy = 0` when `attempted === 0` | **PASS** | `lib/scoring.ts` `accuracy: attempted === 0 ? 0 : ...`; asserted in `scoring.test.ts`. |
| 6.4 numerical string equivalence, empty = unattempted | **PASS** | `normalise()` + `Number` compare in `lib/scoring.ts:isCorrect` ("36" ≈ "36.0"); empty/whitespace → `hasAnswer=false` → unattempted. Asserted in `scoring.test.ts`. |

### REQ-7 — Per-question & 30-minute telemetry

| # | Verdict | Evidence / divergence |
| --- | --- | --- |
| 7.1 accumulate `timeSec` + `visitCount`, **flushing in-flight timer** on navigation / section switch / submit | **FAIL** | Per-second accumulation exists (`:168-198`), `visitCount` increments on index change, **but nothing flushes the in-flight second**: `goTo` (`:217`), `switchSection`, `saveNext` (`:329`), `markForReviewNext` (`:310`) and `submitTest` (`:361+`) all use the last rendered state. Consequence: up to ~1 s is lost at every navigation and the tail of the clock at submit is uncounted; `timeSpent` and `intervalStats` under-report. |
| 7.2 six 30-minute buckets, `answeredBucket`, per-bucket attempted/correct/incorrect/**net marks** | **PARTIAL** | Buckets exist and are correct: `INTERVAL_SECONDS=1800`, `intervalBucket = min(5, floor(elapsed/1800))` (`lib/session.ts`), tick files `+1 s` into `slots[bucket]` (`:181-190`), `subjectsFromIntervals` folds them into per-subject windows. `answeredBucket` is derived in `lib/attempts.ts:buildQuestionMetrics`. **Missing:** per-bucket attempted / correct / incorrect / net marks are never computed — `intervalJourney` carries **seconds only**. |

### REQ-8 — Local-first submit, mistakes, analysis navigation

| # | Verdict | Evidence / divergence |
| --- | --- | --- |
| 8.1 `crypto.randomUUID()` + localStorage + **IndexedDB** + mistakes | **PARTIAL → FAIL on IndexedDB** | `attemptId` via `createAttemptId()` (`lib/attempts.ts:137`); localStorage via `saveAttemptRecord` (`:215-230`); mistakes via `saveMistakesFromAttempt(paper, record, profile)` (`:387`). **`saveAttempt()` in `src/lib/indexedDb.ts:108` has ZERO callers in `src/`** — the requirement's IndexedDB persistence is not implemented. |
| 8.2 Supabase sync non-blocking `try/catch` | **PASS** | `void saveTestAttempt(toNewTestAttempt(record), profile).catch(() => {})` (`:390`); `submitTest` never awaits it. |
| 8.3 navigate to `/analysis/${attemptId}` right after local persistence | **PASS (small latency)** | `navigate('/analysis/' + record.attemptId, { replace: true })` after `saveAttemptRecord`; `await exitFullscreen()` sits in between, adding bounded latency only. |

### Additional defects found (not numbered in REQ-1…8)

| ID | Defect | Where | Impact |
| --- | --- | --- | --- |
| A1 | `paper` state is initialised from `testId` **once** (`useState(() => getPaperById(testId))`) and the effect early-returns `if (paper)` — navigating `/test/A` → `/test/B` on the same mounted route keeps rendering **paper A**. | `routes/TestRunner.tsx:11-19` | Wrong paper served (a real "skip the test you started" bug). |
| A2 | Recovery CTA points at the sample paper, not the bank. | `routes/TestRunner.tsx` `TestNotFound` (`~:66-72`) | Contradicts REQ-1.4. |
| A3 | `submittingRef` has no `finally` reset. | `components/cbt/TestRunner.tsx:361+` | A single throw bricks submitting. |
| A4 | `replaceState` strips **all** query params. | `components/cbt/TestRunner.tsx:124` | Drops unrelated params (e.g. deep links). |
| A5 | Persist writes localStorage every second. | `components/cbt/TestRunner.tsx:149-154` | ~10 800 writes/exam; throttling is a nice-to-have, not a REQ. |
| A6 | Empty planned sections are rendered (disabled) rather than omitted. | `components/cbt/TestRunner.tsx` tabs | REQ-4.2 divergence (also listed above). |

---

## 2. Target State Machine & Pure Logic Contracts

All new logic goes into **existing** `src/lib/` modules (no new stateful modules, no new components). Everything below is pure and importable by Vitest.

### 2.1 Lifecycle (`src/lib/session.ts`)

```ts
export type ExamPhase = "loading" | "ready" | "running" | "submitting" | "submitted";

export interface BootInput {
  paper: Paper;
  /** Raw `location.search`, e.g. "?fresh=1" (never read window inside lib). */
  search: string;
  now: number;
  /** Injected so tests never touch localStorage. */
  readSession: (paperId: string) => TestSession | null;
}

export interface BootResult {
  /** Session to hand to the runner (fresh or resumed). */
  session: TestSession;
  phase: Extract<ExamPhase, "ready" | "running">;
  timeLeft: number;
  /** True when `?fresh=1` wiped a stored record (caller must also clear storage). */
  wiped: boolean;
  resumeCandidate: TestSession | null;
}

export function parseFreshFlag(search: string): boolean;
export function bootExam(input: BootInput): BootResult;
```

Contract:
- `parseFreshFlag` recognises only `fresh=1` (URLSearchParams, not string matching).
- `bootExam` ordering: `wiped` → resume candidate → fresh session. A `?fresh=1` boot never returns a `resumeCandidate`.
- Remaining seconds are always `clamp(0, round((endsAt - now)/1000))`; an expired stored session is never resumable.

```ts
/** Pure: partial-second flush used by nav, section switch and submit. */
export function flushActiveQuestion(
  session: TestSession,
  elapsedSec: number,
  questionId: string | undefined,
  seconds = 1,
): TestSession;

/** Pure: submitted snapshot (status, submittedAt, remaining, flushed tail). */
export function finalizeSession(
  session: TestSession,
  now: number,
  elapsedSec: number,
): TestSession;

export function canTick(input: {
  phase: ExamPhase;
  session: TestSession | null;
  timeLeft: number | null;
  questionCount: number;
}): boolean;

export function shouldAutoSubmit(input: {
  phase: ExamPhase;
  timeLeft: number | null;
  questionCount: number;
}): boolean;

/**
 * Throttled persistence gate (correction v2, A5): a periodic save is allowed
 * at most once every `minIntervalMs` (default 5 000) while running, or
 * immediately when `force` is true (answer, navigation, mark, clear,
 * `pagehide`, submit).
 */
export function shouldPersistSession(input: {
  phase: ExamPhase;
  timeLeft: number | null;
  lastPersistedAt: number;
  now: number;
  minIntervalMs?: number;
  force?: boolean;
}): boolean;

export function hydrateSession(
  raw: unknown,
  paperId: string,
  now: number,
): TestSession | null;
```

`finalizeSession` must be idempotent: `finalizeSession(finalizeSession(s))` yields the same `status`, `submittedAt` and `remainingSeconds`.

### 2.2 Scoring (`src/lib/scoring.ts`)

```ts
export interface ScoreSplit {
  positiveScore: number;
  marksLost: number; // magnitude, always >= 0
  netScore: number;
}

/** positiveScore - marksLost === netScore, by construction. */
export function splitScore(result: TestResult): ScoreSplit;

export function scoreIdentityHolds(result: TestResult): boolean;
```

`splitScore` sums `+marks` and `-marks` from `result.results`; both MCQ and numerical use `QUESTION_MARKING` unchanged.

### 2.3 Telemetry (`src/lib/attempts.ts`)

```ts
/** Per-bucket marks for the six 30-minute windows (REQ-7.2). */
export interface IntervalMarkBucket {
  bucket: number;        // 0..5
  attempted: number;
  correct: number;
  incorrect: number;
  positiveScore: number;
  marksLost: number;
  netScore: number;
}

export interface IntervalMarks {
  /** Index 0..5, always length 6. */
  buckets: IntervalMarkBucket[];
  total: IntervalMarkBucket;
}

export function buildIntervalMarks(metrics: QuestionMetric[]): IntervalMarks;

/** Orchestrates the two local writers; injectable so tests never hit IDB. */
export interface AttemptWriters {
  local: (record: AttemptRecord) => void;
  indexedDb: (record: AttemptRecord) => Promise<void>;
}

export function persistAttemptRecord(
  record: AttemptRecord,
  writers: AttemptWriters,
): { local: boolean; indexedDb: Promise<boolean> };
```

Contract: `persistAttemptRecord` runs `writers.local` first (synchronously, never inside a promise), then starts `writers.indexedDb` and resolves `false` on rejection — the caller still navigates. `buildIntervalMarks` requires `answeredBucket`; metrics without one are counted in `total` only.

### 2.4 Paper resolution guard (`src/lib/papers.ts`)

```ts
/** Route guard: a cached paper is only valid for the testId it belongs to. */
export function paperMatchesTestId(paper: Paper | null, testId?: string): boolean;
```

Fixes A1 without a new component. **Correction v2:** the route additionally remounts the runner with `key={paper.paperId}`, so `/test/A` → `/test/B` resets every piece of runner state (session, refs, timers) instead of patching it in place.

### 2.5 Question numbering (`src/lib/sections.ts`)

```ts
/**
 * Global 1..N number per question id: the authored
 * `Question.questionNumber` when present, otherwise the position in the
 * section-ordered list (bundled/custom PDFs and `samplePyq.json`).
 */
export function globalQuestionNumbers(
  questions: Question[],
): Map<string, number>;
```

`Question` gains optional `questionNumber?: number` (`src/types.ts`), mapped from the hosted JSON's `questionNumber` in `src/lib/hostedPapers.ts`. The helper never renumbers a paper that already carries authored numbers, so the runner stays 1-to-1 with `QuestionMetric.questionNumber` even when the section tabs reorder subjects.

---

## 3. Exact File Modification Plan

No new pages and no new components. Every change below edits an existing file; the only new `.tsx` files are **tests**.

| File | Change | Why |
| --- | --- | --- |
| `src/lib/session.ts` | add `ExamPhase`, `parseFreshFlag`, `bootExam`, `flushActiveQuestion`, `finalizeSession`, `canTick`, `shouldAutoSubmit`, `hydrateSession`; `loadSession` delegates to `hydrateSession` | REQ-1.2/1.3, 2.1/2.2/2.3, 7.1; makes boot testable |
| `src/lib/scoring.ts` | add `ScoreSplit`, `splitScore`, `scoreIdentityHolds` | REQ-6.2 |
| `src/lib/attempts.ts` | add `buildIntervalMarks`, `IntervalMarkBucket`, `persistAttemptRecord`, `AttemptWriters` | REQ-7.2, 8.1 |
| `src/lib/papers.ts` | add `paperMatchesTestId` | A1 |
| `src/types.ts` | add optional `questionNumber?: number` to `Question` | C4 |
| `src/lib/hostedPapers.ts` | map the hosted JSON's `questionNumber` onto `Question` | C4 |
| `src/lib/sections.ts` | add `globalQuestionNumbers` | REQ-4.7, C4 |
| `src/lib/indexedDb.ts` | unchanged API; `saveAttempt` finally gets a caller via `persistAttemptRecord` | REQ-8.1 |
| `src/components/cbt/TestRunner.tsx` | consume the pure helpers; **real wall-clock flush** (`lastClockMsRef` + fractional carry) before nav/save/submit; **`catch`-only** `submittingRef` reset; single global `Question No. {n}` label; hide empty section tabs; `+4` for numerical strip; **throttled 5 s save + immediate saves** on answer/nav/mark/clear/`pagehide` | REQ-1.5, 4.2/4.3/4.7, 5.2, 7.1, 8.1, A3, A5, A6 |
| `src/routes/TestRunner.tsx` | reset paper when `testId` changes (`paperMatchesTestId`) **and** remount with `key={paper.paperId}`; recovery CTA → `/pyqs`; still wipe on `?fresh=1` while already mounted | REQ-1.4, 2.2, A1, A2 |
| `src/components/cbt/SubmitConfirmModal.tsx` | per-section rows gain Answered / Not Answered / Marked / Not Visited (derive from `statuses` per section) | REQ-5.4 |
| `src/components/cbt/QuestionPalette.tsx` | unchanged (5 states already correct) | — |
| `src/components/cbt/NumericKeypad.tsx` | unchanged (keypad contract already correct) | — |
| `src/lib/fullscreen.ts`, `src/index.css` | unchanged | — |

**Explicitly NOT created:** no second runner, no new palette/modal, no `TestRunnerV2`, no new route. `components/cbt/TestRunner.tsx` remains the single mounted shell behind `routes/TestRunner.tsx`.

---

## 4. Vitest Test Matrix

Component tests use `@testing-library/react` + `vitest` imports (globals OFF), `environment: "jsdom"`.

| Requirement / bug | Test file | Test case |
| --- | --- | --- |
| REQ-1.3, 2.2, 2.3 | `src/lib/session.test.ts` | `bootExam` with `?fresh=1` returns a fresh session + `wiped: true` and never a `resumeCandidate` |
| REQ-2.3 | `src/lib/session.test.ts` | expired stored session (`endsAt` past) yields a fresh session, never a resume |
| REQ-1.2 | `src/lib/session.test.ts` | `canTick`/`shouldAutoSubmit` false for `phase: "ready" \| "loading"`, zero questions, or `timeLeft === null`; true only for a full running state |
| REQ-2.1, 2.4, 7.1 | `src/lib/session.test.ts` | `flushActiveQuestion` adds the tail second to `timeSpent` + the correct bucket; `finalizeSession` sets `status/submittedAt/remaining`, is idempotent, and zeroes nothing else |
| REQ-6.1, 6.2 | `src/lib/scoring.test.ts` | `splitScore` + `scoreIdentityHolds` on mixed responses; `answeredMarked` scores identically to answered (existing 8 tests stay green) |
| REQ-6.3, 6.4 | `src/lib/scoring.test.ts` | (already covered) zero-attempt `accuracy === 0`; `"36"` vs `"36.0"` equivalence; empty ≠ incorrect |
| REQ-7.2 | `src/lib/attempts.test.ts` | `buildIntervalMarks` returns 6 buckets, per-bucket attempted/correct/incorrect/net marks, bucket 5 clamp, and `total` = sum |
| REQ-8.1 | `src/lib/attempts.test.ts` | `persistAttemptRecord` writes local first, then IDB; IDB rejection resolves `false` and still allows navigation; local throw propagates |
| REQ-5.4 | `src/components/cbt/TestRunner.test.tsx` | `SubmitConfirmModal` shows per-section Answered / Not Answered / Marked / Not Visited |
| REQ-4.2 | `src/components/cbt/TestRunner.test.tsx` | empty sections are not rendered as tabs; non-empty ones are, in the canonical `Mathematics → Physics → Chemistry` tab order (Task 1.16), opening on `Mathematics Single Correct` and advancing flattened `Q1 → Q3 → Q5 → Q7 → Q9 → Q11` across section boundaries |
| REQ-4.3 | `src/components/cbt/TestRunner.test.tsx` | numerical marking strip renders `+4` and `-1.0` |
| REQ-4.7 | `src/components/cbt/TestRunner.test.tsx` | header shows a single integer `Q{n}` per section and never a raw `q.id` |
| REQ-4.5/4.6, 4.8 | `src/components/cbt/TestRunner.test.tsx` | radios + `diagramRef` images render; keypad rejects `1.2.3`, accepts `-1.5`, Clear empties |
| REQ-3.2/3.3, 5.2/5.3 | `src/components/cbt/TestRunner.test.tsx` | Full Screen label flips on `fullscreenchange`; Save & Next advances and keeps the answer; Clear Response reverts to Not Answered |
| A1, A2 | `src/routes/TestRunner.test.tsx` *(one added route-level file)* | cached paper is dropped when `testId` changes (`paperMatchesTestId`); recovery CTA targets `/pyqs` |

Runner-component tests need `replacements` for `useAuth`, `lib/papers`, `lib/supabase` and `lib/mistakesStore` (all `vi.mock`) so no network or IndexedDB is touched.

---

## 5. Design corrections (v2, 2026-12-05)

These four corrections supersede the matching text above wherever they conflict.

### C1 — Real wall-clock delta, no hardcoded `+1 s` (supersedes §2.1 `flushActiveQuestion`, Task 1.4)

```ts
export function flushActiveQuestion(
  session: TestSession,
  questionId: string | undefined,
  /** Whole seconds accumulated since the previous flush; 0 → unchanged. */
  deltaSec: number,
  /** Absolute exam seconds at this flush (used for `intervalBucket`). */
  elapsedSec: number,
): TestSession;
```

- `deltaSec` comes from two refs in `TestRunner.tsx`: `lastClockMsRef` (epoch ms of the last flush) and `clockCarryMsRef` (fractional remainder). The runner computes `(nowMs - lastClockMsRef) / 1000`, takes the whole seconds as `deltaSec`, and keeps the remainder in the carry ref.
- Fast clicking therefore cannot inflate time: skipping through 20 questions in 3 s adds **3 s total**, never `20 s`.
- Ticks flush too: each tick advances `lastClockMsRef` by its own real delta, so a tick and a click can never double-count the same second.
- `deltaSec <= 0` or an unknown `questionId` returns the **same session reference** (no re-render).
- The per-question total and its 30-minute bucket are both incremented by the same `deltaSec`, so `timeSpent` and `intervalStats` can never drift apart.

**C1b — `saveNext` stamps the answer time:** when `hasAnswer(session, questionId)` is true, `saveNext` also sets `answeredAtElapsedSec[questionId] = elapsedSec` before advancing (REQ-5.2 wording).

**C1c — Throttled persistence (A5):** `saveSession` runs at most every **5 s** through `shouldPersistSession`, plus **immediately** on answer change, navigation (Save & Next / Mark & Next / palette jump / section switch), mark toggle, Clear Response, `pagehide`, and submit. REQ-2.1 stays unchanged: no save at all unless `phase === "running"` and `timeLeft > 0`.

### C2 — `submittingRef` reset strictly in `catch` (supersedes Task 1.6)

```ts
try {
  // evaluate → persist local (+ mistates/IDB) → setPhase("submitted")
  await exitFullscreen();
  navigate(`/analysis/${attemptId}`, { replace: true });
} catch {
  submittingRef.current = false;
  setPhase("running");
}
```

There is **no `finally`**. On success `submittingRef.current` stays `true` and `phase` stays `"submitted"` until unmount, so auto-submit cannot refire during the exit/navigate window.

### C3 — Clean remount per paper (supersedes parts of Task 1.2 / 1.10)

- The route renders `<CbtTestRunner key={paper.paperId} ... />`, so `/test/A` → `/test/B` unmounts and remounts cleanly (no stale session, refs or timers).
- `?fresh=1` must still wipe **even when the same `testId` is already mounted**: the bootstrap cannot early-return on `session || resumeCandidate` before checking the fresh flag. A fresh navigation re-boots through `bootExam` and clears storage.

### C4 — Global `Question No. {n}` from a real `Question.questionNumber` (supersedes Task 1.13)

- Add optional `questionNumber?: number` to `Question` in `src/types.ts`, and map it from the hosted JSON's `questionNumber` in `src/lib/hostedPapers.ts` (the JSON already carries one per question and `mapHostedPaper` already sorts by it).
- Add pure `globalQuestionNumbers(questions: Question[]): Map<string, number>` to `src/lib/sections.ts`: it prefers `question.questionNumber` and falls back to `index + 1` over the section-ordered list, so bundled/custom PDFs and `samplePyq.json` (which carry no numbers) still number from 1..N.
- Render `Question No. {numbers.get(currentQuestion.id)}` and delete the redundant `#q{localIndex + 1}` badge. The number is the **global** 1..N position in `orderedQuestions`, matching the Analysis heatmap `Q1`–`Q75` and staying 1-to-1 with `QuestionMetric.questionNumber` even when section tabs reorder subjects.

## 6. Task 1.18 — muted active palette tile + pure white canvas

`QuestionPalette.tsx` deletes the orange circle entirely: the active button is
the plain `h-9 w-9` wrapper with `aria-current="step"` (no `rounded-full`, no
`ring-2 ring-[#FF9800] ring-offset-2`), and `StatusShape` gains `muted` so the
badge shape itself gets `.palette-active-muted` plus
`filter: saturate(0.45) brightness(0.88)` (merged with the shape's own
`clipPath`). Only the current tile is muted.

`TestRunner.tsx` switches every page-level canvas from `bg-[#F6F8FA]` to
`bg-white` (loading, error, no-questions and no-paper screens plus the exam
shell) and adds `bg-white` to the workspace wrapper, `<main>` and the palette
column. `.nta-exam-scope` already sets `background-color: #ffffff`, so the CSS
isolation file is untouched. The palette card keeps its authentic NTA blue tint;
the white column behind it removes every grey strip around and below the card.

### 6.1 Test matrix

| Requirement | Test file | Test case |
| --- | --- | --- |
| REQ-4.10 | `src/components/cbt/TestRunner.test.tsx` | exactly one `button[aria-current="step"]`; its classes contain no `amber`/`orange`/`ring-`/`ring-offset`/`rounded-full`, its inline style contains no ring/outline/box-shadow, and its badge carries `.palette-active-muted` with `saturate(0.45)` |
| REQ-4.11 | `src/components/cbt/TestRunner.test.tsx` | the exam shell, workspace wrapper, `<main>` and palette column all carry `bg-white` and none carries `bg-[#F6F8FA]`/`bg-slate-50`/`bg-gray-50`/`bg-gray-100` |

No route, component or dependency is added; `index.css` and `.nta-exam-scope`
are unchanged.
