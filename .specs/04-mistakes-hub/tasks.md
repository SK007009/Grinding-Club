# Tasks — `04-mistakes-hub` (Mistakes Hub & Revision Notebooks)

**Rules for every task:** write the failing Vitest test FIRST, watch it fail
for the stated reason, then implement in the named existing file, then verify
`npx vitest run` **and** `npm run build` both exit 0. Mark `[x]` only when both
gates pass. One task at a time; stop for review between batches.

Harness: `vitest@^3.2.7`, jsdom, `@testing-library/react`, `globals` OFF,
`cleanup()` in `afterEach`, `localStorage.clear()` in `beforeEach`.

Baseline before Task 4.1: **15 files / 270 tests**, `npm run build` exit 0.
No new npm dependency. The only new route file is `src/routes/MistakesHub.tsx`
because `/mistakes` does not exist on disk (`src/App.tsx:1-25` has no route and
`ls src/routes | grep -i mistake` is empty). No component directory is added:
the hub UI lives in that route file and reuses `SiteHeader`, `MathText`,
`solutionBlocks`, `loadPaperSolutions` and `resolveQuestionSolution`.

Store reads/writes go **only** through `src/lib/mistakesStore.ts`; no route
touches `localStorage` or IndexedDB directly.

New test files (both missing today): `src/lib/mistakesStore.test.ts`,
`src/routes/MistakesHub.test.tsx`.

---

## Task 4.1 — Persist the display identity: `questionNumber` + inline solution — [x]

- [ ] **Test first:** `src/lib/mistakesStore.test.ts` —
      `normalizeMistakeEntry` keeps `questionNumber`/`solution` and
      `normalizeMistakeEntries(null | "garbage" | [{}])` returns `[]`;
      `collectMistakeEntries(paper, attempt)` stores
      `questionNumber: metric.questionNumber` (e.g. 7) and
      `questionSnapshot.solution` from the paper question, never a `jm_…` id.
- [ ] **Implement:** add optional `questionNumber`/`solution` to
      `MistakeSnapshot` and OPTIONAL `questionNumber?: number` to
      `MistakeEntry` (so locked Slice 1–3 mocks compile untouched); write a
      positive integer in `collectMistakeEntries` (from
      `metric.questionNumber`, else the paper 1-based index)
      (`src/lib/mistakesStore.ts:23-47`, `:310-349`) and
      `addToRevisionNotebook` (`:190-227`); add `normalizeMistakeEntry` /
      `normalizeMistakeEntries` (null/corrupt/non-array safe, legacy number →
      `1`) and guard `listMistakes` / `getMistake` so unavailable storage
      resolves to `[]` / `undefined`.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-1.2, REQ-2.3, REQ-4.1.
- [x] **Batch 4A verify:** failed first (missing exports); now green in
      `mistakesStore.test.ts`; full `npx vitest run` 16 files / 303 tests;
      `npm run build` 0.

## Task 4.2 — Canonical dedupe merge + reattempt counters — [x]

- [ ] **Test first:** `src/lib/mistakesStore.test.ts` — `mergeMistakeEntry` on
      an existing row preserves `errorTag`, `notebookIds`, `personalNote`,
      `questionNumber`; increments `wrongCount`; flips `mastered` →
      `reattempted`; fresh snapshot/status/timestamp win; a missing existing
      row returns the incoming entry unchanged.
- [ ] **Implement:** extract the merge body of `upsertMistakes`
      (`src/lib/mistakesStore.ts:114-151`) into pure
      `mergeMistakeEntry(existing, incoming)` (preserves `errorTag`,
      `notebookIds`, `personalNote`, `questionNumber`; increments `wrongCount`;
      `mastered → reattempted`) and call it from the transaction. Add optional
      `reattemptCount` / `correctStreak` to `MistakeEntry`, incremented/reset
      correctly inside `recordReattemptOutcome` (`:156-166`).
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-1.3.
- [x] **Batch 4A verify:** merge/counter tests failed first; green after
      implementation (`upsertMistakes` now delegates to
      `mergeMistakeEntry`).

## Task 4.3 — Multi-axis, case-insensitive filtering — [x]

