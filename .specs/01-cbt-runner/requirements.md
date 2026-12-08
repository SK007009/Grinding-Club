# Requirements — `01-cbt-runner` (NTA CBT Exam Runner)

## Goal
Eliminate intermittent test-skipping, stale session hydration, and broken post-submit navigation while locking down authentic NTA JEE Main UI fidelity, deterministic `+4 / -1 / 0` scoring, and 30-minute interval telemetry under automated Vitest coverage.

---

## Acceptance Criteria (EARS)

### REQ-1: Explicit Lifecycle State Machine & Zero-Skip Guarantee
1. `TestRunner` SHALL manage exam execution through an explicit `phase` state machine: `'loading' | 'ready' | 'running' | 'submitting' | 'submitted'`.
2. WHILE `phase !== 'running'` OR `paperLoaded === false` OR `questions.length === 0`, THE SYSTEM SHALL NOT start the countdown timer or trigger auto-submission.
3. WHEN `/test/:testId` mounts, THE SYSTEM SHALL initialize `timeLeft` as `null` until the paper resolves, and only then initialize `timeLeft` to `(paper.durationMinutes || 180) * 60` (or the validated remaining seconds of a resumed session).
4. IF `loadPaperById(testId)` resolves to `null` or fails to load, THEN THE SYSTEM SHALL render a clear recovery screen with navigation back to `/pyqs` instead of crashing or auto-submitting.
5. WHEN `timeLeft` reaches `0` while `phase === 'running'`, THE SYSTEM SHALL transition to `'submitting'` exactly once (idempotent guard against double-submit).

### REQ-2: Session Persistence, `?fresh=1` Wipe & Resume Integrity
1. THE SYSTEM SHALL persist active, in-progress runs under `cbt_active_<testId>` via `src/lib/session.ts` ONLY while `phase === 'running'` AND `timeLeft > 0`.
2. WHEN the user navigates to `/test/:testId?fresh=1` (from Start Test / Retake / Launch CBT), THE SYSTEM SHALL delete any existing `cbt_active_<testId>` record BEFORE attempting session hydration so stale submitted or expired sessions can never skip the exam window.
3. WHEN the user opens `/test/:testId` without `?fresh=1` AND a valid unexpired `cbt_active_<testId>` record (`timeLeft > 0`) exists, THE SYSTEM SHALL present an explicit `"Resume Previous Session"` vs. `"Start Fresh"` choice instead of silently skipping or silently resetting.
4. WHEN a test is submitted (manually or on timeout), THE SYSTEM SHALL immediately delete `cbt_active_<testId>` before navigating away.

### REQ-3: Default Full-Screen Launch & Header Toggle
1. WHEN the user clicks Start Test / Launch CBT on `/pyqs` or `/upload-pdf`, THE SYSTEM SHALL invoke `enterFullscreen()` inside the click handler (satisfying browser user-gesture rules) inside a `try/catch` so blocked full-screen calls never interrupt test launch.
2. WHILE inside `TestRunner`, THE SYSTEM SHALL render a `"Full Screen"` / `"Exit Full Screen"` toggle button in the dark top header bar alongside Accessibility (`A-` / `A+`) and Screen Magnifier.
3. WHEN the user presses `Esc` or exits full screen via browser controls, THE SYSTEM SHALL listen to `fullscreenchange` and immediately sync the toggle button label back to `"Full Screen"`.
4. WHEN the test is submitted and navigates to `/analysis/:attemptId`, THE SYSTEM SHALL cleanly call `exitFullscreen()`.

### REQ-4: Authentic NTA Visual Isolation & Layout Fidelity (`.nta-exam-scope`)
1. WHILE `/test/:testId` is mounted, THE SYSTEM SHALL isolate the entire runner inside `.nta-exam-scope` with white/blue NTA styling and `Arial, Helvetica, "Liberation Sans", sans-serif` (KaTeX for math), unaffected by global Dark Mode or Sky-Blue Light Mode.
2. THE SYSTEM SHALL render the section header with bold `"Sections"` (left), bold `"Time Left : MM:SS"` (right), and crisp rectangular bordered tabs (`rounded-[3px]`) named `<Subject> Single Correct` and `<Subject> Numerical`, displaying ONLY sections actually present in the loaded paper AND ordering them in the canonical NTA tab order: `Mathematics Single Correct` → `Mathematics Numerical` → `Physics Single Correct` → `Physics Numerical` → `Chemistry Single Correct` → `Chemistry Numerical`. The same canonical order SHALL drive section opening (the runner opens on `Mathematics Single Correct`), the flattened `Save & Next` progression (Mathematics → Physics → Chemistry), and the `SubmitConfirmModal` section rows.
3. THE SYSTEM SHALL render the Question Type & Marking strip showing `Question Type: Single Correct` (or `Numerical`) on the left and `Marks for correct answer: +4 | Negative Marks: -1.0` on the right.
4. THE SYSTEM SHALL render the NTA Section Instructions inside a sharp square-cornered (`rounded-none`), pure white card with a `1px solid #4A4A4A` border, dynamic question count and maximum marks (`sectionCount * 4`), underlined `"according to the following marking scheme"`, and indented italic `Full Marks / Zero Marks / Negative Marks` lines (differentiated for Single Correct vs. Numerical).
5. WHEN rendering MCQ options, THE SYSTEM SHALL display an unboxed vertical list with native-style circular radio buttons (`○` / blue `◉`) directly on the white canvas—with ZERO enclosing rectangular option boxes and ZERO circular `(A)/(B)/(C)/(D)` letter badges.
6. WHEN a question or option includes a non-null `diagramRef`, THE SYSTEM SHALL render `<img src={diagramRef} />` with root-relative paths and NEVER print placeholder text like `[Diagram Option A]`.
7. WHEN rendering question numbers anywhere in the header or palette, THE SYSTEM SHALL display integer `questionNumber` (`1..N`) and NEVER raw string IDs (`jm_2026_...`).
8. WHEN rendering Numerical questions, THE SYSTEM SHALL provide the interactive `NumericKeypad` supporting digits, decimal point, negative sign, Backspace, and Clear.
9. THE SYSTEM SHALL maintain sufficient bottom action bar spacing (`z-30`) so host platform watermarks never obscure `"Mark for Review & Next"` or `"Clear Response"`.
10. THE CURRENT QUESTION PALETTE TILE SHALL be identified by `aria-current="step"` and a muted / greyed-off tint applied to the question badge shape itself (`filter: saturate(0.45) brightness(0.88)`). The tile SHALL carry NO circular ring, border, outline or `box-shadow`, and the wrapper button SHALL NOT be `rounded-full`.
11. THE ENTIRE `.nta-exam-scope` root, main workspace wrapper, left question column and right sidebar column (including the empty space beneath the Question Palette card down to the bottom action bar) SHALL be pure white (`#ffffff` / `bg-white`), with no grey canvas strips (`bg-slate-50`, `bg-gray-50`, `bg-gray-100`, `#F6F8FA`) around or underneath the cards.

