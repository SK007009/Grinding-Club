# Design — `04-mistakes-hub` (Mistakes Hub & Revision Notebooks)

**READ-ONLY GAP AUDIT.** No application, API, schema or config file was edited
while writing this document. Only `.specs/04-mistakes-hub/design.md` and
`.specs/04-mistakes-hub/tasks.md` were created.

Audited on **2026-12-07** against `.specs/04-mistakes-hub/requirements.md`
(REQ-1 … REQ-7), `.specs/steering/{product,rules,tech,structure}.md` and every
file on disk that participates in mistakes / revision notebooks.

**Baseline suite before this slice: 15 files / 270 tests, `npm run build` 0.**

> **Decisive finding:** the data layer exists, is already fed on submit, and is
> partially consumed by the Analysis and Clean Re-Attempt screens — but
> **`/mistakes` does not exist**. `src/App.tsx` declares no `/mistakes` route,
> there is no `src/routes/MistakesHub.tsx`, no `MistakesHub.test.tsx`, and no
> `mistakesStore.test.ts`. `AnalysisDashboard.tsx:1472` already renders a
> **dead** `Mistakes Hub →` link to `/mistakes`. Every screen-level clause in
> REQ-2 … REQ-7 therefore fails today even where the underlying helper exists.

**Verdict tally — 21 clauses: 1 `PASS`, 8 `PARTIAL`, 12 `FAIL`.**

---

## 1. File inventory (exact paths + line counts on disk)

### 1.1 Mistakes-domain files

| # | Path | Lines | Role today |
| --- | --- | --- | --- |
| 1 | `src/lib/mistakesStore.ts` | 350 | The whole store: `MistakeEntry`, `mistakeId`, `tracksMistake`, `listMistakes`, `getMistake`, `upsertMistakes`, `recordReattemptOutcome`, `DEFAULT_REVISION_NOTEBOOK`, `addToRevisionNotebook`, `updateMistake`, `syncMistakeEntries`, `saveMistakesFromAttempt`, `collectMistakeEntries` |
| 2 | `src/components/cbt/TestRunner.tsx` | 1192 | Feeds the store on submit (`saveMistakesFromAttempt`, line 555) |
| 3 | `src/routes/AnalysisDashboard.tsx` | 1747 | `Solutions & Mistakes` tab: error-tag selector + notebook seed (`ErrorTagSelector`, ~1570–1635), solution rendering (~1362–1545), dead `/mistakes` link at 1472 |
| 4 | `src/routes/ReattemptMode.tsx` | 825 | Per-attempt Clean Re-Attempt: blind reveal gate (~631–700), `recordReattemptOutcome` (381, 396), `addToRevisionNotebook` (403–408) |
| 5 | `src/lib/analytics.ts` | 957 | `buildAnalysis`, `AnalysisQuestion.number`, `percentOrZero` (176), `SolutionBlock` (769), `solutionBlocks` (827) |
| 6 | `src/lib/hostedPapers.ts` | 364 | `resolveQuestionSolution` (178), lazy `loadPaperSolutions` (199), `QuestionSolution.solutionDiagrams` |
| 7 | `src/lib/attempts.ts` | 560 | `QuestionMetric` (46–60) already carries `questionNumber`, `selectedAnswer`, `correctAnswer`, `status`, `timeSec`, `bookmarked` |
| 8 | `src/lib/sections.ts` | 128 | Canonical `SUBJECT_SECTION_ORDER` = Mathematics → Physics → Chemistry (24) |
| 9 | `src/lib/tex.tsx` | 182 | `MathText` / `InlineMathText`, KaTeX `throwOnError: false` |
| 10 | `src/types.ts` | 93 | `Subject`, `QuestionOption.diagramRef` (12–17), `Question.questionNumber?` (20–41) |
| 11 | `src/components/layout/SiteHeader.tsx` | 110 | Brand `GRINDER'S CLUB` (43), `NAV_LINKS` = PYQ / PDF / Analytics only (7–11) |
| 12 | `src/App.tsx` | 64 | Route table — **no `/mistakes`** (1–25) |
| 13 | `src/routes/PyqBank.tsx` | 181 | Target of the zero-mistakes CTA `/pyqs` |
| 14 | `src/routes/UploadPdf.tsx` | 1148 | Target of the zero-mistakes CTA `/upload-pdf` |
| 15 | `src/lib/supabase.ts` | 376 | `Profile`, `isSupabaseConfigured`, client used by `syncMistakeEntries` |
| 16 | `supabase/schema.sql` | 447 | `mistake_entries` + `revision_notebooks` tables, RLS, grants (256–292) |
| 17 | `src/index.css` | 679 | `twilight-*` theme tokens used by every screen |

