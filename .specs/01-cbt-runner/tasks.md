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

- [ ] **Test first:** `src/lib/session.test.ts` — `flushActiveQuestion(session, "q1", 1, 0)` adds exactly **1 s** to `timeSpent.q1` and 1 s to `intervalStats.q1[0]`; `deltaSec = 0` returns the **same session reference** (a click storm adds nothing); `deltaSec = 1` at `elapsed = 1800` lands in bucket **1**; an unknown/`undefined` question id returns the same reference; per-question total and bucket total always move by the same `deltaSec`.
- [ ] **Test first (C1c):** `shouldPersistSession` is `false` 4 999 ms after the last save, `true` at 5 000 ms, `true` immediately with `force: true`, and always `false` when `phase !== "running"` or `timeLeft <= 0`.
- [ ] **Implement:** add `flushActiveQuestion(session, questionId, deltaSec, elapsedSec)` and `shouldPersistSession(...)` to `src/lib/session.ts` (no hardcoded `seconds = 1`). In `components/cbt/TestRunner.tsx` add `lastClockMsRef` + `clockCarryMsRef`: `ms = Date.now() - lastClockMsRef.current + clockCarryMsRef.current`, `deltaSec = Math.floor(ms / 1000)`, carry the remainder, advance `lastClockMsRef` by `deltaSec * 1000`, then flush on `goTo`, `switchSection`, `saveNext`, `markForReviewNext`, `clearResponse` and submit. The 1 s tick advances `lastClockMsRef` by its own real delta, so a tick and a click never count the same second twice.
- [ ] **Implement (C1b):** `saveNext` stamps `answeredAtElapsedSec[questionId] = elapsedSec` when `hasAnswer(session, questionId)`.
- [ ] **Implement (C1c, A5):** replace the per-second `saveSession` effect with the 5 000 ms throttle plus **immediate `force` saves** on answer change, navigation, mark toggle, Clear Response, `pagehide` and submit.
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-7.1, REQ-5.2 (elapsed-on-click clause), A5.
- Fixes the reported failure: navigation loses the partial second, while blind `+1 s` per click would inflate `timeSpent` past real elapsed time.

## Task 1.5 — Submitted snapshot + storage deletion order (`finalizeSession`)

- [ ] **Test first:** `src/lib/session.test.ts` — `finalizeSession` sets `status: "submitted"`, `submittedAt`, `remainingSeconds = clamp((endsAt - now)/1000)`, flushes the tail second, and is **idempotent**; a session already `submitted` keeps its original `submittedAt`.
- [ ] **Implement:** add `finalizeSession`; use it in `submitTest` (`components/cbt/TestRunner.tsx:361-396`), then order: `clearSession(paperId)` → `finalizeSession` → `evaluate` → persist → `navigate`.
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-2.1, REQ-2.4, REQ-7.1 (submit flush).

## Task 1.6 — `submittingRef` reset on failure

- [ ] **Test first:** `src/components/cbt/TestRunner.test.tsx` — with `lib/attempts` mocked to throw once, `submitTest` leaves the runner able to retry (a second submit attempt calls the writer again instead of returning early).
- [ ] **Implement (C2):** `try { …persist…; setPhase("submitted"); await exitFullscreen(); navigate("/analysis/" + attemptId, { replace: true }); } catch { submittingRef.current = false; setPhase("running"); }` — **NO `finally`**. On success `submittingRef.current` stays `true` and `phase` stays `"submitted"` until unmount, so auto-submit cannot refire during exit/navigate.
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-1.5 (robustness), A3.

## Task 1.7 — `splitScore` + score identity

- [ ] **Test first:** `src/lib/scoring.test.ts` — `splitScore` on a mixed paper returns `positiveScore 8`, `marksLost 2`, `netScore 6`, and `scoreIdentityHolds(result) === true`; all-correct and all-wrong papers hold too; zero-attempt returns `0/0/0` and holds.
- [ ] **Implement:** add `ScoreSplit`, `splitScore`, `scoreIdentityHolds` to `src/lib/scoring.ts` (no change to `evaluate`).
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-6.2.

## Task 1.8 — Per-bucket 30-minute marks (`buildIntervalMarks`)

- [ ] **Test first:** `src/lib/attempts.test.ts` — six buckets always returned; a correct answer answered at elapsed `1900 s` lands in bucket 1 with `correct: 1, positiveScore: 4`; an incorrect answer in bucket 0 gives `marksLost: 1`; an untimed/unanswered metric is counted in `total` only; `netScore === positiveScore - marksLost` for every bucket.
- [ ] **Implement:** add `IntervalMarkBucket`, `IntervalMarks`, `buildIntervalMarks` to `src/lib/attempts.ts`; store the result on the attempt record (`intervalMarks`) next to `intervalJourney`.
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-7.2 (net-marks clause that is currently missing).

## Task 1.9 — IndexedDB persistence (`persistAttemptRecord`)

