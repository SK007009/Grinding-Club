# Requirements — `03-pdf-to-cbt` (PDF-to-CBT Extractor & Custom Test Builder)

## Goal
Lock down deterministic PDF-to-CBT conversion on `/upload-pdf`: enforce file/payload guardrails, protect Gemini API quotas cleanly, normalize and validate extracted questions into the canonical `Paper` schema without breaking KaTeX or `localStorage`, provide a reliable review/edit & answer-key workflow before launch, and guarantee seamless handoff into Slice 1 (`01-cbt-runner`) and Slice 2 (`02-analysis-dashboard`).

---

## Acceptance Criteria (EARS)

### REQ-1: PDF Intake, Validation & Payload Guardrails
1. WHEN a user selects or drops a file on `/upload-pdf`, THE SYSTEM SHALL accept `.pdf` files only and reject non-PDF, empty (`0 B`), or oversized files before making any network request, showing a clear inline validation message.
2. THE SYSTEM SHALL enforce a deterministic payload/page limit compatible with Vercel serverless body limits (preventing HTTP `413 Payload Too Large` crashes) and clearly communicate the limit and file metadata (filename, size, page count if inspected) in the upload UI.
3. IF the user uploads a separate Answer Key PDF or provides pasted answer keys alongside a Question Paper PDF (or if the answer key lives at the end of the same PDF), THE SYSTEM SHALL merge answers cleanly onto the matching sequential `questionNumber` without overwriting valid question prompts. WHEN a PDF explicitly prints an answer (`Correct Option: B`, `Ans: (3)`, `Answer: 42`) or a worked `Solution:` / `Sol.` block beneath a question, THE SYSTEM SHALL extract and preserve it exactly as printed, returning `null` / `""` whenever nothing is printed, and SHALL NEVER solve or guess. A standalone or tail Answer-Key table on a page SHALL be returned as an `answerKey` map even when that page yields zero question statements, and the client SHALL merge it onto questions that lack an inline answer.
4. IF an uploaded PDF is corrupted, encrypted/password-protected, or contains zero extractable questions, THEN THE SYSTEM SHALL surface an actionable recovery error and allow uploading another file without leaving the UI stuck in a loading state.

### REQ-2: Quota Checking & Server-Side Protection
1. BEFORE invoking Gemini extraction, THE SYSTEM SHALL verify the user's remaining PDF extraction quota (respecting free-tier / guest / Pro limits) and display remaining credits clearly in the UI.
2. WHEN the quota is exhausted, THE SYSTEM SHALL block extraction cleanly with a clear status message and upgrade/sign-in CTA rather than firing a doomed API request.
3. IF the serverless extraction endpoint fails (Gemini error, rate limit `429`, timeout, or malformed/empty JSON), THEN THE SYSTEM SHALL NOT deduct a PDF parse credit from the user's quota. THE ENDPOINT SHALL cascade an ordered Gemini vision-model chain and then fall back to Groq vision whenever an upstream model fails with a transient capacity, rate-limit or timeout error (`429`, `500`, `502`, `503`, `504`, `TimeoutError`, `AbortError`). A non-transient `400` client payload error SHALL fail fast without exhausting the chain. `pdf_parses_used` SHALL increment only when a model in the chain succeeds on `isFinalBatch: true`.
4. THE SERVERLESS EXTRACTION ENDPOINT SHALL keep `GEMINI_API_KEY`, `GROQ_API_KEY` and any Supabase service-role credentials strictly server-side, validate input shape/size before calling a model, and build its model list from `GEMINI_MODEL` plus comma-separated `GEMINI_FALLBACK_MODELS` (default `gemini-3.5-flash-lite` → `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.1-flash-lite`), then Groq `GROQ_VISION_MODEL` (default `meta-llama/llama-4-scout-17b-16e-instruct`). It SHALL return structured JSON error codes — `429 rate_limited`, `502 upstream_timeout`, `503 model_overloaded`, plus `400`/`413` — rather than API keys, upstream stack traces or raw internals.

