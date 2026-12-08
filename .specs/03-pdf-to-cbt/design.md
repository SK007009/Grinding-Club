# Design — `03-pdf-to-cbt` (PDF-to-CBT Extractor & Custom Test Builder)

**READ-ONLY GAP AUDIT.** No application file was edited while writing this
document. Only `.specs/03-pdf-to-cbt/design.md` and `tasks.md` were created.

Audited on **2026-12-07** against `.specs/03-pdf-to-cbt/requirements.md`
(REQ-1 … REQ-7), `.specs/steering/{product,rules,tech,structure}.md` and the
files listed in §1. Every line number below was read from the file on disk.

> **Spec defect found while auditing (must be fixed in Task 3.0):**
> `.specs/03-pdf-to-cbt/requirements.md` ends mid-sentence inside **REQ-7.2**
> (`"…zero logo icons and"` — EOF). The audit below treats REQ-7.2 as the
> intended brand clause (display `Grinder's Club`, zero logo icons, zero
> legacy brand strings, no `.nta-exam-scope` leakage) and the task list repairs
> the sentence before implementation.

**Verdict tally — 20 clauses: 3 `PASS`, 12 `PARTIAL`, 5 `FAIL`.**

### Approved pre-implementation corrections (2026-12-07)

1. **Stateless atomic quota.** The 2-page batch loop lives in
   `UploadPdf.tsx`, so `api/parse-pdf.js` replaces `isFirstBatch` with
   `isFinalBatch` (default `true`) plus `hasPriorQuestions` (default `false`).
   Every request still runs the quota pre-check; only `isFinalBatch: true`
   increments after success; a 0-question final batch with
   `hasPriorQuestions: true` returns `200 { questions: [] }`; `422` (with no
   increment) is reserved for 0 questions overall.
2. **Type-aware answer keys.** `parseAnswerKey` returns raw cleaned tokens per
   number; `normalizeAnswerKeyAnswer(raw, type)` maps `a`, `(A)`, `A.`,
   `Option A`, `1..4` → `A..D` only for `mcq`, keeps numerics for `numerical`,
   and returns `null` for invalid tokens (`E`, `5` as MCQ, `abc`).
3. **Custom-paper fidelity.** `Paper` gains `source?: "pyq" | "custom"`;
   `buildPaper` sets `"custom"`; IndexedDB records persist optional
   `durationMinutes`, `marking` and `source`, and `paperFromLocalRecord`
   preserves them (canonical defaults only for legacy rows).
4. **Duration + edit.** `estimateDurationMinutes` is
   `Math.min(180, Math.max(30, Math.round(n * 2.4)))` (25→60, 50→120, 75→180,
   1→30); the saved-paper library offers **Open**, **Edit** (reload into
   `ReviewStep` with the same `paperId` so saving updates in place) and
   **Delete**.
5. **Edge cases.** Empty MIME + `.pdf` is accepted while an explicit non-PDF
   MIME is rejected; `MAX_BATCH_BASE64 = 3_500_000`; `reviewWarnings` flags
   `missing-answer`, `missing-options`, `diagram-not-attached`,
   `empty-statement` and does **not** flag `empty-solution` on raw imports.

---

## 1. File inventory (exact paths + line counts on disk)

| # | Path | Lines | Role |
| --- | --- | --- | --- |
| 1 | `src/routes/UploadPdf.tsx` | 798 | The only `/upload-pdf` screen: dropzone, page range, extraction loop, review step, answer-key paste, launch |
| 2 | `src/lib/pdfExtraction.ts` | 122 | Draft/extraction types, `draftsFromExtraction`, `parseAnswerKey`, `buildPaper`, `MAX_EXTRACT_PAGES` |
| 3 | `src/lib/pdfRender.ts` | 84 | Browser PDF rasterisation (pdfjs), `MAX_PDF_BYTES`, `RenderedPage` |
| 4 | `src/lib/papers.ts` | 81 | Test registry: sample → localStorage PDF pointer → hosted PYQ fetch, `paperMatchesTestId` |
| 5 | `src/lib/localPapers.ts` | 29 | localStorage pointer written by PDF import (whole `Paper` JSON) |
| 6 | `src/lib/indexedDb.ts` | 130 | `jee-cbt` DB: `papers` + `attempts`; `savePaperFromQuestions`, `listPapers`, `deletePaper`, `getPaper` |
| 7 | `src/lib/difficulty.ts` | 316 | `isOfficialPyqPaper` (custom = `pdf-…` id, `source: "custom_pdf"` rejected) + frozen PYQ audit |
| 8 | `src/lib/supabase.ts` | 376 | Auth, `quotaFromProfile`, guest quota, `saveCustomTest` (Pro only), paywall errors |
| 9 | `src/lib/sections.ts` | 128 | Canonical `Mathematics → Physics → Chemistry` ordering + `flattenSections`/`globalQuestionNumbers` |
| 10 | `src/components/upload/DraftEditor.tsx` | 168 | Per-question edit card (subject/type/prompt/options/answer/diagram) + KaTeX preview |
| 11 | `src/components/upload/DiagramCropper.tsx` | 167 | Crop a figure from a rendered page and attach it |
| 12 | `api/parse-pdf.js` | 503 | Serverless extraction: JWT + quota, Gemini/Groq vision, model-output normalisation |
| 13 | `src/context/AuthContext.tsx` | 140 | `session` access token, `profile`, `refreshProfile`, `openAuthModal` |
| 14 | `src/components/paywall/PaywallProvider.tsx` | 61 | Single paywall modal trigger (`showPaywall`) |
| 15 | `src/components/paywall/QuotaPaywallModal.tsx` | 176 | Upgrade/sign-in CTA content |
| 16 | `src/components/account/AccountQuotaCard.tsx` | 198 | Quota display + Pro cloud-sync card (analysis side) |
| 17 | `src/lib/tex.tsx` | 70 | `MathText` / `InlineMathText`, KaTeX `throwOnError: false` |
| 18 | `src/App.tsx` | 64 | Route table (`/upload-pdf` at line 28) |
| 19 | `src/types.ts` | 91 | `Paper` / `Question` schema (**no `source`, no `maxScore` field**) |

