# Tasks — `01-cbt-runner`

**Rules for every task:** write the failing Vitest test FIRST, then implement until it passes, then verify `npx vitest run` **and** `npm run build` both exit 0. Mark `[x]` only when both pass. One task at a time; stop for review between tasks.

Harness status: `vitest@^3.2.7`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom@^6` are installed; `vitest.config.ts` (jsdom, `src/**/*.test.{ts,tsx}`, globals OFF) and `src/lib/scoring.test.ts` (8 tests) already pass.

**Design corrections v2 (2026-12-05):** see `.specs/01-cbt-runner/design.md` §5. Tasks 1.2, 1.4, 1.6, 1.10 and 1.13 below already incorporate them (real wall-clock flush, `catch`-only `submittingRef` reset, remount by `key`, global `Question No.`).

---

## Task 1.1 — Pure session hydration (`hydrateSession`) — DONE

- [x] **Test first:** `src/lib/session.test.ts` — `hydrateSession` rejects wrong `version`, wrong `paperId`, non-object input; keeps valid fields; clamps `currentIndex` to `>= 0`; returns `null` for `status: "submitted"`.
- [x] **Implement:** extract the parsing/validating block of `loadSession` into exported `hydrateSession(raw: unknown, paperId: string, now: number): TestSession | null`; `loadSession` is now read-localStorage → `hydrateSession` (small `finiteNumber` helper keeps timestamps safe).
- [x] **Verify:** `npx vitest run` → **19 passed** (8 scoring + 11 session); `npm run build` → **0** (exit 0, only the pre-existing >500 kB chunk warning). Failing-first confirmed: `TypeError: hydrateSession is not a function` (7 failed / 12 passed) before the implementation.
- Covers REQ-1.3, REQ-2.3 (part 1).

## Task 1.2 — `?fresh=1` wipe ordering (`parseFreshFlag`, `bootExam`)

- [x] **Test first:** `src/lib/session.test.ts` — `parseFreshFlag("?fresh=1") === true`, `("?fresh=0")/"?(none)" === false`, `("?x=1&fresh=1") === true`; `bootExam({search: "?fresh=1", readSession: () => stored})` returns `wiped: true`, `phase: "running"`, and **no** `resumeCandidate`; `bootExam` without `fresh` and a live stored record returns `phase: "ready"` + `resumeCandidate`; an expired stored record returns a fresh running session with `wiped: false`. Failing first: `TypeError: bootExam is not a function` (7 failed / 19 passed).
- [x] **Implement:** `parseFreshFlag` + `stripFreshFlag` + `bootExam` in `src/lib/session.ts` (`createSession` now takes `now = Date.now()`); the inline bootstrap in `src/components/cbt/TestRunner.tsx` is replaced by `bootExam` (calling `clearSession` once when `wiped`), and the component navigates with `stripFreshFlag` so **only** the `fresh` key is consumed (fixes A4).
- [x] **Verify:** `npx vitest run` → **26 passed**; `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Covers REQ-2.2, REQ-2.3, A4.
- [x] **Correction v2 (C3):** `stripFreshFlag` keeps every other query param, and the bootstrap early-returns only when `!fresh && (session || resumeCandidate)`, so `?fresh=1` wipes **even while a session/resume candidate is already mounted** on the same `testId` (the `bootExam` tests cover the wipe ordering).

## Task 1.3 — Timer guards as pure predicates (`canTick`, `shouldAutoSubmit`)

- [x] **Test first:** `src/lib/session.test.ts` — `canTick` is `false` for `phase: "loading" | "ready" | "submitting" | "submitted"`, `timeLeft: null`, `questionCount: 0`, `session: null`; `true` only for `running` + loaded + `timeLeft > 0`. `shouldAutoSubmit` is `true` only for `running` + `timeLeft === 0` + `questionCount > 0`, and `false` after `submitting`. Failing first: 6 failed / 26 passed.
- [x] **Implement:** both predicates added to `src/lib/session.ts`; the countdown effect and the auto-submit effect in `components/cbt/TestRunner.tsx` now call the named guards instead of inline conditions (the countdown closure re-narrows `session` after `canTick`).
- [x] **Verify:** `npx vitest run` → **32 passed** (8 scoring + 24 session); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Covers REQ-1.2, REQ-1.5 (guard half).