- [ ] **Test first:** `src/lib/mistakesStore.test.ts` — `ERROR_TAGS` has the
      five canonical tags in order; `filterMistakes` matches on subject,
      `untagged`/tag, pending/mastered, `all`/`untagged`/`"revision"` notebook
      and trimmed case-insensitive search across prompt, chapter, paper title
      and note; five axes combine (AND); `hasActiveMistakeFilters` is false for
      `EMPTY_MISTAKE_FILTERS` and true for any single non-default axis.
- [ ] **Implement:** `MistakeFilters`, `EMPTY_MISTAKE_FILTERS`,
      `hasActiveMistakeFilters`, `mistakeSearchText`, `filterMistakes`,
      `ERROR_TAGS` in `src/lib/mistakesStore.ts`; import
      `SUBJECT_SECTION_ORDER` from `src/lib/sections.ts` for the canonical
      selector order (no new module).
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-3.1.
- [x] **Batch 4A verify:** `ERROR_TAGS` / `MistakeFilters` / `filterMistakes`
      green; search matches prompt, chapter, title and note case-insensitively.

## Task 4.4 — Zero-safe summary metrics — [x]

- [ ] **Test first:** `src/lib/mistakesStore.test.ts` — `mistakeSummary([])`
      returns `{ total: 0, mastered: 0, pending: 0, inNotebook: 0, byTag: [],
      topTag: null }` with no `NaN`/`Infinity`; a mixed list yields mastered,
      pending (`total - mastered`), default-notebook count and descending tag
      breakdown with `topTag`.
- [ ] **Implement:** `MistakeSummary`, `mistakeSummary` in
      `src/lib/mistakesStore.ts` (integer counts only, no division).
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-3.2.
- [x] **Batch 4A verify:** empty summary is all zeros with `topTag: null`;
      mixed counts and tag ordering asserted.

## Task 4.5 — Notebook helpers, custom notebooks, delete and remove — [x]

- [ ] **Test first:** `src/lib/mistakesStore.test.ts` —
      `toggleNotebookMembership` adds then removes `"revision"` (custom ids
      untouched), defaults the id and stamps `updatedAt` from an explicit
      `now`; `notebookCounts([])` → `{ revision: 0 }`;
      `deleteMistake(id)` removes exactly that row; `removeNotebookMembership`
      deletes the id from `notebookIds` and keeps the mistake.
- [ ] **Implement:** `hasNotebook`, `toggleNotebookMembership`,
      `notebookCounts` (pure) plus `deleteMistake` (`Promise<boolean>`),
      `removeNotebookMembership` (thin IndexedDB wrappers) in
      `src/lib/mistakesStore.ts`; `updateMistake` is reused for the remove path.
      Add localStorage custom notebooks (`CustomNotebook`, `listNotebooks`,
      `createCustomNotebook`, `deleteCustomNotebook`) under key
      `"gc_custom_notebooks_v1"` with `try/catch`; the default `"revision"` is
      undeletable and deleting a custom id strips it from every
      `notebookIds` while keeping the mistake rows.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-1.4, REQ-2.1, REQ-2.2, REQ-4.2.
- [x] **Batch 4A verify:** default toggle, counts, delete/remove and the
      `gc_custom_notebooks_v1` lifecycle green; deleting a custom notebook
      strips its id and keeps the row; `"revision"` is undeletable.

## Task 4.6 — Bounded page slices — [x]

- [ ] **Test first:** `src/lib/mistakesStore.test.ts` — `MISTAKE_PAGE_SIZE` is
      a positive integer; `paginateMistakes` clamps page `0`, negative, `NaN`
      and past-the-end to `1..pageCount`; `pageCount ≥ 1` for any input;
      `total` is the full length and `items` never exceeds `pageSize`.
- [ ] **Implement:** `MISTAKE_PAGE_SIZE`, `MistakePage`, `paginateMistakes`
      in `src/lib/mistakesStore.ts`.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-6.1.
- [x] **Batch 4A verify:** `MISTAKE_PAGE_SIZE = 12`; 30 rows → 3 pages with
      invalid pages clamped and `pageCount >= 1`.

## Task 4.7 — Mount `/mistakes` with summary header and true empty state — [x]