Tests on disk for this slice: **none.** No `pdfExtraction.test.ts` and no
`UploadPdf.test.tsx` exist; the 13 suite files cover slices 01/02 only.

---

## 2. Requirement-by-requirement gap audit

### REQ-1 — PDF intake, validation & payload guardrails

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 1.1 `.pdf` only, reject non-PDF / `0 B` / oversized **before any network request** | **PARTIAL** | `UploadPdf.tsx:103-121` (`acceptFile`): size check at `:110` (`MAX_PDF_BYTES` = 15 MB, `pdfRender.ts:6`), type/extension check at `:113-119`; `accept="application/pdf"` at `:508` | `selected.size === 0` is never rejected; the size message hard-codes “15 MB” instead of the constant; the whole validation is inline in the route (untestable without jsdom/pdfjs); an extension-only `.pdf` passes even when the MIME type is wrong |
| 1.2 Deterministic payload/page limit compatible with Vercel body limits, limit + metadata communicated | **PARTIAL** | `MAX_EXTRACT_PAGES = 12` (`pdfExtraction.ts:36`), client 2-page batches (`UploadPdf.tsx:196-230`), server `MAX_PAGES = 12` + `MAX_TOTAL_BASE64 = 4_000_000` (`api/parse-pdf.js:27-28`, `:336-368`); UI text `UploadPdf.tsx:489-500`, `:524-536` | Client never sums the rendered JPEG bytes of a batch before POSTing, so a 2-page batch can exceed the server/body budget and return 413; the 15 MB PDF limit is unrelated to the ~3 MB base64 server budget; no per-file metadata (byte size) shown |
| 1.3 Separate Answer-Key PDF / pasted keys / tail-of-PDF keys merge onto sequential `questionNumber` without overwriting prompts | **PARTIAL** | Pasted key: `parseAnswerKey` (`pdfExtraction.ts:69-90`), `applyAnswerKey` (`UploadPdf.tsx:281-300`), merges only `answer` (`:289-296`). Single-file input only (`UploadPdf.tsx:44`, `:504-514`). Prompt forbids the model from returning answers (`api/parse-pdf.js:90-110`, `correctOption: null` at `:300`) | No separate answer-key PDF path and no tail-of-PDF key extraction; pasted keys only accept `1:A` / `1:42` (no `1:(A)`, `1) A`, ranges); key can be applied before the user fixes questions |
| 1.4 Corrupted / encrypted / zero-question PDF → actionable error, UI not stuck | **PARTIAL** | `renderPdfToJpeg` `try/finally` + `destroy` (`pdfRender.ts:33-83`); route catch + `setFile(null)` (`UploadPdf.tsx:130-134`); server 422 when zero questions (`api/parse-pdf.js:440-446`); client generic throw (`UploadPdf.tsx:235-240`); `finally` always clears `extracting` (`:262-271`) | Encrypted-PDF errors surface pdfjs’ raw `PasswordException` message; zero-question / 413 / timeout all collapse to one generic string; no “try another file” action besides the dropzone |