### 1.2 Existing tests touching this slice

| Path | Lines | Relevant coverage |
| --- | --- | --- |
| `src/routes/AnalysisDashboard.test.tsx` | 725 | mocks `lib/mistakesStore`; error-tag persistence + notebook seed (461–512) |
| `src/routes/ReattemptMode.test.tsx` | 258 | mocks `recordReattemptOutcome` / `addToRevisionNotebook` |
| `src/components/cbt/TestRunner.test.tsx` | 746 | mocks `saveMistakesFromAttempt` |
| `src/lib/analytics.test.ts` | 769 | `solutionBlocks`, `percentOrZero` (shared, not mistakes-specific) |

### 1.3 Files the requirements imply but that DO NOT exist

| Expected | Reality |
| --- | --- |
| `/mistakes` route component | **Missing** — `ls src/routes \| grep -i mistake` → none; `App.tsx` has no route |
| `src/routes/MistakesHub.test.tsx` | **Missing** |
| `src/lib/mistakesStore.test.ts` | **Missing** |
| Notebook CRUD / notebook list query | **Missing** — `revision_notebooks` is schema-only; no client query in `src/` |
| `deleteMistake`, notebook remove | **Missing** — no delete/remove export in `mistakesStore.ts` |
| Mistakes navigation entry | **Missing** — `SiteHeader.NAV_LINKS` (7–11) omits it |

---

## 2. Requirement-by-requirement gap audit

### REQ-1 — Deterministic store hydration, deduplication & persistence

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 1.1 All reads/writes strictly via `mistakesStore.ts`, no inline raw storage parsing | **FAIL** | No `/mistakes` route exists (`src/App.tsx:1-25`). Existing consumers do use the store: `TestRunner.tsx:555`, `AnalysisDashboard.tsx:56-63, 1570-1635`, `ReattemptMode.tsx:27-34, 381-408` | The screen this clause governs is absent. No raw `localStorage`/IndexedDB parsing exists to clean up, so the fix is to build the route on the store only |
| 1.2 Missing/empty/corrupt data degrades to empty state | **PARTIAL** | `getDb` rejects when IndexedDB is unavailable (`mistakesStore.ts:65-81`); `listMistakes` (`:100-104`) and `getMistake` (`:106-111`) have **no** `try/catch`; there is no payload normaliser | No hub-level catch, no `normalizeMistakeEntries` for malformed rows (Supabase `question_snapshot` is `unknown`), so a rejection would surface as an unhandled promise |
| 1.3 Deduplicate by canonical `mistakeId` while preserving tag/notebooks/notes/history | **PASS** | `mistakeId = testId::questionId` (`:83-85`); `upsertMistakes` gets the existing row and spreads it before overwriting only snapshot/status/count/mastery (`:114-151`); `errorTag`, `notebookIds`, `personalNote` survive; `mastered → reattempted` (`:134-137`) | No re-attempt *history* array is kept (only `masteryStatus` + `wrongCount`); merging is untested by any Vitest file today |
| 1.4 Mutations persist and sync non-blockingly; guests stay local-first | **PARTIAL** | `updateMistake` writes IndexedDB (`:230-250`); `addToRevisionNotebook` writes/creates (`:190-227`); cloud mirror exists only in `saveMistakesFromAttempt` (`:295-307`) and its comment admits hub edits are “synced for Pro users on the next submit” (`:229`) | No `deleteMistake`; hub edits never call `syncMistakeEntries`; no UI-level `try/catch` for quota/IDB failures |

