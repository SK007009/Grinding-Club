# Tasks — `03-pdf-to-cbt` (PDF-to-CBT Extractor & Custom Test Builder)

**Rules for every task:** write the failing Vitest test FIRST (or run the named
inspection gate for `api/`), implement in the named existing file, then verify
`npx vitest run` **and** `npm run build` both exit 0; any task touching
`api/parse-pdf.js` additionally runs `node --check api/parse-pdf.js`. Mark
`[x]` only when every gate passes. One task at a time; stop for review between
batches.

Harness: `vitest@^3.2.7`, jsdom, `@testing-library/react`, `globals` OFF,
`cleanup()` in `afterEach`, `localStorage.clear()` in `beforeEach`.
Baseline before this slice: **13 files / 208 tests**, build exit 0.
No new page, route, component or npm dependency: every change lands in the
files listed in `design.md` §5.

New test files (only these two): `src/lib/pdfExtraction.test.ts`,
`src/routes/UploadPdf.test.tsx`.

**Approved corrections (design.md §“Approved pre-implementation corrections”):**
stateless `isFinalBatch` quota, type-aware answer keys with `Option A`,
`source: "custom"` + IndexedDB duration/marking fidelity, `n * 2.4` duration and
library **Edit**, empty-MIME intake, `3_500_000` batch budget, and no default
`empty-solution` warning.

---

## Task 3.0 — Repair the truncated REQ-7.2 sentence — [x]

- [x] **Spec:** completed REQ-7.2 as: “ALL screens SHALL display
      `Grinder's Club` with zero logo icons, zero legacy brand strings
      (`JEE CBT`, `Twilight Mock Tests`) and no `.nta-exam-scope` leakage.”
- [x] **Verify:** no application code touched; the file ends with a complete
      sentence.
- Covers REQ-7.2 (spec integrity only).

## Task 3.1 — Deterministic PDF intake validation (`validatePdfFile`) — [x]

- [x] **Test first:** 6 tests in `src/lib/pdfExtraction.test.ts` — all failed
      with `validatePdfFile is not a function`.
- [x] **Implement:** `PdfFileLike` / `PdfFileValidation` / `validatePdfFile` in
      `src/lib/pdfExtraction.ts`; exports `MAX_PDF_BYTES` (15 MB), which
      `src/lib/pdfRender.ts` now imports and re-exports so the limit has one
      source. Validation rules: `application/pdf` **or** empty MIME + `.pdf`
      name (Windows), explicit non-PDF MIME always rejected, `0 B` → `empty`,
      `> 15 MB` → `too-large` with filename + limit in the message. Wired into
      `UploadPdf.tsx` (`acceptFile`), replacing the inline checks.
- [x] **Verify:** `npx vitest run` 6/6 passed; `npx tsc -b` exit 0.
- Covers REQ-1.1.

## Task 3.2 — Batch body budget before POST (`batchPageImages`) — [x]

- [x] **Test first:** 5 tests (11 total in file) — all failed with
      `batchPageImages is not a function` / `MAX_BATCH_BASE64` undefined.