### REQ-2 — Quota checking & server-side protection

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 2.1 Verify remaining quota before Gemini; show credits | **PASS** | `quota = quotaFromProfile(profile)` + pre-flight `if (!quota.allowed)` (`UploadPdf.tsx:65-66`, `:176-179`); header badge `:378-390`; server re-checks (`api/parse-pdf.js:401-425`) | — (guest is routed to sign-in at `:161-164`, which is acceptable) |
| 2.2 Exhausted quota blocks cleanly with upgrade/sign-in CTA | **PASS** | `UploadPdf.tsx:177-180` → `showPaywall("pdf_limit", quota)`; server 402 + `code: "pdf_limit"` (`api/parse-pdf.js:413-424`); client 402 branch `UploadPdf.tsx:231-234`; modal `PaywallProvider.tsx:15-25` | — |
| 2.3 Failed Gemini / 429 / timeout / malformed JSON must NOT deduct a credit | **PARTIAL** | Server increments **after** extraction succeeds in that request (`api/parse-pdf.js:464-475`), so a single-batch failure is safe. Client loop `UploadPdf.tsx:196-247` with `consumedQuota` set only after a successful batch (`:247`) | A 12-page extraction is 6 requests: batch 1 increments the counter, batch 2+ failing leaves the user with **zero output but one credit spent**; client `refreshProfile` only runs when a batch succeeded (`:262-268`). No compensating decrement and no “all-or-nothing” gate |
| 2.4 Secrets server-side; validate input; structured `400/413/429/502` | **PARTIAL** | `api/parse-pdf.js:26-28` (body 8 MB), `:31-37` `HttpError`, `:336-368` image shape/size, `:397` `isFirstBatch`, env-only keys `:96-99`, `:163-166`; responses 400/401/402/403/405/413/415/422/500/502/503 (`:497-503`) | No `429` mapping (Gemini/Groq 429 becomes `502`); an `AbortSignal` timeout throws a non-`HttpError`, so the catch returns **500** with a generic message; no `retry-after`/rate-limit code; the `correctOption`/answer stripping is good |

### REQ-3 — Deterministic extraction & canonical paper normalization

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 3.1 Pure normalisation into canonical `Paper`/`Question` (1..N, subject, type, prompt, 4 options, answer, marking) | **PARTIAL** | Server `normaliseQuestions` (`api/parse-pdf.js:256-315`) + sequential `qNum`; client `draftsFromExtraction` re-numbers 1..N (`pdfExtraction.ts:49-66`); `buildPaper` (`:92-122`) sets subject/type/options/marking `+4/-1/0` (`:119`) and `questionNumber` is **not** set | Normalisation only exists in the Node API, not in `src/lib` (untestable by Vitest); `buildPaper` writes `correctAnswer: draft.answer` unvalidated (`:109`), `solution: ""` (`:110`), no `questionNumber`, no `maxScore`; missing answer keys still launch |
| 3.2 Tolerate fences, trailing commas, `(A)`/`1`/`A`, numeric strings, missing optional fields | **PARTIAL** | `parseModelJson` strips fences + extracts outermost `{}`/`[]` (`api/parse-pdf.js:203-236`); `normaliseSubject`/`normaliseChapter`/`normaliseDifficulty` (`:238-254`); `String(item?.options?.[index] ?? "")` (`:271-275`) | No trailing-comma repair (JSON.parse fails → 502); option keys are never normalised (`(A)`, `1`, `A.`, `Option A`); `parseAnswerKey` (`pdfExtraction.ts:69-90`) accepts only a single `[A-D]` or number, so `1:(A)` / `1) A` are dropped; MCQ answers are not validated against the parsed options |
| 3.3 Flag incomplete/risky questions (missing key, <4 options, figure without image) as review warnings | **FAIL** | Only gate is an empty statement at launch (`UploadPdf.tsx:318-323`); `answered` count at `:680`; no warning model anywhere in `pdfExtraction.ts` / `DraftEditor.tsx` | Missing answer keys, short/duplicate options and `hasDiagram` without an attached image are silently accepted; the paper launches with unscoreable questions |
| 3.4 Malformed LaTeX renders safely through `MathText` | **PASS** | `src/lib/tex.tsx` sets `throwOnError: false`; preview only rendered through `MathText` (`DraftEditor.tsx:104-121`) | — |

### REQ-4 — Pre-launch review, inline editing & paper configuration

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 4.1 Editable review workspace: title, duration, marking, per-question fields, delete/add, bulk answer keys | **PARTIAL** | Per-question subject/type/prompt/options/answer/diagram: `DraftEditor.tsx:20-160`; bulk key: `UploadPdf.tsx:281-300`, `:747-774`; launch `:312-358` | Title is only the file name (`UploadPdf.tsx:326`); duration is fixed `min(180, max(30, n*2))` (`pdfExtraction.ts:118`); marking is always `+4/-1/0` (`:119`); `solution` is always `""` (`:110`); no delete-question, no add-question; there is no `maxScore` control |
| 4.2 Flagged/warning count + filter to flagged items | **FAIL** | Header shows `{answered}/{drafts.length} answers set` (`UploadPdf.tsx:689-695`); no filter/list in `ReviewStep` (`:662-798`) | Cannot see or filter questions that will break scoring/rendering |