### REQ-2 — Revision Notebooks management

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 2.1 Default `Revision Notebook` out of the box with accurate counts | **PARTIAL** | `DEFAULT_REVISION_NOTEBOOK = "revision"` (`mistakesStore.ts:169`); `addToRevisionNotebook` seeds `notebookIds` (`:190-227`) | No notebook-count helper and no screen showing counts |
| 2.2 Filter by notebook, add/remove inside `/mistakes`, custom notebook create/delete | **FAIL** | Only the Analysis button (`AnalysisDashboard.tsx:1595-1615`) and Re-Attempt button (`ReattemptMode.tsx:403-408`) add to the default notebook | No `/mistakes`; no remove-from-notebook; no custom notebook list/create/delete; `revision_notebooks` has no client query |
| 2.3 Items added from Analysis / Re-Attempt appear under Revision Notebook with number, subject, chapter, paper label | **PARTIAL** | `addToRevisionNotebook` creates a record from `RevisionNotebookSeed` (`:175-227`); Analysis passes a full seed (`AnalysisDashboard.tsx:1597-1615`) | Reattempt calls without a seed (`ReattemptMode.tsx:403-408`) so a missing entry returns `null`; `MistakeEntry` stores neither `questionNumber` nor a solution, so the notebook view cannot show a consistent `Q{n}` or solution |

### REQ-3 — Multi-axis filtering, search & summary metrics

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 3.1 Simultaneous Subject (canonical order) + Error Tag + Mastery + Notebook + case-insensitive search | **FAIL** | No hub. `SUBJECT_SECTION_ORDER` exists (`sections.ts:24`) and `ERROR_TAGS` are inline in `AnalysisDashboard.tsx:1550-1556` / `ReattemptMode.tsx:41-47` | No `filterMistakes` helper, no filter UI, no canonical tag constant |
| 3.2 Accurate summary metrics with zero `NaN`/`Infinity` | **FAIL** | `percentOrZero` exists (`analytics.ts:176`) but no mistake summary helper | Total / mastered / pending / notebook / top-tag breakdown do not exist |
| 3.3 Zero-match state with `Reset Filters` | **FAIL** | — | No hub states at all |
| 3.4 Zero-stored-mistakes empty state linking `/pyqs` + `/upload-pdf` | **FAIL** | Both routes exist (`App.tsx:9-28`) but no `/mistakes` screen links them | Missing empty state |

### REQ-4 — Inspection, tagging, notes & safe solution rendering

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 4.1 `Q{questionNumber}` (never `jm_...`), subject/chapter, paper title, error tag, notebook status | **FAIL** | Precedent: `Q{row.number}` in `AnalysisDashboard.tsx:1125`, `row.number` from `metric.questionNumber` (`analytics.ts:404`). `MistakeEntry` (`mistakesStore.ts:30-47`) has **no** `questionNumber`, although `QuestionMetric.questionNumber` exists (`attempts.ts:48`) and `collectMistakeEntries` drops it (`:310-349`) | No card UI; identifier data is not persisted |
| 4.2 Update error tag, toggle notebook, edit note, mark mastered / remove | **PARTIAL** | `updateMistake` accepts `errorTag`, `masteryStatus`, `notebookIds`, `personalNote` (`:230-250`); `recordReattemptOutcome` sets mastery (`:156-166`) | No remove/delete export; no hub UI; edits are not cloud-mirrored |
| 4.3 `MathText` prompts/options/solutions, `solutionBlocks` tables, question/option `diagramRef`, lazy external solutions + `solutionDiagrams`, light frame in Dark Mode | **FAIL** | Strong precedent in `AnalysisDashboard.tsx:1362` (`resolveQuestionSolution`), `1490` (`solutionBlocks`), `1429-1436` (option `diagramRef` in a `bg-white` frame), `1526-1538` (solution diagrams); `loadPaperSolutions` is lazy + cached (`hostedPapers.ts:199-222`) | No hub card. `MistakeSnapshot` stores no inline `solution` (`mistakesStore.ts:23-28`), so custom-PDF mistakes would render an empty solution even with the hosted loader |

### REQ-5 — Blind Revision / Flash-Drill practice mode

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 5.1 Launch blind practice from `/mistakes` (notebook / filtered set / single card) | **FAIL** | `ReattemptMode.tsx` is a per-attempt route (`App.tsx:19-22`) with no mistakes-queue entry point | No hub launch, no single-card drill |
| 5.2 Hide previous answer, official key, solution and solution diagrams until submit/reveal | **PARTIAL** | Re-Attempt hides the key/solution behind `solved?.revealed` (`ReattemptMode.tsx:631-700, 722-760`); the original answer is labelled only after reveal (`:653-680`) | No hub blind mode; the gate exists only inside Re-Attempt |
| 5.3 After reveal, show correctness, persist via `recordReattemptOutcome`, allow tag/notebook update before advancing | **PARTIAL** | `recordReattemptOutcome` (`mistakesStore.ts:156-166`); Re-Attempt persists on reveal (`ReattemptMode.tsx:381-401`) | No streak/history counters; no hub flow |