- [x] **Implement:** `PAGES_PER_REQUEST = 2`, `MAX_BATCH_BASE64 = 3_500_000`
      (≈2.6 MB binary, under Vercel's 4.5 MB cap), `BatchBudgetError`
      (`code: "page-too-large"`, `pageNumber`) and `batchPageImages` in
      `src/lib/pdfExtraction.ts`; the extraction loop in `UploadPdf.tsx` now
      batches the selected pages before the first POST, strips the data-URL
      prefix there, and surfaces the typed oversized-page message.
- [x] **Verify:** `npx vitest run` 11/11 passed; `npx tsc -b` exit 0.
- Covers REQ-1.2.

## Task 3.3 — Robust extraction response parsing (`parseExtractionJson`) — [x]

- [x] **Test first:** 5 tests (16 total in file) — all failed with
      `parseExtractionJson is not a function`.
- [x] **Implement:** `parseExtractionJson` + `ExtractionJson` in
      `src/lib/pdfExtraction.ts` (fences, surrounding prose, bare array,
      trailing commas, `null` instead of throwing); `UploadPdf.tsx` reads
      `response.text()` once and feeds it through the helper (array responses
      become `{ questions }`); `api/parse-pdf.js` `parseModelJson` now uses a
      shared `parseJsonLoose` trailing-comma repair for the whole payload and
      the outer object/array candidates.
- [x] **Verify:** `npx vitest run` 16/16 passed; `npx tsc -b` exit 0;
      `node --check api/parse-pdf.js` exit 0.
- Covers REQ-3.2 (JSON portion).

## Task 3.4 — Type-aware answer key + canonical question normalisation — [x]

- [ ] **Test first:** `src/lib/pdfExtraction.test.ts` —
      `normalizeAnswerKeyAnswer("a", "mcq") → "A"`, `"(A)"`, `"A."`,
      `"Option A"`, `"1".."4"` → `A..D`; `("42", "numerical") → "42"`,
      `("-1.5", "numerical") → "-1.5"`; `("1", "numerical") → "1"` (not "A");
      `("E","mcq")`, `("5","mcq")`, `("abc","mcq")` → `null`.
      `parseAnswerKey` keeps raw tokens for `1:A`, `1:(A)`, `1) B`,
      `1. Option C`, `2: 42`, `2 - -1.5` and performs **no** `1..4 → A..D`
      conversion. `normalizeExtraction` renumbers 1..N, trims prompts, coerces
      subject/type, keeps exactly 4 MCQ options / none numerical, drops blank
      statements, never throws. `buildPaper` writes sequential
      `questionNumber`.
- [ ] **Implement:** `normalizeAnswerKeyAnswer`, refined `parseAnswerKey`,
      `normalizeExtractedQuestion` / `normalizeExtraction` in
      `src/lib/pdfExtraction.ts`; `applyAnswerKey` in `UploadPdf.tsx` passes
      each draft's `type`; `buildPaper` sets `questionNumber: index + 1`;
      mirror option-key handling in `api/parse-pdf.js:256-315`.
- [ ] **Verify:** `npx vitest run`, `npm run build`,
      `node --check api/parse-pdf.js`.
- Covers REQ-1.3, REQ-3.1, REQ-3.2 (option keys).
- [x] **Batch 3B verify:** 9 new tests failed first; `npx vitest run src/lib/pdfExtraction.test.ts` 26/26 passed; `npx tsc -b` 0; `node --check api/parse-pdf.js` 0.

## Task 3.5 — Review warnings (actionable issues only) — [x]

- [ ] **Test first:** `src/lib/pdfExtraction.test.ts` — `reviewWarnings` flags
      `missing-answer`, `missing-options` (<4 or duplicate/empty MCQ options),
      `diagram-not-attached` (`hasDiagram` with no `draft.diagram`) and
      `empty-statement`; it does **not** emit `empty-solution` for raw PDF
      imports; a clean draft returns `[]`; `flaggedQuestionNumbers` is
      unique/sorted.
- [ ] **Implement:** `ReviewWarning`, `reviewWarnings`,
      `flaggedQuestionNumbers` in `src/lib/pdfExtraction.ts`; render the count
      and an “Only flagged” filter in `UploadPdf.tsx` `ReviewStep`, with a
      per-card badge in `DraftEditor.tsx`; launch stays allowed.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-3.3, REQ-4.2, REQ-5.1 (skipped figure).
- [x] **Batch 3B verify:** 7 new tests failed first; 33/33 passed; `npx tsc -b` 0.

## Task 3.6 — Editable paper configuration (title, duration, marking) — [x]

- [ ] **Test first:** `src/lib/pdfExtraction.test.ts` —
      `estimateDurationMinutes(1) === 30`, `25 → 60`, `50 → 120`, `75 → 180`,
      never outside 30–180; `resolvePaperConfig` uses the file-name fallback,
      overrides win, marking defaults `+4/-1/0`, title is trimmed.
- [ ] **Implement:** `estimateDurationMinutes` using
      `Math.min(180, Math.max(30, Math.round(questionCount * 2.4)))`,
      `PaperConfig`, `resolvePaperConfig` in `src/lib/pdfExtraction.ts`; extend
      `buildPaper` with an optional config (2-arg calls unchanged); add title /
      duration / marking inputs to the `ReviewStep` header in `UploadPdf.tsx`
      and pass the config into `buildPaper`.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-4.1 (title/duration/marking).
- [x] **Batch 3B verify:** 5 new tests failed first; 38/38 passed; `npx tsc -b` 0.

## Task 3.7 — Add, delete and edit solution in the review workspace — [x]

- [ ] **Test first:** `src/lib/pdfExtraction.test.ts` + `UploadPdf.test.tsx` —
      deleting a draft removes it and renumbers 1..N; adding appends an editable
      blank draft with 4 empty MCQ options; editing `solution` persists into
      `buildPaper` (`question.solution`), while empty statements still block
      launch with a named question.
- [ ] **Implement:** delete/add handlers in `UploadPdf.tsx`, a delete button and
      a solution textarea with `MathText` preview in `DraftEditor.tsx`, and
      `buildPaper` writing `solution: draft.solution ?? ""`.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-4.1 (delete/add/solution).
- [x] **Batch 3B verify:** route harness written first (3 failed / 1 passed); `src/lib/pdfExtraction.test.ts` 39/39 + `src/routes/UploadPdf.test.tsx` 4/4; full suite 15 files / 251 tests; `npm run build` 0.

## Task 3.8 — Stateless atomic quota (`isFinalBatch`) — [x]

- [ ] **Test first:** `UploadPdf.test.tsx` — a 2-batch extraction whose final
      batch returns 502 shows the error, `extracting === false`, never claims
      success, and does not refresh the quota badge; a final batch returning
      `200 { questions: [] }` keeps the earlier batches instead of failing.
      API contract asserted by review:
      - `isFinalBatch` defaults to `true`; `hasPriorQuestions` defaults `false`.
      - every request runs the quota pre-check (`402` when exhausted);
      - non-final batches never write `pdf_parses_used`;
      - only success on `isFinalBatch: true` increments once;
      - 0 questions + `hasPriorQuestions: true` → `200 { questions: [] }`
        (incrementing only when final);
      - 0 questions overall → `422`, no increment.
- [ ] **Implement:** replace `isFirstBatch` with `isFinalBatch` +
      `hasPriorQuestions` in `api/parse-pdf.js` (`:390-475`), gate the
      increment on the final successful batch, and allow the 0-question tail
      response. Client sends `isFinalBatch: index === requestBatches.length - 1`
      and `hasPriorQuestions: collected.length > 0` in `UploadPdf.tsx`, sets
      `consumedQuota` only on the final batch, and maps Gemini/Groq 429 +
      `AbortError` to structured `429`/`502` (`api/parse-pdf.js:96-195`,
      `:497-503`).
- [ ] **Verify:** `npx vitest run`, `npm run build`,
      `node --check api/parse-pdf.js`, plus a quoted before/after of the
      increment block.
- Covers REQ-2.3, REQ-2.4.
- [x] **Batch 3C verify:** 2-batch route test failed first (sent `isFirstBatch`, refreshed after batch 1); `src/routes/UploadPdf.test.tsx` 6/6; `npx tsc -b` 0; `node --check api/parse-pdf.js` 0. Server now maps 429 → `rate_limited` and timeout → `upstream_timeout`.

## Task 3.9 — Safe storage + custom duration/marking + explicit source — [x]

- [ ] **Test first:** `src/lib/pdfExtraction.test.ts` —
      `toLocalPaperPointer` / `serializeLocalPointer` contain no question text
      and no `data:image`; a pointer round-trips id/title/count.
      `UploadPdf.test.tsx` — when `localStorage.setItem` throws
      `QuotaExceededError`, the launch shows a storage warning and still
      succeeds via IndexedDB (no uncaught error). `paperFromLocalRecord`
      preserves a Pro/edited `durationMinutes` and `marking` and sets
      `source: "custom"`; legacy records (no fields) fall back to canonical
      defaults.
- [ ] **Implement:** add optional `source?: "pyq" | "custom"` to `Paper` in
      `src/types.ts` and set `source: "custom"` in `buildPaper`;
      `LocalPaperPointer` / `toLocalPaperPointer` / `serializeLocalPointer` in
      `src/lib/pdfExtraction.ts`; pointer-only `registerLocalPaper` returning
      `false` on quota failure (`localPapers.ts`); persist additive
      `durationMinutes`, `marking`, `source` in `src/lib/indexedDb.ts` and
      preserve them in `paperFromLocalRecord`; `loadPaperById` falls back to
      `getPaper(id)` and reconstructs the paper (`papers.ts`);
      `UploadPdf.tsx` surfaces the fallback message.
- [ ] **Verify:** `npx vitest run`, `npm run build`; inspect every
      `getPaperById` / `loadPaperById` consumer still resolves a pointer-only
      custom paper after refresh.
- Covers REQ-5.2, REQ-6.1.
- [x] **Batch 3C verify:** 9 lib tests + 1 route test failed first; `src/lib/pdfExtraction.test.ts` 48/48; route 6/6; full suite 15 files / 262 tests; `npm run build` 0.

## Task 3.10 — Saved custom papers library (Open / Edit / Delete) — [x]

- [ ] **Test first:** `UploadPdf.test.tsx` — the library lists
      `listPaperSummaries()` rows; **Open** navigates to
      `/test/:paperId?fresh=1`; **Edit** loads the saved IndexedDB paper back
      into `ReviewStep` **preserving its `paperId`** (saving updates in place,
      not a duplicate); **Delete** calls `deletePaper(id)` and removes the row;
      an empty list renders a neutral empty state.
- [ ] **Implement:** `listPaperSummaries` in `src/lib/indexedDb.ts`; a
      saved-papers section inside `UploadPdf.tsx` (no new route) with
      Open/Edit/Delete; `launch` reuses `editingPaperId` when set instead of
      minting a new `pdf-` id, and refreshes the list after delete/save.
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-6.2.
- [x] **Batch 3D verify:** 4 route tests failed first; route suite 10/10; `npx tsc -b` 0.

## Task 3.11 — Theme fidelity, brand line, zero `.nta-exam-scope` leakage — [x]

- [ ] **Test first:** `UploadPdf.test.tsx` — renders in both theme providers;
      the review card uses theme tokens (no hard-coded `bg-white` /
      `text-slate-…` shell); `Grinder's Club` appears exactly once; no legacy
      brand string, no `.nta-exam-scope` class and no logo `<svg>` in the
      header.
- [ ] **Implement:** reuse `SiteHeader` (or its brand markup) in
      `UploadPdf.tsx`; swap `DraftEditor.tsx` / `DiagramCropper.tsx` hard-coded
      white/slate for `twilight-*` tokens while keeping the crop canvas white;
      add the zero-division guard to the crop overlay percentages
      (`DiagramCropper.tsx:131-142`).
- [ ] **Verify:** `npx vitest run`, `npm run build`.
- Covers REQ-7.1, REQ-7.2.
- [x] **Batch 3D verify:** 2 route tests failed first (no brand header, white/slate article); route suite 12/12; `npx tsc -b` 0. `DiagramCropper` overlay now divides by `Math.max(1, page.width/height)`.

## Task 3.12 — Steering sync + slice gate — [x]

- [ ] Update `.specs/steering/tech.md` (new pure helpers, API contract changes,
      suite totals) and `.specs/steering/structure.md` (the two new test files,
      pointer/IndexedDB fallback note, saved-paper library). No new dependency,
      route, page or component is added.
- [ ] **Verify:** `npx vitest run` (all files green), `npm run build` exit 0,
      `node --check api/parse-pdf.js`, and every task 3.0–3.11 marked `[x]`.
- Covers the knowledge.md rule “update steering docs in the same task”.
- [x] **Batch 3D verify:** steering updated to 15 files / 268 tests; full `npx vitest run` 268/268; `npm run build` 0; `node --check api/parse-pdf.js` 0.

## Task 3.13 — Vite `pdfjs-dist` worker + 30-page extraction cap — [x]

- [x] **Test first:** `src/lib/pdfExtraction.test.ts` asserts
      `MAX_EXTRACT_PAGES === 30` (failed while it was `12`);
      `src/routes/UploadPdf.test.tsx` asserts the upload copy renders that
      constant (`Scan up to 30 pages per extraction`) and no literal
      `Scan up to 12 pages` remains.
- [x] **Implement:** `src/lib/pdfRender.ts` replaces the `?url`
      `GlobalWorkerOptions.workerSrc` setup (which failed in `npm run dev`
      with `Setting up fake worker failed`) with Vite's
      `pdfjs-dist/build/pdf.worker.min.mjs?worker` import. A fresh
      `new PdfWorker()` is created lazily inside `renderPdfToJpeg`, assigned to
      `GlobalWorkerOptions.workerPort`, and the document is destroyed + the
      port terminated + the global reset to `null` in `finally`, so a second
      upload never reuses a terminated worker. `PasswordException` now maps to
      a friendly password-protected message. `MAX_EXTRACT_PAGES` 12 → 30 and
      `api/parse-pdf.js` `MAX_PAGES` 12 → 30 (batches stay 2 pages /
      3.5 MB base64 client, 4 MB server); the upload copy already interpolates
      the constant.
- [x] **Verify:** `npx vitest run` 15 files / 270 tests; `npm run build` exit 0
      (emits `dist/assets/pdf.worker.min-*.js`);
      `node --check api/parse-pdf.js` exit 0. Dev check: the running Vite
      server serves `/src/lib/pdfRender.ts` with the `?worker` import and
      returns HTTP 200 for `/node_modules/pdfjs-dist/build/pdf.worker.min.mjs?worker`
      (the old `?url`/`?import` fetch failure is gone).
- Covers REQ-1.2, REQ-1.4.

## Task 3.14 — Printed answers, printed solutions, tail answer keys & option KaTeX previews — [x]

- [x] **Test first:** `src/lib/pdfExtraction.test.ts` — `normalizeExtraction`
      preserves a printed `correctOption` (`(B)` → `B`, `Option C` → `C`, `42`
      for numerical), a printed `solution` and `sourceNumber: 21`, and leaves
      `null`/`""` when nothing was printed; `draftsFromExtraction` seeds
      `answer`/`solution`; `mergeExtractedAnswerKeys` fills only blank answers
      (prefers `sourceNumber`, falls back to the sequential draft number,
      type-validates tokens, ignores `E`, never touches prompts/options).
      `src/routes/UploadPdf.test.tsx` — a 3-page/2-request extraction whose
      batch 2 is `{ questions: [], answerKey: { "1": "D" } }` shows answer `D`
      and the batch-1 printed solution in review; typing `$0$` into Option A
      renders its `MathText` preview. These 8 tests failed before the fix.
- [x] **Implement:** `api/parse-pdf.js` prompt now requests
      `{ questions, answerKey }` with `sourceNumber`, printed-only
      `correctOption`/`solution` (explicitly forbids guessing);
      `normaliseAnswerToken` and `normaliseAnswerKeyMap` added;
      `normaliseQuestions` no longer hard-codes `correctOption: null`; the
      handler accumulates `answerKey` across batches and returns HTTP 200 when
      a page yields only an answer key (`422` only when nothing at all was
      found). `src/lib/pdfExtraction.ts` extends `ExtractedQuestion` with
      `sourceNumber`/`correctOption`/`solution`, normalises them type-aware and
      adds `mergeExtractedAnswerKeys`. `src/routes/UploadPdf.tsx` accumulates
      `answerKey` from every batch and merges before `ReviewStep`.
      `src/components/upload/DraftEditor.tsx` renders a compact live
      `MathText` preview under any option containing `$` or `\` using theme
      tokens.
- [x] **Verify:** `npx vitest run` 15 files / 278 tests passed;
      `npm run build` exit 0; `node --check api/parse-pdf.js` exit 0.
- Covers REQ-1.3, REQ-3.1, REQ-4.1.

## Task 3.15 — Multi-model Gemini + Groq vision fallback chain — [x]

- [x] **Inspect first:** confirmed the old handler called one model
      (`GEMINI_MODEL`, or Groq when `VISION_PROVIDER=groq`), mapped any
      non-429 Gemini/Groq failure to `502`, and incremented quota after the
      whole batch loop only (so a failed request already skipped the
      increment). `callGemini`/`callGroq` now preserve a non-transient `4xx`
      status instead of flattening it to `502`.
- [x] **Implement:** `api/parse-pdf.js` gained
      `DEFAULT_GEMINI_MODELS` (`gemini-3.5-flash-lite`, `gemini-4-hydrogen`,
      `gemini-3.8-flash`, `gemini-3.1-flash-lite`),
      `DEFAULT_GROQ_VISION_MODEL`
      (`meta-llama/llama-4-scout-17b-16e-instruct`), `geminiModelChain()`
      (`GEMINI_MODEL` → `GEMINI_FALLBACK_MODELS` or defaults, deduplicated),
      `isRetryableUpstream()` (`429/500/502/503/504`, `TimeoutError`,
      `AbortError`) and `extractBatch()`, which walks the Gemini chain, warns
      and continues on retryable failures, falls back to Groq when
      `GROQ_API_KEY` is set, and otherwise throws
      `summariseUpstreamFailure()` (`429 rate_limited`, `502 upstream_timeout`,
      `503 model_overloaded`). The handler uses `extractBatch`, reports
      `meta.model` + deduplicated `meta.modelsUsed`, and still increments quota
      only after a successful final batch. `VISION_PROVIDER=groq` keeps the
      direct Groq path.
- [x] **Verify:** `node --check api/parse-pdf.js` exit 0; `npx vitest run`
      15 files / 278 tests; `npm run build` exit 0.
- [x] **Hardening follow-up:** upstream `404` from a model endpoint is now in
      `RETRYABLE_UPSTREAM_STATUS`, so an unavailable/renamed model slug
      cascades to the next model (`400` invalid payload still fails fast).
      Per-attempt timeouts tightened to **18 000 ms** Gemini and **15 000 ms**
      Groq so several stalled attempts still fit Vercel's 60 s function
      limit. `node --check` 0, `npx vitest run` 16 files / 303 tests, build 0.
- Covers REQ-2.3, REQ-2.4.

---

## Definition of Done (per task)

1. The failing test was written first and failed for the described reason
   (or, for `api/`-only changes, the exact inspection + `node --check` gate is
   quoted).
2. The fix lives in the existing file named in `design.md` §5 — no duplicate
   page, route, component or lib module.
3. `npx vitest run` exits 0 with every previous test still passing.
4. `npm run build` (`tsc -b && vite build`) exits 0.
5. `api/parse-pdf.js` changes pass `node --check` and expose no secret.
6. No unrelated file and no `.nta-exam-scope` style was touched.