### REQ-5 — Diagram attachment & safe storage limits

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 5.1 Attach/crop a figure, or mark it clearly if skipped | **PARTIAL** | `DiagramCropper` attach (`DiagramCropper.tsx:28-45`, `:95-125`); `attachDiagram` (`UploadPdf.tsx:264-279`); `hasDiagram` checkbox (`DraftEditor.tsx:63-70`); remove snippet (`:150-158`) | A `hasDiagram` question with no `draft.diagram` is not flagged anywhere; no placeholder/alt warning at launch |
| 5.2 Safe persistence (no 5 MB `localStorage` overflow; catch `QuotaExceededError` with a message) | **FAIL** | `registerLocalPaper` stringifies the **entire paper** (including base64 diagram data URLs) into `localStorage` (`localPapers.ts:10-18`); the catch swallows the error with no signal (`:16-18`); `getPaperById` reads only that pointer (`papers.ts:47-52`); the IndexedDB record is written first (`UploadPdf.tsx:328`) but never read as a fallback | A paper with cropped figures can exceed 5 MB: the pointer write fails silently, `launch` still navigates, and after a refresh `getPaperById` returns `null` → “paper not available” analysis. This is the highest-severity storage bug |

### REQ-6 — Custom paper registry & Slice 1 / Slice 2 handoff

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 6.1 Persist with non-PYQ provenance; runner + dashboard behave as custom | **PARTIAL** | `paperId: \`pdf-${crypto.randomUUID()}\`` (`pdfExtraction.ts:115`) → `isOfficialPyqPaper` false (`difficulty.ts:120-132`); launch `/test/:paperId?fresh=1` (`UploadPdf.tsx:354`); section order (`sections.ts:22-31`); `trendSeries`/`defaultTrendMode` already normalize non-300 papers | `Paper` has **no `source` field** (`types.ts` `Paper`), so provenance is an implicit id-prefix convention rather than the required explicit `source: "custom"`; no `maxScore` on the paper (dashboard derives 300 by default in places); the runner relies on the fragile localStorage pointer (§5.2) |
| 6.2 View saved custom papers, re-launch, edit metadata/answer key, delete across refreshes | **FAIL** | Data layer exists: `listPapers` (`indexedDb.ts:96-101`), `deletePaper` (`:104-107`), `getPaper` (`:92-94`) | `/upload-pdf` renders no library: no list, re-launch, edit or delete UI; refreshes lose the paper whenever the localStorage pointer failed (`localPapers.ts:10-18`) |

### REQ-7 — Theme fidelity, brand compliance & non-regression

| # | Verdict | Evidence (file:line) | Gap |
| --- | --- | --- | --- |
| 7.1 All `/upload-pdf` states render cleanly in Dark + Light | **PARTIAL** | Route shell/dropzone/panels use `bg-twilight-*` / `text-twilight-*` (`UploadPdf.tsx:361-430`, `:464-640`); review cards hard-code white/slate (`DraftEditor.tsx:20-52`, `:96-160`; `DiagramCropper.tsx:49-55`, `:131-142`) | The review editor is a fixed white panel with slate text, so it does not follow Twilight Dark (`#0B121B`) tokens; it is legible but not theme-faithful; no test covers either theme |
| 7.2 Brand `"Grinder's Club"`, zero logo icons, zero legacy strings, no `.nta-exam-scope` leakage | **FAIL** | `UploadPdf.tsx` header reads only “Custom PDF Test Generator” (`:369-372`) and renders no `SiteHeader`; no logo/icon markup; no `nta-exam-scope` class in any PDF file (grep: 0 matches); no legacy brand strings (grep: 0 matches) | The brand string is absent from the screen, and the requirement sentence is truncated in the spec itself (see the spec defect above); `DraftEditor`/`DiagramCropper` use NTA-ish `white/slate` but never the exam scope class — no leakage |

---

## 3. Explicit verifications requested

1. **`.pdf` type/size vs Vercel 4.5 MB body limit.** Client allows 15 MB PDFs
   (`pdfRender.ts:6`) but uploads only 2 rasterised pages per request
   (`UploadPdf.tsx:196-230`); the server caps base64 at 4,000,000 chars
   (`api/parse-pdf.js:28`, `:363`) inside an 8 MB parser
   (`:26-28`). There is **no client-side byte check of the assembled batch**, so
   a 413 is possible at `MAX_RENDER_WIDTH`/quality 0.75. The 15 MB PDF limit
   itself is safe because the PDF never leaves the browser.
2. **Quota / burned credits.** Single-batch failures do not decrement
   (`api/parse-pdf.js:464-475`). Multi-batch: batch 1 increments, then batch 2
   can fail — one credit is burned with no paper (§REQ-2.3). The client only
   refreshes the badge after a successful batch (`UploadPdf.tsx:262-268`).
3. **Gemini response handling.** Fences are stripped and the outermost object
   is parsed (`api/parse-pdf.js:203-236`); options are trimmed to 4 strings
   (`:271-275`); `qNum` is sequential per request via `offset`
   (`:256-315`, `:437-441`); **option keys are not normalised**; missing
   `correctOption` is *always* set to `null` (`:300`) and answer keys never come
   from the model; `hasDiagram` is a boolean only (`:293-298`) — no
   “diagram-dependent but unattached” flag, and no missing-answer-key flag.