### REQ-6 — Pagination / performance & storage guardrails

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 6.1 Large banks paginated rather than rendering hundreds of KaTeX cards | **FAIL** | `listMistakes` returns every row reversed (`mistakesStore.ts:100-104`) | No page size, slice or page state |
| 6.2 `QuotaExceededError` caught with an inline warning | **FAIL** | Slice uses IndexedDB only; no `QuotaExceededError` handling in `mistakesStore.ts` or any mistake consumer | IndexedDB `put`/transaction failures are unhandled at the UI layer; the hub must catch and warn |

### REQ-7 — Theme fidelity, brand compliance & non-regression

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 7.1 All `/mistakes` states clean in Dark + Light | **FAIL** | Tokens exist (`index.css:9,62,85-89`) and siblings use them (`AnalysisDashboard`, `ReattemptMode`, `UploadPdf`) | No screen to verify |
| 7.2 `SiteHeader` brand, no logo, no legacy strings, no `.nta-exam-scope` leakage, Slices 1–3 tests unbroken | **PARTIAL** | `SiteHeader.tsx:43` renders `GRINDER'S CLUB` with no `<svg>`; no legacy strings; `.nta-exam-scope` only in the runner scope; `AnalysisDashboard.tsx:1472` links to the missing `/mistakes` | Dead link; `NAV_LINKS` has no Mistakes entry; route absent |

---

## 3. Explicit verifications requested

1. **Store-only I/O.** Today no route reads/writes mistakes outside
   `src/lib/mistakesStore.ts`: `TestRunner` calls `saveMistakesFromAttempt`
   (`:555`), Analysis calls `getMistake`/`updateMistake`/`addToRevisionNotebook`
   (`:1573-1615`), Re-Attempt calls `getMistake`/`recordReattemptOutcome`/
   `addToRevisionNotebook` (`:198-408`). There is **no** raw `localStorage` or
   IndexedDB parsing for mistakes anywhere. Corrupt/absent data: `getDb` rejects
   and consumers use `.catch`, but the store itself never normalises payloads
   and has no delete path.
2. **Notebook seeding/hydration.** `addToRevisionNotebook(id, seed?)`
   (`mistakesStore.ts:190-227`) returns the existing entry, appends
   `"revision"`, or creates one from the seed. Analysis supplies a complete
   seed (`AnalysisDashboard.tsx:1597-1615`) with statement/options/key/diagram.
   Re-Attempt supplies no seed (`ReattemptMode.tsx:403-408`) and silently does
   nothing when the entry is absent. Nothing renders the notebook because
   `/mistakes` is missing; `MistakeEntry` lacks `questionNumber` and `solution`.
3. **Filtering.** None of the five axes exists. There is no filter helper, no
   `Reset Filters`, and no zero-match state; the zero-mistakes `/pyqs` +
   `/upload-pdf` CTAs are absent because the screen is absent.
4. **Identifiers and solutions.** `Q{n}` precedent exists
   (`AnalysisDashboard.tsx:1125`) but the persisted mistake lacks the number.
   KaTeX (`tex.tsx`), `solutionBlocks` (`analytics.ts:827`), question/option
   `diagramRef` (`AnalysisDashboard.tsx:1429-1436`) and lazy
   `loadPaperSolutions`/`resolveQuestionSolution` (`hostedPapers.ts:178-222`)
   are all available to reuse; `MistakeSnapshot` currently stores only
   `statement`, `options`, `correctAnswer`, `diagramRef` — no inline solution.
5. **Blind mode.** Only per-attempt `ReattemptMode` exists. Its gate is correct
   (`solved?.revealed` at `:631`, solution at `:722`), and it calls
   `recordReattemptOutcome` on reveal (`:381`). There is no hub-level filtered
   set or single-card drill, and no streak/history counters.
6. **Pagination.** `listMistakes` returns an unbounded array (`:100-104`); no
   page size or slicing exists.