### REQ-3: Deterministic Extraction & Canonical Paper Normalization
1. THE SYSTEM SHALL normalize every AI extraction payload through pure, Vitest-tested helpers in `src/lib/` into the exact `Paper` and `Question` schema consumed by `01-cbt-runner` and `02-analysis-dashboard`:
   - Sequential integer `questionNumber` (`1..N`, strictly monotonic, no duplicates).
   - Valid `subject` (`Mathematics` | `Physics` | `Chemistry`), `type` (`single` / MCQ | `numerical`), trimmed `prompt`, 4 options for MCQ (none for numerical), normalized `correctAnswer` (only when the paper printed one, type-aware for MCQ and numeric for numerical), optional printed `solution` (empty when absent), optional `sourceNumber` (printed question number, else `null`), and valid default marking (`+4 / -1 / 0`).
2. THE NORMALIZER SHALL tolerate common Gemini formatting quirks (markdown code fences around JSON, trailing commas/whitespace, `(A)`/`1`/`A` option-key variants, numeric strings vs numbers, missing optional fields) without throwing.
3. THE NORMALIZER SHALL flag incomplete or risky questions (missing `correctAnswer`, fewer than 4 MCQ options, or text referencing a figure/diagram with no attached image) as explicit review warnings rather than silently discarding them or crashing downstream scoring.
4. ALL extracted LaTeX math SHALL render safely through `MathText` (`KaTeX` with `{ throwOnError: false }`), never crashing the preview screen on malformed TeX syntax.

### REQ-4: Pre-Launch Review, Inline Editing & Paper Configuration
1. AFTER extraction completes, THE SYSTEM SHALL open an editable Review workspace BEFORE launching the exam, allowing the user to configure:
   - Paper title, total duration in minutes (defaulting intelligently for full vs partial papers), and marking scheme (`+4 / -1` default, editable).
   - Per-question `subject`, `type`, `prompt`, `options`, `correctAnswer`, and `solution` with live KaTeX preview. EACH MCQ option containing LaTeX delimiters (`$` or `\`) SHALL also render a compact live `<MathText />` preview beside/beneath its input so option maths can be verified before launch.
   - Deleting malformed questions, adding a missing question, and quick-fixing missing answer keys (including bulk answer-key entry).
2. THE REVIEW WORKSPACE SHALL surface a clear count of flagged/warning questions (e.g., missing answer keys) and allow filtering to flagged items so the user can fix them before starting the test.

### REQ-5: Diagram Attachment & Safe Storage Limits
1. WHERE a question requires a diagram from the PDF, THE SYSTEM SHALL allow attaching or cropping an image onto that question (or marking it clearly if skipped) without breaking paper layout or exam rendering.
2. THE SYSTEM SHALL persist custom papers safely without overflowing the browser's 5 MB `localStorage` limit (storing heavy custom payloads/images via IndexedDB or safe storage fallback and catching `QuotaExceededError` gracefully with a clear user message instead of an uncaught exception).

### REQ-6: Custom Paper Registry & Seamless Slice 1 / Slice 2 Handoff
1. SAVING a custom paper SHALL persist it via `src/lib/papers.ts` with non-PYQ provenance (`source: "custom"` / `isOfficialPyqPaper(paper) === false`) so:
   - `01-cbt-runner` launches cleanly at `/test/:paperId?fresh=1` with canonical `Mathematics → Physics → Chemistry` ordering and populated-section-only tabs.
   - `02-analysis-dashboard` treats it strictly as a custom paper (hiding the PYQ-only `Tag Questions` audit button, falling back to `Estimated` 99%ile benchmark, and auto-defaulting `ScoreTrendChart` to `All Tests (%)` whenever `maxScore !== 300`).
2. USERS SHALL be able to view their previously saved custom papers on `/upload-pdf` (or library view), re-launch any saved custom paper, edit its metadata/answer key, or delete it cleanly across browser refreshes.

### REQ-7: Theme Fidelity, Brand Compliance & Non-Regression
1. ALL `/upload-pdf` states (dropzone, extracting progress, error recovery, review editor, saved custom papers list) SHALL render cleanly in both Twilight Horizon Dark Mode (`#0B121B`) and Sky-Blue Light Mode (`#EAF5FC`).
2. ALL screens SHALL display `"Grinder's Club"` with zero logo icons, zero legacy brand strings (`JEE CBT`, `Twilight Mock Tests`) and no `.nta-exam-scope` leakage.