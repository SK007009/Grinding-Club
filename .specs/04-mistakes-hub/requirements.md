# Requirements — `04-mistakes-hub` (Mistakes Hub & Revision Notebooks)

## Goal
Lock down `/mistakes` as the unified post-mock mastery workspace for **Grinder's Club**: reliably hydrate and manage all wrong answers, tagged mistakes, and Revision Notebook questions from `src/lib/mistakesStore.ts`, provide fast multi-axis filtering and notebook organization, support blind revision practice with safe KaTeX + Markdown tables + diagram rendering, and maintain strict theme/brand fidelity without regressing locked Slices 1–3.

---

## Acceptance Criteria (EARS)

### REQ-1: Deterministic Store Hydration, Deduplication & Persistence
1. THE SYSTEM SHALL read, write, and delete all mistake and Revision Notebook records strictly through `src/lib/mistakesStore.ts` (never duplicating raw `localStorage` or IndexedDB parsing inline inside route components).
2. WHEN persisted mistake or notebook data is missing, empty, or corrupted JSON, THE SYSTEM SHALL degrade safely to an empty state without throwing unhandled exceptions.
3. WHEN the same question (`paperId` + `questionId`) is logged across multiple attempts or saved from both Analysis (`Solutions & Mistakes`) and Clean Re-Attempt, THE SYSTEM SHALL deduplicate cleanly via canonical `mistakeId` while preserving existing `errorTag`, `notebookIds`, notes, and re-attempt history rather than silently wiping them.
4. ALL mutations (error-tag updates, notebook additions/removals, mastery status toggles, personal notes, and mistake deletions) SHALL persist deterministically across browser refreshes and sync non-blockingly when cloud sync is enabled, without blocking local-first usage for guests.

### REQ-2: Revision Notebooks Management
1. THE SYSTEM SHALL provide the default **`Revision Notebook`** (`DEFAULT_REVISION_NOTEBOOK = "revision"`) out of the box and display accurate question counts per notebook.
2. USERS SHALL be able to filter mistakes by notebook (including `All Mistakes` vs `Revision Notebook` and any custom notebooks if supported), add or remove any mistake from a notebook directly inside `/mistakes`, and—where custom notebooks exist—create or delete custom notebooks safely without deleting the underlying mistake records or removing the default notebook.
3. QUESTIONS added via `+ Add to Revision Notebook` in Slice 2 (`AnalysisDashboard.tsx` or `ReattemptMode.tsx`) SHALL appear immediately under the Revision Notebook view in `/mistakes` with consistent question number, subject, chapter, and source paper label.

### REQ-3: Multi-Axis Filtering, Search & Summary Metrics
1. THE SYSTEM SHALL allow filtering the mistake list simultaneously by:
   - **Subject** (`All`, `Mathematics`, `Physics`, `Chemistry` — canonical order),
   - **Error Tag** (`All`, `Untagged`, and the canonical error tags: `Conceptual Gap`, `Formula Forgotten`, `Silly Mistake`, `Time Pressure`, `Misread Question`),
   - **Mastery / Status** (e.g., `All`, `Unresolved / Needs Review`, `Mastered / Fixed`),
   - **Revision Notebook** selection, and
   - **Search text** (matching question prompt, chapter, paper title, or notes, case-insensitive).
2. THE SYSTEM SHALL display accurate top-level summary metrics (total mistakes, mastered vs pending count, Revision Notebook count, and top error-tag breakdown) with zero `NaN` / `Infinity` values when counts are zero.
3. WHEN active filters yield zero matching questions (while stored mistakes exist), THE SYSTEM SHALL show a clear filtered-empty state with a one-click **`Reset Filters`** action.
4. WHEN the user has zero stored mistakes overall, THE SYSTEM SHALL render an actionable empty state linking directly to `/pyqs` and `/upload-pdf`.

### REQ-4: Mistake Inspection, Error Tagging, Notes & Safe Solution Rendering
1. EACH mistake card SHALL display clean human-readable identifiers (`Q{questionNumber}`, never raw internal `jm_...` IDs as the primary label), subject/chapter badge, source paper title, current error tag, and notebook status.
2. USERS SHALL be able to update the **Error Tag**, toggle **Revision Notebook** membership, edit/save a short **Personal Note / Takeaway**, and mark a mistake as **Mastered** or remove it—all persisted via `src/lib/mistakesStore.ts`.
3. ALL question prompts, options, and solutions SHALL render safely through `MathText` (`KaTeX` with `{ throwOnError: false }`), render Markdown pipe tables through `solutionBlocks` (`src/lib/analytics.ts`), render question/option `diagramRef` images, and lazily resolve external shift solutions + `solutionDiagrams` via `loadPaperSolutions` / `resolveQuestionSolution` (`src/lib/hostedPapers.ts`) inside a readable light-backed frame in Dark Mode.

### REQ-5: Blind Revision / Flash-Drill Practice Mode
1. USERS SHALL be able to launch a **Blind Practice / Revise Filtered Set** session directly from `/mistakes` (for the active notebook or filtered list, or a single mistake card).
2. DURING blind revision, the user's previous wrong answer, official correct answer, full solution, and solution diagrams SHALL remain strictly hidden until the user submits a fresh answer or clicks **Reveal Solution**.
3. AFTER reveal, THE SYSTEM SHALL show whether the fresh attempt was correct, persist the outcome through `recordReattemptOutcome` / `mistakesStore.ts` (updating mastery/streak counts cleanly), and allow updating the error tag or notebook membership before advancing to the next question.

### REQ-6: Pagination / Performance & Storage Guardrails
1. LARGE mistake banks (e.g. 50–500+ items) SHALL stay responsive via pagination or bounded page slices rather than rendering hundreds of heavy KaTeX cards at once.
2. PERSISTING updates to `localStorage` SHALL catch `QuotaExceededError` safely and surface a clear inline warning instead of throwing an uncaught exception.

### REQ-7: Theme Fidelity, Brand Compliance & Non-Regression
1. ALL `/mistakes` states (summary header, filter bar, notebook selector, mistake cards, blind revision view, empty states, and modals) SHALL render cleanly in both Twilight Horizon Dark Mode (`#0B121B`) and Sky-Blue Light Mode (`#EAF5FC`).
2. ALL screens SHALL display `"Grinder's Club"` (via `SiteHeader`) with zero logo icons, zero legacy brand strings (`JEE CBT`, `Twilight Mock Tests`), and zero `.nta-exam-scope` leakage, and SHALL NOT break any locked `01-cbt-runner`, `02-analysis-dashboard`, or `03-pdf-to-cbt` Vitest tests.

---

## Out of Scope for This Slice
- Rewriting locked `01-cbt-runner`, `02-analysis-dashboard`, or `03-pdf-to-cbt` modules (only consume their exported helpers cleanly).
- Building full OAuth flows (`07-auth-and-login`) or Pro checkout (`08-payments-and-pro`).
- Adding new npm dependencies or chart libraries.