7. **Theme/brand.** `SiteHeader` is compliant (text brand, no icon). The only
   mistakes-brand defect is the dead `/mistakes` link
   (`AnalysisDashboard.tsx:1472`) and the missing nav entry (`SiteHeader.tsx:7-11`).

---

## 4. Pure logic contracts (existing modules, no React/network)

All helpers below are synchronous, pure and deterministic (any timestamp is an
argument, never `Date.now()` inside), so Vitest can pin them exactly.

### 4.1 `src/lib/mistakesStore.ts`

```ts
/** Canonical tags, shared by the hub and the analysis selectors. */
export const ERROR_TAGS: MistakeErrorTag[]; // 5 tags, fixed order

/** Snapshot additions needed for a self-contained hub card. */
export interface MistakeSnapshot {
  statement: string;
  options: QuestionOption[];
  correctAnswer: string;
  diagramRef: string | null;
  /** Authored/global number → `Q{n}`; falls back to 1-based index. */
  questionNumber?: number;
  /** Inline solution so custom-PDF entries render without a sidecar. */
  solution?: string;
}

/**
 * `questionNumber` stays OPTIONAL on the interface so locked Slice 1–3 test
 * mocks (`AnalysisDashboard.test.tsx`, `ReattemptMode.test.tsx`,
 * `TestRunner.test.tsx`) keep compiling untouched. Every writer/normaliser
 * (`collectMistakeEntries`, `addToRevisionNotebook`, `normalizeMistakeEntry`)
 * populates a positive integer, defaulting legacy rows to `1`.
 */
export interface MistakeEntry {
  /* …existing fields… */
  questionNumber?: number;
  reattemptCount?: number;
  correctStreak?: number;
}

export interface MistakeFilters {
  subject: "all" | Subject;
  errorTag: "all" | "untagged" | MistakeErrorTag;
  mastery: "all" | "pending" | "mastered";
  notebook: "all" | "untagged" | string; // "untagged" = notebookIds.length === 0
  search: string;                        // trimmed, case-insensitive
}
export const EMPTY_MISTAKE_FILTERS: MistakeFilters;
export function hasActiveMistakeFilters(filters: MistakeFilters): boolean;

/** Corrupt/unknown rows → `null`; never throws. */
export function normalizeMistakeEntry(raw: unknown): MistakeEntry | null;
export function normalizeMistakeEntries(raw: unknown): MistakeEntry[];

/** Union of prompt, chapter, paper title and personal note, lower-cased. */
export function mistakeSearchText(entry: MistakeEntry): string;
export function filterMistakes(
  entries: readonly MistakeEntry[],
  filters: MistakeFilters,
): MistakeEntry[];

export interface MistakeSummary {
  total: number;
  mastered: number;
  pending: number;      // total - mastered, never negative
  inNotebook: number;   // DEFAULT_REVISION_NOTEBOOK
  byTag: Array<{ tag: MistakeErrorTag | "Untagged"; count: number }>;
  topTag: MistakeErrorTag | "Untagged" | null;
}
export function mistakeSummary(entries: readonly MistakeEntry[]): MistakeSummary; // 0-safe

/** Immutable notebook membership helpers (no DB access). */
export function hasNotebook(entry: MistakeEntry, notebookId?: string): boolean;
export function toggleNotebookMembership(
  entry: MistakeEntry,
  notebookId?: string, // defaults to DEFAULT_REVISION_NOTEBOOK
  now?: number,
): MistakeEntry;
export function notebookCounts(
  entries: readonly MistakeEntry[],
  notebookIds?: readonly string[], // zeros seeded for these, default ["revision"]
): Record<string, number>; // always includes "revision": 0 when empty

/** Lightweight custom notebooks, localStorage-only (no Supabase query). */
export const CUSTOM_NOTEBOOKS_KEY = "gc_custom_notebooks_v1";
export interface CustomNotebook {
  id: string;
  name: string;
  createdAt: number;
}
export function listNotebooks(): CustomNotebook[]; // corrupt/absent → []
export function createCustomNotebook(name: string): CustomNotebook | null;
// trimmed name; null for blank/duplicate name or refused storage
export async function deleteCustomNotebook(id: string): Promise<boolean>;
// DEFAULT_REVISION_NOTEBOOK is undeletable; removes the id from every entry

/** Canonical merge used by `upsertMistakes` (dedupe by `id`). */
export function mergeMistakeEntry(
  existing: MistakeEntry | undefined,
  incoming: MistakeEntry,
): MistakeEntry; // preserves errorTag/notebookIds/personalNote, increments wrongCount

export const MISTAKE_PAGE_SIZE = 12;
export interface MistakePage<T> {
  items: T[];
  page: number;      // clamped 1..pageCount
  pageCount: number; // >= 1
  total: number;
}
export function paginateMistakes<T>(
  items: readonly T[],
  page: number,
  pageSize?: number,
): MistakePage<T>;
```