4. **Review/Edit.** Prompts, options, answers, subject/type and diagram are
   editable (`DraftEditor.tsx:20-160`); title is the file name only
   (`UploadPdf.tsx:326`); duration and marking are derived constants
   (`pdfExtraction.ts:118-119`); solution is never editable (`:110`); there is
   no delete/add question; launch path is `/test/:paperId?fresh=1`
   (`UploadPdf.tsx:354`).
5. **Safe storage.** `savePaperFromQuestions` writes IndexedDB
   (`indexedDb.ts:54-67`) **before** `registerLocalPaper`
   (`UploadPdf.tsx:328-329`), but the synchronous registry reads only the
   localStorage copy (`papers.ts:47-52`) and that copy contains every base64
   diagram (`localPapers.ts:12`). `QuotaExceededError` is swallowed
   (`:16-18`). `isOfficialPyqPaper(customPaper) === false` holds today via the
   `pdf-` id prefix (`difficulty.ts:120-132`), not via an explicit `source`.
6. **Theme/brand/isolation.** Route chrome is tokenised; review cards are
   hard-coded white/slate; the brand string is missing; `.nta-exam-scope` and
   legacy brand strings do not appear in any PDF file (0 matches).

---

## 4. Pure logic contracts (existing `src/lib/` modules only)

All signatures below are pure, synchronous and network-free unless stated.
They are added to existing modules — **no new lib module** beyond the test
files.

### 4.1 `src/lib/pdfExtraction.ts`

```ts
/** Deterministic intake guard used before rendering/pdfjs. */
export interface PdfFileLike { name: string; size: number; type?: string }
// accept: type === "application/pdf" || (type === "" && name ends ".pdf");
// reject an explicit non-PDF MIME even with a .pdf name; reject 0 B; > 15 MB
export type PdfFileRejection =
  | "not-pdf" | "empty" | "too-large";
export interface PdfFileValidation {
  ok: boolean;
  code: PdfFileRejection | null;
  message: string | null;
  sizeBytes: number;
}
export function validatePdfFile(file: PdfFileLike): PdfFileValidation;

/** Safe client-side body budget before POST /api/parse-pdf. */
export const MAX_BATCH_BASE64 = 3_500_000; // ≈2.6 MB binary under Vercel's 4.5 MB cap
export function batchPageImages(
  pages: ReadonlyArray<{ pageNumber: number; dataUrl: string }>,
  maxPerRequest?: number,          // default 2
  maxBase64Chars?: number,         // default MAX_BATCH_BASE64
): Array<Array<{ page: number; data: string }>>;

/** Fence-stripping + outermost-object parse, mirroring api/parse-pdf.js. */
export function parseExtractionJson(
  text: string,
): { questions?: unknown[] } | unknown[] | null;

export function normalizeAnswerKeyAnswer(
  raw: string,
  type: "mcq" | "numerical",
): string | null;   // "a"/"(A)"/"A."/"Option A"/"1"→"A"; "42"/"-1.5" kept; else null

export function parseAnswerKey(input: string): Record<number, string>;
// raw cleaned tokens per number (1:A, 1:(A), 1) B, 1. Option C, 2: 42,
// 2 - -1.5); NO 1..4→A mapping here — the merge step is type-aware

/** One untrusted AI question → canonical extracted question (or null). */
export function normalizeExtractedQuestion(
  raw: unknown,
  index: number,
): ExtractedQuestion | null;

export function normalizeExtraction(
  payload: unknown,
): ExtractedQuestion[];  // renumbers 1..N, drops blanks, never throws

export interface ReviewWarning {
  code:
    | "missing-answer"
    | "missing-options"
    | "diagram-not-attached"
    | "empty-statement";   // no empty-solution by default on raw PDF imports
  questionNumber: number;
  message: string;
}
export function reviewWarnings(drafts: readonly DraftQuestion[]): ReviewWarning[];
// actionable issues only; empty-solution is opt-in, never a default warning
export function flaggedQuestionNumbers(warnings: readonly ReviewWarning[]): number[];

export function estimateDurationMinutes(questionCount: number): number;
// Math.min(180, Math.max(30, Math.round(questionCount * 2.4))); 25→60, 50→120
export interface PaperConfig {
  title: string;
  durationMinutes: number;
  marking: { correct: number; incorrect: number; unattempted: number };
}
export function resolvePaperConfig(
  drafts: readonly DraftQuestion[],
  fileName: string,
  overrides?: Partial<PaperConfig>,
): PaperConfig;

export function buildPaper(
  drafts: DraftQuestion[],
  title: string,
  config?: Partial<PaperConfig>,   // backward-compatible 2-arg call
): Paper;                          // sets questionNumber 1..N, source: "custom", validated answer

/** localStorage-safe pointer: never the full paper, never the diagrams. */
export interface LocalPaperPointer {
  paperId: string;
  title: string;
  questionCount: number;
}
export function toLocalPaperPointer(paper: Paper): LocalPaperPointer;
export function serializeLocalPointer(paper: Paper): string; // JSON of pointer
```

### 4.2 `src/lib/localPapers.ts`

