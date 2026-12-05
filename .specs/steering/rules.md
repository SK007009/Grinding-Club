# Engineering, Security & Testing Invariants

Every PR, bug fix, and spec task MUST satisfy every invariant below.

## 1. Anti-Duplication & Single Source of Truth
- **Audit before writing:** Before editing any UI screen, trace the active route in `App.tsx` (or router config) and verify the exact mounted component file.
- **No orphan components:** Never leave an older v1 component mounted while creating a v2 file. Replace in place and delete unused legacy components.

## 2. Security, Privacy & Environment Variables
- **Strict `VITE_` boundary:** ONLY `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` may use the `VITE_` prefix. NEVER prefix `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, or `SUPABASE_SERVICE_ROLE_KEY` with `VITE_`, and never reference server keys in `src/`.
- **Protect `.env`:** Never commit `.env` or print secret values in logs or API responses. Keep `.env.example` updated with placeholder values only.
- **Supabase RLS mandatory:** Every table in `public` MUST have `ENABLE ROW LEVEL SECURITY` and explicit `auth.uid() = user_id` policies (except `shift_benchmarks`, which allows public `SELECT` and server-only writes).
- **Gemini model config:** Never hardcode deprecated models (`gemini-1.5-*`, `gemini-2.0-*`, `gemini-2.5-*`). Always read `process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"`.

## 3. Deterministic Math & State Machine Invariants
- **Exact Score Identity:** `Positive Score - Marks Lost === Overall Score` must hold across all papers and custom PDFs.
- **Zero-Division Guard:** Every percentage, accuracy, or average calculation MUST safely return `0` / `0.00%` when denominator is `0`.
- **Explicit CBT Lifecycle:** `TestRunner` MUST use an explicit `phase: 'loading' | 'ready' | 'running' | 'submitting' | 'submitted'`. Timer intervals and auto-submit MUST NOT run unless `phase === 'running' && paperLoaded && questions.length > 0`.
- **Clean Session Isolation:** Active in-progress sessions use `cbt_active_${testId}` and are deleted immediately on submit. Starting a fresh test (`?fresh=1`) MUST wipe stale active state before rendering.
- **Local-First Persistence:** On submit, generate `attemptId = crypto.randomUUID()`, persist the complete attempt locally (localStorage/IndexedDB) FIRST, then sync to Supabase inside a non-blocking `try/catch`. Analysis routes (`/analysis/:attemptId`) MUST load from persisted storage by `:attemptId`—never depend solely on `location.state`.
- **Quota Atomicity:** Multi-batch PDF uploads (2 pages/request to stay under Vercel's 4.5 MB payload limit) MUST pass `isFirstBatch: boolean` and increment `pdf_parses_used` ONLY when `isFirstBatch === true`.

## 4. UI, Math & Asset Fidelity
- **Never render internal IDs:** Always display `Q${q.questionNumber}` (integer `1..N`), NEVER `q.id` (e.g., `jm_2026_04_02_s1_q01`).
- **Safe KaTeX & Media:** Always configure KaTeX with `{ throwOnError: false }`. Render both question-level (`question.diagramRef`) and option-level (`option.diagramRef`) images via `<img />`—never print placeholder text like `[Diagram Option A]`.
- **Root-Relative Asset Paths:** All static paper JSONs and diagram paths MUST start with `/` (`/papers/...`, `/diagrams/...`) so nested routes resolve cleanly on Vercel.
- **Attempted PYQ Freeze:** Once a paper has a submitted attempt, its PYQ Bank card MUST disable the Start button and label it `Attempted` while keeping `View Analysis` active.

## 5. Brownfield SDD Testing & Definition of Done
- **Bug-First Regression Tests:** Every bug fix MUST begin by writing a failing Vitest test reproducing the bug, then fixing the code until the test passes.
- **Pure Logic Extraction:** Extract scoring, time classification, 30-min bucketing, interval pacing, and session-hydration logic into pure TypeScript modules under `src/lib/` so Vitest can unit-test them deterministically.
- **Definition of Done:** A task in `tasks.md` cannot be marked `[x]` until:
  1. All new and existing unit tests pass (`npx vitest run`).
  2. Production bundle compiles with zero TypeScript/Vite errors (`npm run build`).
  3. No unrelated files or `.nta-exam-scope` styles were regressed.