Async additions in the same module (kept thin, no React):

```ts
export async function deleteMistake(id: string): Promise<boolean>; // false on storage failure
export async function removeNotebookMembership(
  id: string,
  notebookId?: string,
): Promise<MistakeEntry | null>; // uses toggleNotebookMembership
```

### 4.2 Reused, unchanged

- `solutionBlocks` / `SolutionBlock` — `src/lib/analytics.ts:769,827`
- `loadPaperSolutions` / `resolveQuestionSolution` — `src/lib/hostedPapers.ts:178,199`
- `SUBJECT_SECTION_ORDER` — `src/lib/sections.ts:24`
- `MathText` / `InlineMathText` — `src/lib/tex.tsx`
- `SiteHeader` — `src/components/layout/SiteHeader.tsx`

---

## 5. Exact file modification plan (no duplicates, no new dependencies)

| File | Change | Tasks |
| --- | --- | --- |
| `src/lib/mistakesStore.ts` | Snapshot/entry `questionNumber` + inline `solution`; `ERROR_TAGS`; normalisers; filter/search; summary; notebook helpers; `mergeMistakeEntry` refactor; `deleteMistake` / `removeNotebookMembership`; pagination | 4.1–4.6 |
| `src/routes/MistakesHub.tsx` | **New file only because no `/mistakes` component exists** (`App.tsx` has no route; `ls src/routes` has no mistake file). Summary header, filter bar, notebook selector, card list, blind panel, empty/filtered-empty/paginated states. All UI inline — no new component file | 4.7–4.11 |
| `src/App.tsx` | Mount one `/mistakes` route (no other route touched) | 4.7 |
| `src/components/layout/SiteHeader.tsx` | Add `MISTAKES` to `NAV_LINKS` (text only, no icon) | 4.7 |
| `src/routes/AnalysisDashboard.tsx` | **No change required**; its `/mistakes` link starts resolving once the route is mounted (verified target path) | — |
| `src/routes/ReattemptMode.tsx` | **No change required**; blind gate and `recordReattemptOutcome` are the precedent, not a duplicate | — |
| `src/lib/analytics.ts` | **No change required**; `solutionBlocks` and `percentOrZero` are reused | — |
| `src/lib/hostedPapers.ts` | **No change required**; lazy loader + resolver are reused | — |
| `src/types.ts` | **No change required** (`MistakeEntry` lives in the store module) | — |
| `supabase/schema.sql` | **No change**; `mistake_entries` and `revision_notebooks` already exist with RLS | — |
| New test files | `src/lib/mistakesStore.test.ts`, `src/routes/MistakesHub.test.tsx` (neither exists) | all |

**No new page/route beyond the missing `/mistakes`; no new component file; no
new npm dependency; no change to `TestRunner`, `AnalysisDashboard`,
`ReattemptMode`, `analytics`, `hostedPapers` or the schema.**

---

## 6. Vitest test matrix

Harness: `globals: false`, explicit `vitest` imports, `afterEach(cleanup)`,
`localStorage.clear()` in `beforeEach`. Store tests use fake IndexedDB-free pure
helpers; any async store test stubs `idb` at module level, never the network.