```ts
export function registerLocalPaper(paper: Paper): boolean; // false when storage refused
export function isLocalPaperPointer(raw: string | null): boolean;
```

### 4.3 `src/lib/papers.ts`

```ts
/** Async registry must fall back to IndexedDB when the pointer is missing. */
export async function loadPaperById(testId?: string): Promise<Paper | null>;
export function paperFromLocalRecord(record: {
  id: string; title: string; questions: Question[]; questionCount: number;
  durationMinutes?: number; marking?: PaperMarking; source?: "pyq" | "custom";
}): Paper; // preserves user duration/marking/source; defaults only for legacy rows
```

### 4.4 `src/lib/indexedDb.ts`

```ts
export async function listPaperSummaries(): Promise<Array<{
  id: string; title: string; questionCount: number; createdAt: number;
}>>;
```

`api/parse-pdf.js` keeps its own plain-JS normaliser (no TS build for
`api/`), but Task 3.4 aligns its option/answer handling with the client helper
so both agree; it is verified by inspection + `node --check` + build.

### 4.5 `api/parse-pdf.js` stateless quota contract (Task 3.8)

```js
// body: { fileName, pages: number[], images: {page,data}[],
//         isFinalBatch?: boolean (default true),
//         hasPriorQuestions?: boolean (default false) }
//
// every request: quota pre-check (402 when exhausted)
// 0 questions overall            -> 422, no increment
// 0 questions + hasPriorQuestions -> 200 { questions: [] }, increment if final
// questions > 0 + isFinalBatch    -> increment once, after success
// questions > 0 + !isFinalBatch   -> 200, no increment
```

`meta` echoes `isFinalBatch`/`hasPriorQuestions` instead of `isFirstBatch`.
The client sends `isFinalBatch: index === batches.length - 1` and
`hasPriorQuestions: collected.length > 0`, and refreshes the quota badge
only after the final batch succeeds.

### 4.6 pdf.js worker loading & extraction page cap (Task 3.13)

- `src/lib/pdfRender.ts` imports the worker through Vite
  (`import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker"`) and
  constructs `new PdfWorker()` **inside** `renderPdfToJpeg`, assigning it to
  `pdfjs.GlobalWorkerOptions.workerPort`. `finally` awaits
  `pdfDocument?.destroy()`, calls `port.terminate()` and resets
  `workerPort = null`, so repeated uploads never hit a terminated worker and
  jsdom/Vitest imports never construct a real `Worker`.
- `PasswordException` (matched by `error.name`, since the typed exports omit
  it) becomes “This PDF is password-protected. Remove the password and try
  again.” instead of raw pdfjs internals.
- `MAX_EXTRACT_PAGES` is **30** (12 → 30) so a full 75-question JEE Main paper
  fits one extraction pass; `api/parse-pdf.js` `MAX_PAGES` stays aligned at
  **30**. Per-request batches remain 2 pages / `3_500_000` base64 chars client
  side and `MAX_TOTAL_BASE64 = 4_000_000` server side. The upload copy in
  `UploadPdf.tsx` interpolates the constant rather than hard-coding a number.

### 4.7 Printed answers, printed solutions & tail answer keys (Task 3.14)

Normative amendments to the audited clauses:

- **REQ-1.3 (extended):** printed answers and solutions are extracted, never
  inferred. A tail/standalone Answer-Key page contributes an `answerKey` map
  even with zero question statements; the client merges it onto unanswered
  drafts. Existing questions/prompts are never overwritten.
- **REQ-3.1 (extended):** the canonical question now carries
  `sourceNumber?: number | null`, `correctOption: string | null` (type-aware,
  only when printed) and `solution: string` (trimmed, `""` when absent).
- **REQ-4.1 (extended):** every MCQ option containing `$` or `\` renders a
  compact live `MathText` preview in `DraftEditor`.

`api/parse-pdf.js` model contract:

```jsonc
{
  "questions": [{
    "qNum": 1, "sourceNumber": 21, "subject": "Physics", "type": "mcq",
    "statementLatex": "…", "options": ["$1$", "$2$", "$3$", "$4$"],
    "hasDiagram": false, "diagramPage": null,
    "correctOption": "D",      // only if printed beside the question; else null
    "solution": "$…$"        // only a printed Solution/Sol. block; else ""
  }],
  "answerKey": { "1": "D", "21": "42" }   // standalone key pages only
}
```

Server side: `normaliseAnswerToken(value, type)` maps `(A)` / `Option A` /
`a` / `1` → `A..D` for MCQ and keeps numeric strings for numerical;
`normaliseAnswerKeyMap(raw)` trims numeric keys (`"01"` → `"1"`) and drops
blank/non-numeric entries. The handler accumulates `answerKey` across model
batches, returns it beside `questions`, and only raises `422` when there are
neither questions, nor prior questions, nor an answer key.

Client side (`src/lib/pdfExtraction.ts`): `normalizeExtractedQuestion`
preserves `sourceNumber`, normalizes `correctOption` through
`normalizeAnswerKeyAnswer` and trims `solution`;
`draftsFromExtraction` seeds `draft.answer` (`""` when null) and
`draft.solution`; `mergeExtractedAnswerKeys(drafts, keyMap)` fills only blank
answers, trying `String(sourceNumber)` first then `String(qNum)`, validating
the token against the draft type, and never touching prompts or options.

### 4.8 Multi-model vision fallback chain (Task 3.15)

Normative amendments:

- **REQ-2.3 (extended):** one extraction batch walks an ordered, deduplicated
  Gemini chain; a retryable upstream failure (`404`, `429`, `500`, `502`, `503`,
  `504`, `TimeoutError`, `AbortError`) moves to the next model, then to Groq
  when `GROQ_API_KEY` exists (per-attempt timeouts: 18 s Gemini, 15 s Groq). Every model failing leaves `pdf_parses_used`
  untouched; the counter increments only after a successful final batch.
- **REQ-2.4 (extended):** a non-transient `4xx` (e.g. `400`) fails fast and
  never exhausts the chain. Exhaustion returns `429 rate_limited`,
  `502 upstream_timeout` or `503 model_overloaded`; responses never include
  keys or upstream stack traces.

```js
const DEFAULT_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
];
const DEFAULT_GROQ_VISION_MODEL =
  "meta-llama/llama-4-scout-17b-16e-instruct";