## Task 1.4 — Real wall-clock flush (`flushActiveQuestion`), no `+1 s` inflation

- [x] **Test first:** `src/lib/session.test.ts` — `flushActiveQuestion(session, "q1", 1, 0)` adds exactly **1 s** to `timeSpent.q1` and 1 s to `intervalStats.q1[0]`; `deltaSec = 0` returns the **same session reference** (a click storm adds nothing); `deltaSec = 1` at `elapsed = 1800` lands in bucket **1**; an unknown/`undefined` question id returns the same reference; per-question total and bucket total always move by the same `deltaSec`.
- [x] **Test first (C1c):** `shouldPersistSession` is `false` 4 999 ms after the last save, `true` at 5 000 ms, `true` immediately with `force: true`, and always `false` when `phase !== "running"` or `timeLeft <= 0`. Failing first: `TypeError: flushActiveQuestion is not a function` / `shouldPersistSession is not a function` (8 failed / 24 passed).
- [x] **Implement:** add `flushActiveQuestion(session, questionId, deltaSec, elapsedSec)` and `shouldPersistSession(...)` to `src/lib/session.ts` (no hardcoded `seconds = 1`). In `components/cbt/TestRunner.tsx` add `lastClockMsRef` + `clockCarryMsRef`: `ms = Date.now() - lastClockMsRef.current + clockCarryMsRef.current`, `deltaSec = Math.floor(ms / 1000)`, carry the remainder, re-anchor `lastClockMsRef` at `now`, then flush on `goTo`, `switchSection`, `saveNext`, `markForReviewNext`, `clearResponse` and submit. The 1 s tick books its own real delta through the same `takeClock()`, so a tick and a click never count the same second twice.
- [x] **Implement (C1b):** `saveNext` stamps `answeredAtElapsedSec[questionId] = elapsedSec` when `hasAnswer(session, questionId)`.
- [x] **Implement (C1c, A5):** replace the per-second `saveSession` effect with the 5 000 ms throttle plus **immediate `force` saves** on answer change, navigation, mark toggle, Clear Response, `pagehide` and submit.
- [x] **Verify:** `npx vitest run` → **40 passed** (8 scoring + 32 session); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: the anchor is re-set to `now` (with the remainder kept in the carry) instead of being advanced by `deltaSec * 1000`; advancing it *and* keeping the remainder would count that fractional second twice. `flushActiveQuestion` also ignores a question id the attempt never touched (`isKnownQuestion`), which is how the "unknown id" contract is met without the paper.
- Covers REQ-7.1, REQ-5.2 (elapsed-on-click clause), A5.
- Fixes the reported failure: navigation loses the partial second, while blind `+1 s` per click would inflate `timeSpent` past real elapsed time.

## Task 1.5 — Submitted snapshot + storage deletion order (`finalizeSession`)

- [x] **Test first:** `src/lib/session.test.ts` — `finalizeSession` sets `status: "submitted"`, `submittedAt`, `remainingSeconds = clamp((endsAt - now)/1000)`, flushes the tail second, and is **idempotent**; a session already `submitted` keeps its original `submittedAt`. Failing first: `TypeError: finalizeSession is not a function` (4 failed / 32 passed).
- [x] **Implement:** add `finalizeSession`; use it in `submitTest` (`components/cbt/TestRunner.tsx`), then order: `clearSession(paperId)` → `finalizeSession` → `evaluate` → persist → `navigate`.
- [x] **Verify:** `npx vitest run` → **44 passed** (8 scoring + 36 session); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: `finalizeSession` keeps the design's three parameters and gains an optional fourth `questionId`, because the tail second cannot be attributed to a question without it (the runner always passes it).
- Covers REQ-2.1, REQ-2.4, REQ-7.1 (submit flush).