- [ ] **Test first:** `src/routes/MistakesHub.test.tsx` — rendering
      `/mistakes` inside `MemoryRouter` shows `SiteHeader`'s `Grinder's Club`
      once and the summary numbers from mocked `listMistakes`; a rejected
      `listMistakes` (IndexedDB unavailable) shows the zero state instead of an
      unhandled error; with zero rows it links to `/pyqs` and `/upload-pdf`.
- [ ] **Implement:** new `src/routes/MistakesHub.tsx` (summary header, loading,
      empty state, `listMistakes` guarded by `try/catch`); mount
      `<Route path="/mistakes" element={<MistakesHub />} />` in
      `src/App.tsx`; add `{ label: "MISTAKES", to: "/mistakes" }` to
      `NAV_LINKS` in `src/components/layout/SiteHeader.tsx`.
- [ ] **Verify:** `npx vitest run`, `npm run build`; the previously dead link
      at `AnalysisDashboard.tsx:1472` now resolves.
- [x] **Batch 4B verify:** the 3 route tests failed first (no route); summary
      counts, IndexedDB rejection → empty state, and `/pyqs` + `/upload-pdf`
      links now green. Full suite 17 files / 315 tests; build 0.
- Covers REQ-1.1, REQ-1.2, REQ-3.4, REQ-7.2.

## Task 4.8 — 5-axis filter bar, custom notebooks, search and `Reset Filters` — [x]

- [ ] **Test first:** `src/routes/MistakesHub.test.tsx` — Subject options
      render in canonical `Mathematics → Physics → Chemistry` order inside an
      `All` option; choosing a subject/tag/mastery/notebook and typing a search
      narrows the visible cards; a zero-match filter set shows the
      filtered-empty state with `Reset Filters`; clicking it clears every axis
      and restores the full list.
- [ ] **Implement:** filter bar + search input in `MistakesHub.tsx`, driven by
      `filterMistakes` / `hasActiveMistakeFilters`, notebook counts from
      `notebookCounts`, and `page` reset on any filter change.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- [x] **Batch 4B verify:** canonical `All → Mathematics → Physics →
      Chemistry`, combined subject + tag + search narrowing, custom notebook
      create/delete, and `Reset Filters` from a zero-match state all green.
- Covers REQ-2.2 (filter), REQ-3.1, REQ-3.3.

## Task 4.9 — Mistake card identity plus tag/note/mastered/delete edits — [x]

- [ ] **Test first:** `src/routes/MistakesHub.test.tsx` — a card shows `Q7`
      (never `jm_…`), subject/chapter, paper title, current tag and notebook
      badge; clicking a tag calls `updateMistake(id, { errorTag })`; saving a
      note calls `updateMistake(id, { personalNote })`; `Mark mastered` calls
      `updateMistake(id, { masteryStatus: "mastered" })`; the notebook button
      calls `updateMistake` with the toggled `notebookIds`; `Delete` calls
      `deleteMistake(id)` and removes the row; a rejected update shows an
      inline warning instead of throwing.
- [ ] **Implement:** card list inside `MistakesHub.tsx` with all edits routed
      through `updateMistake` / `deleteMistake`, non-blocking
      `syncMistakeEntries([updated], profile)` for Pro, and local row-state
      updates after each successful write.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- [x] **Batch 4B verify:** `Q{n}` labels (no `jm_…` ids), tag update +
      `syncMistakeEntries`, note save, mastery toggle, Revision Notebook
      toggle, delete removal and inline warnings on failure all green.
      `AnalysisDashboard` now seeds `questionSnapshot.questionNumber` and
      `.solution`; its existing notebook test asserts both.
- Covers REQ-1.4, REQ-4.1, REQ-4.2.

## Task 4.10 — Safe prompt/option/solution rendering — [x]

- [ ] **Test first:** `src/routes/MistakesHub.test.tsx` — the prompt renders
      through `MathText`; a pipe-table solution renders a real `<table>` from
      `solutionBlocks`; question `diagramRef` and option `diagramRef` render
      `<img>` (never `[Diagram Option A]`); `loadPaperSolutions(testId)` is
      called for the card's paper and `resolveQuestionSolution` output
      (`solution`, `solutionDiagrams`) appears only in the expanded solution;
      the solution frame uses a light-backed class while the card uses
      `twilight-*` tokens.
- [ ] **Implement:** lazy per-testId solutions map in `MistakesHub.tsx`
      (`loadPaperSolutions` once per paper, `null`/404 fallback to snapshot
      text), `solutionBlocks` prose/table renderer, `<img>` for both diagram
      levels, and a `bg-white` figure frame inside the dark card.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- [x] **Batch 4C verify:** 3 tests failed first; `MathText` prompt/options,
      question + option diagrams in `bg-white` figures, lazy
      `loadPaperSolutions(testId)` once, `solutionBlocks` `<table>`,
      `solutionDiagrams` and the inline fallback are green.
- Covers REQ-4.3.

## Task 4.11 — Blind revision drill with a strict reveal gate — [x]

- [ ] **Test first:** `src/routes/MistakesHub.test.tsx` — `Revise filtered set`
      and a card's `Revise` both open the blind panel for the current slice;
      before reveal the DOM contains neither the official key, the previous
      answer, the solution text nor any solution diagram; `Reveal Solution`
      (and a fresh answer + `Check Answer`) reveals them and calls
      `recordReattemptOutcome(id, correct)`; tag and notebook can be updated
      before `Next`, and `Next` moves through the queue to a completion state.
- [ ] **Implement:** blind panel inside `MistakesHub.tsx` reusing the
      `ReattemptMode` gate pattern (`solved?.revealed`), `isCorrectAnswer` for
      scoring, `recordReattemptOutcome` for persistence, and the same
      tag/notebook controls as the card.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- [x] **Batch 4C verify:** 2 tests failed first; pre-reveal DOM carries no
      key, solution or diagram, `Check Answer`/`Reveal Solution` score and
      call `recordReattemptOutcome`, tag/notebook edits persist, and the queue
      completes with `Exit Revision`.
- Covers REQ-5.1, REQ-5.2, REQ-5.3.

## Task 4.12 — Pagination wiring, theme/brand regression, steering sync — [x]

- [ ] **Test first:** `src/routes/MistakesHub.test.tsx` — 30 stored mistakes
      render at most `MISTAKE_PAGE_SIZE` cards; `Next page` shows the remaining
      rows; the page clamps when filters shrink the list; rendering with the
      light theme mock and the dark theme mock both succeed; `Grinder's Club`
      appears once, the header has no `<svg>` logo, and `JEE CBT`,
      `Twilight Mock Tests` and `.nta-exam-scope` are absent.