- [ ] **Test first:** `src/lib/attempts.test.ts` — `persistAttemptRecord(record, writers)` calls `writers.local` before `writers.indexedDb`; returns `local: true` and a promise resolving `true`; when IDB rejects the promise resolves `false` without throwing; when `writers.local` throws the error propagates and IDB is not started.
- [ ] **Implement:** add `AttemptWriters` + `persistAttemptRecord`; wire it in `submitTest` with `local: saveAttemptRecord` and `indexedDb: (record) => saveAttempt({ id: record.attemptId, paperId: record.testId, paperTitle: record.testTitle, answers: ..., score: record.score, maxScore: record.maxScore, submittedAt: record.submittedAt, synced: Boolean(profile?.plan_tier === "pro") })` (real `src/lib/indexedDb.ts:108` caller).
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-8.1 (IndexedDB clause that is currently FAIL), REQ-8.2/8.3 ordering.

## Task 1.10 — Route paper identity guard (A1) + recovery CTA (A2)

- [ ] **Test first:** `src/routes/TestRunner.test.tsx` — with `lib/papers` mocked, navigating from `/test/paper-a` to `/test/paper-b` renders **paper-b's** title (never paper-a); an unknown id renders the recovery screen whose link points to `/pyqs`.
- [ ] **Implement:** add `paperMatchesTestId(paper, testId)` to `src/lib/papers.ts`; in `src/routes/TestRunner.tsx` reset `paper` when `!paperMatchesTestId(paper, testId)` (and guard the `if (paper)` early return with it), render `<CbtTestRunner key={paper.paperId} … />` so `/test/A` → `/test/B` remounts **all** runner state, and change the recovery `Link` from `/test/sample` to `/pyqs`.
- [ ] **Regression (C3):** `?fresh=1` while already mounted on the same `testId` still wipes (covered with Task 1.2's `bootExam` tests plus this route test).
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-1.4, A1, A2.

## Task 1.11 — Submit modal per-section 5-state counts

- [ ] **Test first:** `src/components/cbt/TestRunner.test.tsx` — `SubmitConfirmModal` renders, per section, `Answered`, `Not Answered`, `Marked for Review`, `Not Visited` counts that match the supplied `statuses`, plus Total; unattempted row no longer stands in for `Not Answered`.
- [ ] **Implement:** in `SubmitConfirmModal.tsx`, derive per-section counts from `statuses` (not `hasAnswer`) while keeping the existing Total row.
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-5.4.

## Task 1.12 — Section tabs render only present sections

- [ ] **Test first:** `src/components/cbt/TestRunner.test.tsx` — a paper missing every numerical question renders no `Numerical` tab, and the runner still mounts on the first present section.
- [ ] **Implement:** filter `sections` to `questions.length > 0` before rendering tabs (`components/cbt/TestRunner.tsx`), keeping `currentSection` resolution intact for empty-paper fallback.
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-4.2, A6.

## Task 1.13 — Marking strip parity and single GLOBAL question number

- [ ] **Test first:** `src/components/cbt/TestRunner.test.tsx` — numerical marking strip shows `+4` and `-1.0`; the header shows `Question No. {n}` where `n` is the **global** 1..N position in `orderedQuestions` (the first question of the third section reads `Question No. 21`, not `1`); a paper carrying authored `questionNumber` values uses them even when the section tabs reorder subjects; a paper without them numbers from 1..N; the rendered text contains no `jm_`/`q.id` substring and no second `#q` badge.
- [ ] **Implement (C4):** add `questionNumber?: number` to `Question` in `src/types.ts`; map it in `src/lib/hostedPapers.ts` (`questionNumber: question.questionNumber`); add pure `globalQuestionNumbers(questions: Question[]): Map<string, number>` to `src/lib/sections.ts` (prefer `q.questionNumber`, fall back to `index + 1` over the section-ordered list); render `Question No. {numbers.get(currentQuestion.id)}`, delete the `#q{localIndex + 1}` badge, and use `+4` for the numerical strip.
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-4.3, REQ-4.7 (global `Q1`–`Q75` parity with the Analysis heatmap).

## Task 1.14 — Palette / keypad / full-screen regression lock

- [ ] **Test first:** `src/components/cbt/TestRunner.test.tsx` — Save & Next keeps the selected option and advances; Clear Response reverts `answered → notAnswered` and `answeredMarked → marked`; keypad rejects `1.2.3`, accepts `-1.5`, Clear empties to `null`; the Full Screen button label flips when `fullscreenchange` fires.
- [ ] **Implement:** only fixes surfaced by these tests (expected: none; this task is the regression lock for REQ-3.2/3.3, REQ-4.8, REQ-5.2/5.3).
- [ ] **Verify:** `npx vitest run` + `npm run build`.
- Covers REQ-3.2/3.3, REQ-4.8, REQ-5.2/5.3.

## Task 1.15 — Steering sync + final gate

- [ ] Update `.specs/steering/structure.md` (test files added, any route/test change) and `.specs/steering/tech.md` (new `src/lib` helpers, new deps if any).
- [ ] **Verify:** `npx vitest run` + `npm run build`, then mark this slice's tasks `[x]` only for tasks whose two gates passed.
- Covers the knowledge.md rule "update steering docs in the same task".

---

## Definition of Done (per task)

1. The new failing test was written first and failed for the reason described.
2. The fix is implemented in the existing file listed above — **no duplicate components/pages**.
3. `npx vitest run` exits 0 with all previous tests still passing.
4. `npm run build` (`tsc -b && vite build`) exits 0.
5. No unrelated file touched; `.nta-exam-scope` styles unchanged.