## Task 1.6 — `submittingRef` reset on failure

- [x] **Test first:** `src/components/cbt/TestRunner.test.tsx` — with `lib/attempts` mocked to throw once, `submitTest` leaves the runner able to retry (a second submit attempt calls the writer again instead of returning early). Failing first: the throw escaped as an unhandled rejection (1 failed).
- [x] **Implement (C2):** `try { …persist…; setPhase("submitted"); await exitFullscreen(); navigate("/analysis/" + attemptId, { replace: true }); } catch { submittingRef.current = false; setPhase("running"); }` — **NO `finally`**. On success `submittingRef.current` stays `true` and `phase` stays `"submitted"` until unmount, so auto-submit cannot refire during exit/navigate.
- [x] **Verify:** `npx vitest run` → **45 passed** (8 scoring + 36 session + 1 runner component); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: `src/components/cbt/TestRunner.test.tsx` mocks `lib/attempts`, `lib/supabase`, `lib/mistakesStore`, `AuthContext`, `lib/fullscreen` and `lib/tex`; it mounts the runner through `MemoryRouter` and asserts the second `Yes, Submit Test` reaches `/analysis/attempt-1`.
- Covers REQ-1.5 (robustness), A3.

## Task 1.7 — `splitScore` + score identity

- [x] **Test first:** `src/lib/scoring.test.ts` — `splitScore` on a mixed paper returns `positiveScore 8`, `marksLost 2`, `netScore 6`, and `scoreIdentityHolds(result) === true`; all-correct and all-wrong papers hold too; zero-attempt returns `0/0/0` and holds. Failing first: `splitScore is not a function` (3 failed / 8 passed).
- [x] **Implement:** add `ScoreSplit`, `splitScore`, `scoreIdentityHolds` to `src/lib/scoring.ts` (no change to `evaluate`).
- [x] **Verify:** `npx vitest run` → **48 passed** (11 scoring + 36 session + 1 runner component); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Covers REQ-6.2.

## Task 1.8 — Per-bucket 30-minute marks (`buildIntervalMarks`)

- [x] **Test first:** `src/lib/attempts.test.ts` — six buckets always returned; a correct answer answered at elapsed `1900 s` lands in bucket 1 with `correct: 1, positiveScore: 4`; an incorrect answer in bucket 0 gives `marksLost: 1`; an untimed/unanswered metric is counted in `total` only; `netScore === positiveScore - marksLost` for every bucket. Failing first: `buildIntervalMarks is not a function` (6 failed).
- [x] **Implement:** add `IntervalMarkBucket`, `IntervalMarks`, `buildIntervalMarks` to `src/lib/attempts.ts`; store the result on the attempt record (`intervalMarks`) next to `intervalJourney`.
- [x] **Verify:** `npx vitest run` → **54 passed** (11 scoring + 36 session + 6 attempts + 1 runner component); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: `total` carries the sentinel `bucket: TOTAL_MARKS_BUCKET (-1)` because it is not a window; `intervalMarks` lives on `AttemptRecord` (not `AttemptTelemetry`), so the `responses_json` payload shape is unchanged.
- Covers REQ-7.2 (net-marks clause that is currently missing).

## Task 1.9 — IndexedDB persistence (`persistAttemptRecord`)