### REQ-5: Official 5-State NTA Question Palette & Navigation
1. THE SYSTEM SHALL track all 5 official NTA question states accurately:
   - **Not Visited** (grey square)
   - **Not Answered** (red polygon — visited without saving an answer)
   - **Answered** (green polygon — saved answer via Save & Next)
   - **Marked for Review** (purple circle — marked without an answer)
   - **Answered & Marked for Review** (purple circle with green dot — evaluated during scoring)
2. WHEN the user clicks **Save & Next**, THE SYSTEM SHALL lock the selected answer (if any), update the palette state, record elapsed time + interval bucket, and advance to the next question (wrapping cleanly to the next section on the last question of a section).
3. WHEN the user clicks **Clear Response**, THE SYSTEM SHALL remove the selected MCQ/numerical response for the current question and revert its state to **Not Answered** (or **Marked for Review** if marked).
4. WHEN the user clicks **Submit**, THE SYSTEM SHALL open `SubmitConfirmModal` showing exact per-section counts (Total, Answered, Not Answered, Marked for Review, Not Visited) before finalizing.

### REQ-6: Deterministic Scoring & Math Invariants
1. THE SYSTEM SHALL evaluate every MCQ and Numerical question using `+4` for correct, `-1` for incorrect, and `0` for unattempted (with Answered & Marked for Review evaluated identically to Answered).
2. FOR every submitted attempt, `positiveScore - marksLost === totalScore` MUST hold identically.
3. IF `attempted === 0`, THEN `accuracy` SHALL equal `0` (never `NaN` or `Infinity`).
4. WHEN evaluating Numerical answers, THE SYSTEM SHALL trim whitespace and compare numerically equivalent strings cleanly (e.g., `"36"` and `"36.0"` match; empty string counts as unattempted, never incorrect).

### REQ-7: Per-Question & 30-Minute Interval Telemetry
1. WHILE `phase === 'running'`, THE SYSTEM SHALL accumulate `timeSec` and `visitCount` per question on every navigation, section switch, and final submit (flushing the active question's in-flight timer before saving).
2. THE SYSTEM SHALL record elapsed time across six 30-minute buckets (`bucket = Math.min(5, Math.floor(elapsedSec / 1800))`) in `intervalJourney[0..5]`, storing time spent per bucket, final `answeredBucket`, and per-bucket attempted/correct/incorrect/net marks.

### REQ-8: Local-First Submission, Mistakes Capture & Reliable Analysis Navigation
1. WHEN submission confirms, THE SYSTEM SHALL generate `attemptId = crypto.randomUUID()`, persist the full attempt record locally via `src/lib/attempts.ts` (`cbt_attempts_history` + IndexedDB) FIRST, and auto-upsert wrong/painful/bookmarked questions via `saveMistakesFromAttempt`.
2. THE SYSTEM SHALL run Pro Supabase `test_attempts` sync strictly inside a non-blocking `try/catch` so guest mode, offline networks, or RLS errors NEVER block submission or Analysis navigation.
3. IMMEDIATELY after local persistence succeeds, THE SYSTEM SHALL navigate to `/analysis/${attemptId}` so the Analysis Dashboard loads deterministically from persisted storage.

---

## Out of Scope for This Slice
- Redesigning the Analysis Dashboard charts (`02-analysis-dashboard`).
- Creating `/mistakes` UI (`04-mistakes-hub`).
- Editing PYQ Bank cards (`06-pyq-database`) beyond passing `?fresh=1` + `enterFullscreen()` on Start Test if not already wired.