// GEMINI_MODEL first, then GEMINI_FALLBACK_MODELS (comma-separated) or defaults;
// `new Set` removes duplicates.
function geminiModelChain() { /* … */ }

// Retryable sets/precedence:
// 429 → rate_limited · 504/timeout → upstream_timeout · otherwise model_overloaded
async function extractBatch({ images, prompt, provider, geminiModels, groqModel }) {
  // VISION_PROVIDER=groq keeps the old single-provider path.
  // else: for each Gemini model → callGemini → parseModelJson → return;
  //       retryable error → warn + next model;
  //       non-retryable → throw immediately;
  //       then Groq when GROQ_API_KEY is set;
  //       else throw summariseUpstreamFailure(failures).
}
```

`meta` now reports the successful `model` plus a deduplicated `modelsUsed`
array. The prompt, `normaliseQuestions` and `normaliseAnswerKeyMap` pipeline is
identical for every model, so printed-answer/solution and tail-key behaviour
stays unchanged.

---

## 5. Exact file modification plan (no duplicates)

| File | Planned change | Tasks |
| --- | --- | --- |
| `src/lib/pdfRender.ts` | Export the byte/type constants the validator consumes (keep rasterisation); Vite `?worker` port per render + encrypted-PDF message | 3.1, 3.2, 3.13 |
| `src/lib/pdfExtraction.ts` | File validation, batch budgeting, JSON parsing, answer-key + question normalisation, warnings, paper config, `questionNumber`, pointer serialisation, `MAX_EXTRACT_PAGES = 30`; printed `sourceNumber`/`correctOption`/`solution`, `mergeExtractedAnswerKeys` | 3.1–3.8, 3.13, 3.14 |
| `src/routes/UploadPdf.tsx` | Wire validators, guarded extraction loop, warnings header/filter, editable title/duration/marking, add/delete question, safe launch, saved-paper library with Open/Edit/Delete; accumulate tail `answerKey` and merge before review | 3.1–3.11, 3.14 |
| `src/components/upload/DraftEditor.tsx` | Delete control, solution field, theme tokens, warning badge; live KaTeX option preview | 3.5, 3.7, 3.11, 3.14 |
| `src/components/upload/DiagramCropper.tsx` | Theme tokens + zero-division guard for the crop overlay | 3.5, 3.11 |
| `src/lib/localPapers.ts` | Pointer-only storage, refuse-with-signal semantics | 3.9 |
| `src/lib/papers.ts` | IndexedDB fallback in `loadPaperById`, record→Paper reconstruction | 3.9 |
| `src/lib/indexedDb.ts` | Paper summaries for the library view; additive `durationMinutes`/`marking`/`source` fields | 3.9, 3.10 |
| `api/parse-pdf.js` | 429/timeout mapping, trailing-comma tolerance, option-key normalisation, stateless `isFinalBatch` quota contract, `MAX_PAGES = 30`; printed answers/solutions, `sourceNumber`, `answerKey` map; ordered Gemini chain + Groq fallback | 3.3, 3.4, 3.8, 3.13, 3.14, 3.15 |
| `src/App.tsx` | **No change** (route already exists at line 28) | — |
| New test files only | `src/lib/pdfExtraction.test.ts`, `src/routes/UploadPdf.test.tsx` | all |

**No new page, route, component or dependency.** `SiteHeader` is reused for
the brand line rather than a new header; the saved-papers library is a section
inside `UploadPdf.tsx`, not a new route.

---

## 6. Vitest test matrix

Harness rules everywhere: `globals: false`, explicit `vitest` imports,
`afterEach(cleanup)`, `localStorage.clear()` in `beforeEach`, no network.

| Requirement / gap | Test file | Cases |
| --- | --- | --- |
| REQ-1.1 | `src/lib/pdfExtraction.test.ts` | `application/pdf` passes; empty MIME + `.pdf` passes (Windows); explicit `text/plain` + `.pdf` name rejected `not-pdf`; `size 0` rejected `empty`; `> 15 MB` rejected `too-large` with the limit and filename |
| REQ-1.2 | `src/lib/pdfExtraction.test.ts` | `batchPageImages` splits 5 pages into 2/2/1, breaks before exceeding `maxBase64Chars`, strips the data-URL prefix; a single oversized page throws typed `BatchBudgetError("page-too-large")`; default is `3_500_000` |
| REQ-1.3 | `src/lib/pdfExtraction.test.ts` | `normalizeAnswerKeyAnswer("(A)") → "A"`, `"1" → "A"` for MCQ, `"42"`/`"-1.5"` kept for numerical, `"Option A"` → null; `parseAnswerKey` keeps existing `1:A, 2:42` and never blanks prompts (draft object identity of `statementLatex`) |
| REQ-1.4 | `src/routes/UploadPdf.test.tsx` | non-PDF / empty drop shows the inline error and never calls render; render rejection returns the UI to the dropzone (no `Rendering…` stuck) |
| REQ-2.3 | `src/routes/UploadPdf.test.tsx` + `node --check` review | a 2nd-batch 502 shows the error and never claims success; server contract: only `isFinalBatch` increments, 0-question tail with `hasPriorQuestions` is `200 []`, 0 overall is `422` without increment |
| REQ-2.4 | inspection + `node --check`, build | 429/AbortError paths return structured `{ error }` with `429`/`502`; no secret in any response |
| REQ-3.1 | `src/lib/pdfExtraction.test.ts` | `normalizeExtraction` renumbers 1..N, trims prompts, coerces subject/type, keeps 4 options for MCQ and none for numerical, drops blank statements |
| REQ-3.2 | `src/lib/pdfExtraction.test.ts` | `parseExtractionJson` handles fences, prose around `{}`, a bare array, trailing commas, and returns `null` (never throws) on garbage; option keys `(A)`, `1`, `A.` normalise |
| REQ-3.3 | `src/lib/pdfExtraction.test.ts` | `reviewWarnings` flags missing answer, <4/duplicate/empty options, `hasDiagram` without `draft.diagram`, and empty statements — not `empty-solution`; clean draft yields `[]`; `flaggedQuestionNumbers` unique/sorted |
| REQ-4.1/4.2 | `src/routes/UploadPdf.test.tsx` | title/duration/marking inputs render and are applied on launch; warning count + “Only flagged” filter lists exactly the flagged questions; delete removes a question and renumbers; add appends an editable blank |
| REQ-5.1 | `src/lib/pdfExtraction.test.ts` + route test | `hasDiagram` without image is flagged; attaching a diagram clears the warning |
| REQ-5.2 | `src/lib/pdfExtraction.test.ts` + `src/routes/UploadPdf.test.tsx` | `serializeLocalPointer` contains no question text / `data:image`; `registerLocalPaper` returns `false` when `setItem` throws `QuotaExceededError` and the UI shows a storage warning; `loadPaperById` resolves a stored IndexedDB paper when the pointer is absent |
| REQ-6.1 | `src/lib/pdfExtraction.test.ts` | `buildPaper` sets sequential `questionNumber`, `pdf-` id (so `isOfficialPyqPaper === false`), canonical marking, no `source: "pyq"` |
| REQ-6.2 | `src/routes/UploadPdf.test.tsx` | saved-paper list renders from `listPaperSummaries`; Open navigates to `/test/:id?fresh=1`; Edit reloads the IndexedDB paper into `ReviewStep` with its `paperId`; Delete calls `deletePaper` and removes the row |
| REQ-7.1 | `src/routes/UploadPdf.test.tsx` | both theme providers render every state; review card carries theme tokens instead of hard-coded `bg-white` |
| REQ-7.2 | `src/routes/UploadPdf.test.tsx` | `Grinder's Club` renders exactly once, no legacy brand string, no `.nta-exam-scope` class, no logo `<svg>` in the header |

**API files** (`api/parse-pdf.js`) are outside Vitest’s `include`
(`src/**/*.test.{ts,tsx}`); each task that edits it must run
`node --check api/parse-pdf.js` plus `npm run build`, and the review must quote
the changed lines.

---

## 7. Out of scope / assumptions

- No new route, page, component library, or npm dependency.
- `TestRunner.tsx` (`01-cbt-runner`) and the Analysis dashboard are consumers;
  they are not modified by this slice, only exercised through their existing
  contracts (`paperMatchesTestId`, `isOfficialPyqPaper`, `trendSeries`).
- Server OCR/PDF parsing stays browser-side (pdfjs rasterises pages); the API
  continues to receive JPEGs only.
- Assumption: REQ-7.2’s truncated sentence means the standard steering brand
  rules in `.specs/steering/product.md`; Task 3.0 repairs the sentence.