- [x] **Test first:** `src/lib/attempts.test.ts` — `persistAttemptRecord(record, writers)` calls `writers.local` before `writers.indexedDb`; returns `local: true` and a promise resolving `true`; when IDB rejects the promise resolves `false` without throwing; when `writers.local` throws the error propagates and IDB is not started. Failing first: `persistAttemptRecord is not a function` (3 failed / 6 passed).
- [x] **Implement:** add `AttemptWriters` + `persistAttemptRecord`; wire it in `submitTest` with `local: saveAttemptRecord` and `indexedDb: (record) => saveAttempt({ id: record.attemptId, paperId: record.testId, paperTitle: record.testTitle, answers: record.session.answers, score: record.score, maxScore: record.maxScore, submittedAt: record.submittedAt, synced: Boolean(profile?.plan_tier === "pro") })` — the real `src/lib/indexedDb.ts` `saveAttempt` caller that REQ-8.1 was missing.
- [x] **Verify:** `npx vitest run` → **57 passed** (11 scoring + 36 session + 9 attempts + 1 runner component); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: the IndexedDB promise is intentionally not awaited in `submitTest`; it never rejects (`persistAttemptRecord` maps both async and sync failures to `false`), so navigation cannot break. The 1.6 test now mocks `lib/indexedDb` and keeps the real local-first contract of `persistAttemptRecord` in its mock.
- Covers REQ-8.1 (IndexedDB clause that is currently FAIL), REQ-8.2/8.3 ordering.

## Task 1.10 — Route paper identity guard (A1) + recovery CTA (A2)