| Req / invariant | File | Cases |
| --- | --- | --- |
| REQ-1.2 | `mistakesStore.test.ts` | `normalizeMistakeEntries(null / "garbage" / {} / [{}])` → `[]`; one malformed row among valid rows is dropped; a valid row keeps `questionNumber`, `solution`, `notebookIds` |
| REQ-1.3 | `mistakesStore.test.ts` | `mergeMistakeEntry` preserves `errorTag`, `notebookIds`, `personalNote`; increments `wrongCount`; `mastered → reattempted`; keeps `questionNumber` |
| REQ-1.1 / 1.4 / 6.2 | `MistakesHub.test.tsx` | hub reads via mocked `listMistakes`; a rejected `listMistakes` renders the empty state, not a crash; a rejected `updateMistake` shows an inline warning |
| REQ-2.1 | `mistakesStore.test.ts` | `notebookCounts([])` → `{ revision: 0 }`; counts multiple notebooks |
| REQ-2.2 | `mistakesStore.test.ts` + `MistakesHub.test.tsx` | `toggleNotebookMembership` adds/removes `"revision"` without touching other fields; filter `notebook: "revision"` selects exactly those; hub toggle calls `updateMistake` |
| REQ-2.3 | `MistakesHub.test.tsx` | seeded entry (from Analysis seed shape) renders under Revision Notebook with `Q3`, subject, chapter, paper title |
| REQ-3.1 | `mistakesStore.test.ts` + route | combined subject + tag + mastery + notebook + search narrows to the expected id; search matches prompt/chapter/title/note case-insensitively; Subject options render Mathematics → Physics → Chemistry |
| REQ-3.2 | `mistakesStore.test.ts` | empty summary is all zeros (no `NaN`/`Infinity`); mixed list yields mastered/pending/inNotebook/byTag/topTag |
| REQ-3.3 | `MistakesHub.test.tsx` | zero-match with stored rows shows filtered-empty + `Reset Filters`; clicking resets every axis and restores rows |
| REQ-3.4 | `MistakesHub.test.tsx` | zero rows renders links to `/pyqs` and `/upload-pdf` |
| REQ-4.1 | `mistakesStore.test.ts` + route | `collectMistakeEntries` stores `metric.questionNumber`; card label is `Q7` and never contains `jm_` |
| REQ-4.2 | `MistakesHub.test.tsx` | tag click → `updateMistake(id, { errorTag })`; note save → `{ personalNote }`; mastered → `{ masteryStatus: "mastered" }`; delete → `deleteMistake(id)` + row removed |
| REQ-4.3 | `MistakesHub.test.tsx` | prompt renders via `MathText` mock; a pipe-table solution renders a `<table>` (real `solutionBlocks`); question and option `diagramRef` render `<img>`; `loadPaperSolutions` called lazily with the mistake `testId`; solution frame carries a light background class in dark theme |
| REQ-5.1/5.2 | `MistakesHub.test.tsx` | `Revise filtered set` and per-card `Revise` open blind mode; before reveal neither correct answer, previous answer, solution text nor solution diagram is in the DOM; after `Reveal` they appear |
| REQ-5.3 | `MistakesHub.test.tsx` | reveal calls `recordReattemptOutcome(id, true/false)`; tag/notebook can be updated before `Next` |
| REQ-6.1 | `mistakesStore.test.ts` + route | `paginateMistakes` clamps page, pageCount ≥ 1; 30 rows render only `MISTAKE_PAGE_SIZE` cards and paging shows the next slice |
| REQ-7.1 | `MistakesHub.test.tsx` | default render carries `twilight-` tokens, no `bg-white` shell; light theme mock renders the same states |
| REQ-7.2 | `MistakesHub.test.tsx` | `Grinder's Club` exactly once via `SiteHeader`; no logo `<svg>` in the header; no `JEE CBT` / `Twilight Mock Tests`; no `.nta-exam-scope`; existing 270 tests stay green |
| Regression | whole suite | `npx vitest run` ≥ 15 files / 270 tests still pass; `npm run build` 0 |

---

## 7. Out of scope / assumptions

- No rewrite of `01-cbt-runner`, `02-analysis-dashboard` or `03-pdf-to-cbt`;
  only their exported helpers are consumed.
- No new npm dependency, chart library or component directory.
- `revision_notebooks` custom CRUD is only implemented if a custom notebook is
  actually surfaced; the default notebook is local (`"revision"`) and custom
  notebooks are treated as extra ids already present in `notebookIds`. The
  existing Supabase table stays untouched (no new client query this slice).
- `MistakeEntry.questionNumber` is additive; legacy IndexedDB rows without it
  normalize to a stable 1-based fallback rather than being dropped.
- Blind mode is rendered inside `MistakesHub.tsx`, not a new route, so the
  runner and Re-Attempt routes stay isolated.