- [ ] **Implement:** page state + `paginateMistakes` in `MistakesHub.tsx`
      (reset to page 1 on filter/search change, clamp after delete), theme
      tokens only (no hard-coded shell), then update
      `.specs/steering/tech.md` (new pure helpers, suite totals) and
      `.specs/steering/structure.md` (the `/mistakes` route, the two new test
      files, `deleteMistake`/notebook helpers) in the same task.
- [ ] **Verify:** `npx vitest run` (all previous 15 files still green),
      `npm run build` exit 0, and grep confirms no legacy brand string and no
      `.nta-exam-scope` in `MistakesHub.tsx`.
- [x] **Batch 4C verify:** 2 of 3 tests failed first (light-theme/brand was
      already clean); 30 rows render 12 per page, `Next page` advances,
      filtering resets to page 1, deleting the tail row clamps the page, and
      `Revise filtered set` still queues the full 11-row filtered set.
      `bg-white` appears only on diagram `<figure>`s; no legacy brand string
      or `.nta-exam-scope`. Full suite 17 files / 323 tests; build 0.
- Covers REQ-6.1, REQ-7.1, REQ-7.2 and the `knowledge.md` steering rule.

---

## Definition of Done (per task)

1. The failing test was written first and failed for the described reason.
2. The fix lives in the file named in `design.md` §5; the only new app file is
   `src/routes/MistakesHub.tsx`, which replaces the missing `/mistakes` screen
   (no duplicate page, component or route).
3. `npx vitest run` exits 0 with every previous test still passing (baseline
   15 files / 270 tests before Task 4.1).
4. `npm run build` (`tsc -b && vite build`) exits 0.
5. No new npm dependency, no `.nta-exam-scope` style, no direct
   `localStorage`/IndexedDB mistake parsing inside a route.
6. `tasks.md` is marked `[x]` and steering docs are updated in the same task
   whenever a route, helper or suite total changes.