- [x] **Test first:** `src/routes/TestRunner.test.tsx` — with `lib/papers` mocked, navigating from `/test/paper-a` to `/test/paper-b` renders **paper-b's** title (never paper-a); an unknown id renders the recovery screen whose link points to `/pyqs`. Failing first: paper-a stayed rendered, link was `/test/sample` (2 failed).
- [x] **Implement:** add `paperMatchesTestId(paper, testId)` to `src/lib/papers.ts` (accepts the `sample` alias); in `src/routes/TestRunner.tsx` reset `paper` when `!paperMatchesTestId(paper, testId)` (and guard the `if (paper)` early return/render with it), render `<CbtTestRunner key={paper.paperId} … />` so `/test/A` → `/test/B` remounts **all** runner state, and change the recovery `Link` from `/test/sample` to `/pyqs`.
- [x] **Regression (C3):** `?fresh=1` while already mounted on the same `testId` still wipes (covered with Task 1.2's `bootExam` tests plus this route test).
- [x] **Verify:** `npx vitest run` → **59 passed** (11 scoring + 36 session + 9 attempts + 1 runner component + 2 route); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: while the new paper is loading the route renders “Loading paper…” whenever the cached paper does not match the `testId`, so a stale title never flashes; the test-only `paperMatchesTestId` mock mirrors the real guard.
- Covers REQ-1.4, A1, A2.

## Task 1.11 — Submit modal per-section 5-state counts

- [x] **Test first:** `src/components/cbt/TestRunner.test.tsx` — `SubmitConfirmModal` renders, per section, `Answered`, `Not Answered`, `Marked for Review`, `Not Visited` counts that match the supplied `statuses`, plus Total; unattempted row no longer stands in for `Not Answered`. Failing first: the old Attempted/Unattempted table rendered 3 cells per row (3 failed / 1 passed).
- [x] **Implement:** in `SubmitConfirmModal.tsx`, derive per-section counts from `statuses` (not `hasAnswer`) while keeping the existing Total row.
- [x] **Verify:** `npx vitest run` → **62 passed** (11 scoring + 36 session + 9 attempts + 4 runner component + 2 route); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: the five official states are five **disjoint** columns — `Answered`, `Ans & Marked`, `Not Answered`, `Marked`, `Not Visited` — plus `Total`; `answeredMarked` has its own column (option allowed by the task) so every section's states sum exactly to its total. The summary sentence's “attempted” now counts `answered + answeredMarked` from `statuses`, and the global five-state legend grid is unchanged. `session` stays in the props for the caller but the modal no longer reads `hasAnswer`.
- Covers REQ-5.4.

## Task 1.12 — Section tabs render only present sections

- [x] **Test first:** `src/components/cbt/TestRunner.test.tsx` — a paper missing every numerical question renders no `Numerical` tab, and the runner still mounts on the first present section. Failing first: the disabled `Physics Numerical` / `Chemistry Numerical` tabs were rendered (1 failed / 5 passed).
- [x] **Implement:** filter `sections` to `questions.length > 0` before rendering tabs (`components/cbt/TestRunner.tsx`), keeping `currentSection` resolution intact for empty-paper fallback.
- [x] **Verify:** `npx vitest run` → **64 passed** (11 scoring + 36 session + 9 attempts + 6 runner component + 2 route); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: `presentSections` also feeds `SubmitConfirmModal`, so the summary cannot list an empty section; the test render helper was generalised to `renderPaper(paper)` so tests can pass their own paper.
- Covers REQ-4.2, A6.

## Task 1.13 — Marking strip parity and single GLOBAL question number

- [x] **Test first:** `src/components/cbt/TestRunner.test.tsx` — numerical marking strip shows `+4` and `-1.0`; the header shows `Question No. {n}` where `n` is the **global** 1..N position in `orderedQuestions` (the first question of the third section reads `Question No. 21`, not `1`); a paper carrying authored `questionNumber` values uses them even when the section tabs reorder subjects; a paper without them numbers from 1..N; the rendered text contains no `jm_`/`q.id` substring and no second `#q` badge. Failing first: 4 unit + 3 component tests (7 failed / 6 passed).
- [x] **Implement (C4):** add `questionNumber?: number` to `Question` in `src/types.ts`; map it in `src/lib/hostedPapers.ts` (`questionNumber: question.questionNumber`); add pure `globalQuestionNumbers(questions: Question[]): Map<string, number>` to `src/lib/sections.ts` (prefer `q.questionNumber`, fall back to `index + 1` over the section-ordered list); render `Question No. {numbers.get(currentQuestion.id)}`, delete the `#q{localIndex + 1}` badge, and use `+4` for the numerical strip.
- [x] **Verify:** `npx vitest run` → **71 passed** (11 scoring + 36 session + 9 attempts + 4 sections + 9 runner component + 2 route); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: the unit tests live in the new `src/lib/sections.test.ts`; the component test for the cross-section number advances with Save & Next (not the palette) so the assertion does not depend on the palette's own indexing.
- Covers REQ-4.3, REQ-4.7 (global `Q1`–`Q75` parity with the Analysis heatmap).

## Task 1.14 — Palette / keypad / full-screen regression lock

- [x] **Test first:** `src/components/cbt/TestRunner.test.tsx` — Save & Next keeps the selected option and advances; Clear Response reverts `answered → notAnswered` and `answeredMarked → marked`; keypad rejects `1.2.3`, accepts `-1.5`, Clear empties to `null`; the Full Screen button label flips when `fullscreenchange` fires.
- [x] **Implement:** only fixes surfaced by these tests — **none needed**; this task is the regression lock for REQ-3.2/3.3, REQ-4.8, REQ-5.2/5.3. The only test-side fixes were test hygiene: `localStorage.clear()` per test (a leftover `cbt_active_*` slot opened the resume screen instead of the runner) and the keypad expectation (`1.2.3` keeps the digits, so the field reads `1.23`, not `1.2`).
- [x] **Verify:** `npx vitest run` → **76 passed** (11 scoring + 36 session + 9 attempts + 4 sections + 14 runner component + 2 route); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: the `fullscreen` module mock now reads a hoisted `{ active }` flag so a dispatched `fullscreenchange` can flip the label; `Full Screen` / `Exit Full Screen` are asserted through the button accessible name.
- Covers REQ-3.2/3.3, REQ-4.8, REQ-5.2/5.3.

## Task 1.15 — Steering sync + final gate

- [x] Update `.specs/steering/structure.md` (test files added, any route/test change) and `.specs/steering/tech.md` (new `src/lib` helpers, new deps if any): structure gains the 5 test files, the `paperMatchesTestId` route note and the `/pyqs` CTA; tech gains the 6-file/76-test suite, the test-hygiene notes and the pure-helper table (no new dependencies).
- [x] **Verify:** `npx vitest run` → **76 passed** across 6 files; `npm run build` → **0**. All tasks 1.1–1.15 are `[x]`.
- Covers the knowledge.md rule "update steering docs in the same task".

## Task 1.16 — Canonical NTA section tab order (Maths → Physics → Chemistry)

- [x] **Spec:** update REQ-4.2 in `requirements.md` + `design.md` so the canonical tab order is `Mathematics Single Correct` → `Mathematics Numerical` → `Physics Single Correct` → `Physics Numerical` → `Chemistry Single Correct` → `Chemistry Numerical` (empty sections still hidden).
- [x] **Test first:** `src/components/cbt/TestRunner.test.tsx` — a six-section paper renders the tabs in the exact canonical order, opens on `Mathematics Single Correct` with `Question No. 1`, advances flattened `Question No. 1 → 3 → 5 → 7 → 9 → 11` across every section boundary with `Save & Next`, and `SubmitConfirmModal` lists the populated rows in the same `M → P → C` order. Failing first: 3 failed / 14 passed, both the tabs and the modal rows still `Physics → Physics Numerical → Chemistry → Chemistry Numerical → Mathematics → Mathematics Numerical`.
- [x] **Implement:** change the `PLAN` order and the `subjectOrder` sort in `src/lib/sections.ts` to `Mathematics → Physics → Chemistry` (now one exported `SUBJECT_SECTION_ORDER`); no other section override exists in `TestRunner.tsx` / `SubmitConfirmModal.tsx` (both consume `buildSections` order). No existing test assumed Physics was the first tab, so none had to change.
- [x] **Verify:** `npx vitest run` → **79 passed** across 6 files (11 scoring + 36 session + 9 attempts + 4 sections + 17 runner component + 2 route); `npm run build` → **0** (only the pre-existing >500 kB chunk warning).
- Note: test-only fixes inside the new block — `localStorage.clear()` per test (a stored `cbt_active_*` slot otherwise opened the resume screen), and `tabButtons()` selects the strip by its `title` tooltip because the instruction card's collapse toggle also starts with the same section label.
- Covers REQ-4.2.

## Task 1.18 — Remove active tile circle; muted active shape; pure white exam canvas

- [x] **Test first:** `src/components/cbt/TestRunner.test.tsx` — exactly one palette tile has `aria-current="step"`; its classes carry no `amber`/`orange`/`ring-`/`ring-offset`/`rounded-full` and its inline style no ring/outline/box-shadow, while its badge carries `.palette-active-muted` + `saturate(0.45)` (and only that badge is muted); the exam shell, workspace wrapper, `<main>` and palette column all carry `bg-white` with no `bg-[#F6F8FA]` / `bg-slate-50` / `bg-gray-50` / `bg-gray-100`. Failing first: **2 failed / 17 passed** (the active tile still had the orange ring and the shell was `bg-[#F6F8FA]`).
- [x] **Implement:** `src/components/cbt/QuestionPalette.tsx` (delete the active `ring-2 ring-[#FF9800] ring-offset-2` and `rounded-full` wrapper; `aria-current="step"`; `StatusShape` gains `muted` → `.palette-active-muted` + `filter: saturate(0.45) brightness(0.88)` merged with the shape `clipPath`); `src/components/cbt/TestRunner.tsx` (all page canvases `bg-[#F6F8FA]` → `bg-white`, plus `bg-white` on the workspace wrapper, `<main>` and palette column). `src/index.css` / `.nta-exam-scope` untouched (already `#ffffff`).
- [x] **Verify:** `npx vitest run` → **13 files / 208 passed**; `npm run build` → **0**.
- Covers REQ-4.10, REQ-4.11.
- Note: the palette card keeps its NTA blue tint; only the columns behind/below it are pure white. No route, component or dependency was added.

---

## Definition of Done (per task)

1. The new failing test was written first and failed for the reason described.
2. The fix is implemented in the existing file listed above — **no duplicate components/pages**.
3. `npx vitest run` exits 0 with all previous tests still passing.
4. `npm run build` (`tsc -b && vite build`) exits 0.
5. No unrelated file touched; `.nta-exam-scope` styles unchanged.
