# knowledge.md — JEE Main CBT Platform

Architecture and conventions for this repository. Read this before changing
anything; the five rules below are load-bearing and every module follows them.

---

## 1. Single multi-tenant Supabase backend

**One Supabase project for the whole product.** Never provision a Supabase
project, schema, or cloud account per user.

Supabase is used for exactly three things:

| Concern | Table | Notes |
| --- | --- | --- |
| Auth | `auth.users` (Supabase Auth) | Email OTP / Google. No custom password store. |
| Quotas | `profiles` | `tier` (`free` \| `pro`), `pdf_tests_used`, `pdf_tests_limit`. |
| Pro cloud sync | `attempts` | Only Pro users' attempts are persisted here. |

Tenancy is enforced by **Row Level Security**, not by separate databases:

```sql
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  full_name text,
  tier text not null default 'free' check (tier in ('free','pro')),
  pdf_tests_used int not null default 0,
  pdf_tests_limit int not null default 5,
  created_at timestamptz not null default now()
);

create table public.attempts (
  id text primary key,
  user_id uuid not null references auth.users on delete cascade,
  paper_id text not null,
  paper_title text not null,
  score numeric not null default 0,
  max_score numeric not null default 0,
  answers jsonb not null default '{}'::jsonb,
  paper_snapshot jsonb,
  submitted_at timestamptz not null default now()
);
create index attempts_user_idx on public.attempts (user_id, submitted_at desc);

alter table public.profiles enable row level security;
alter table public.attempts enable row level security;

create policy "read own profile" on public.profiles
  for select using (auth.uid() = id);
create policy "read own attempts" on public.attempts
  for select using (auth.uid() = user_id);
create policy "write own attempts" on public.attempts
  for insert with check (auth.uid() = user_id);
create policy "update own attempts" on public.attempts
  for update using (auth.uid() = user_id);
```

Profile rows are created by a `handle_new_user()` trigger on `auth.users`
(`security definer`), so the client never inserts them. Quota *enforcement*
(bumping `pdf_tests_used`, granting Pro) happens in a server-side function or
Edge Function with the service key — never in the browser.

Client: `src/lib/supabase.ts` exports one memoised `supabase` client built from
`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (public anon key only; the
`service_role` key must never appear in client code or `.env` shipped to the
browser). `isSupabaseConfigured` lets the app run fully offline in development.

**Rule:** if a feature needs per-user isolation, add a policy keyed on
`auth.uid()`. If it seems to need a new Supabase project, redesign it.

---

## 2. PYQ banks are static, chunked JSON on a CDN

Previous-year papers never pass through Supabase. They are immutable JSON chunks
served from Cloudflare R2 behind a CDN (`VITE_PYQ_BASE_URL`), so DB egress stays
near zero regardless of traffic.

Bucket layout:

```
/manifest.json
/jee-main/2024/s1/physics.json
/jee-main/2024/s1/chemistry.json
/jee-main/2024/s1/mathematics.json
/jee-main/2023/s2/physics.json
...
```

- `manifest.json` → `PaperManifestEntry[]` (`src/types.ts`): paper id, title,
  year, session, question count, relative `chunk` path.
- One chunk = one subject section, typically 25–30 questions. Bigger chunks
  waste bandwidth on partial reads; smaller ones multiply requests. Keep chunks
  under ~150 KB uncompressed and gzip/brotli them in R2.
- Chunk filenames are content-addressed by paper/version; cache them
  `public, max-age=31536000, immutable` at the edge. Publish a new chunk and
  update the manifest to change content.
- Loader: `src/lib/pyq.ts` — `loadManifest()`, `loadPaperChunk()`, both using
  `cache: "force-cache"`. `resolveChunkUrl()` joins against the CDN base, and
  passes absolute URLs through unchanged for local fixtures.
- `src/data/samplePyq.json` is a bundled fixture with the same schema, used as
  the default paper before a CDN base is configured.
- The hosted actual paper lives at `/papers/jee_main_2026_02apr_shift1.json`
  (75 questions, 180 min, 300 marks) and is the featured `/pyqs` card. Launching
  `jee-main-2026-04-02-shift-1` fetches it and maps `sections`/`questions`
  through `src/lib/hostedPapers.ts`, including question and option
  `diagramRef`. The JSON is fetched, never bundled into the JS.

Question/paper schema lives in `src/types.ts`. Never let a chunk reference
Supabase rows; the JSON must be self-contained so it works from cache with the
user offline.

---

## 3. Custom PDF tests: IndexedDB for Free, Supabase for Pro

Custom tests (upload a PDF → parsed questions) are **personal** data and follow
the tier split:

| Tier | Where the custom paper lives | Sync |
| --- | --- | --- |
| Free | Browser IndexedDB (`idb`, DB `jee-cbt`, store `papers`) | None. Staying local is a feature: zero DB row/egress cost. |
| Pro | IndexedDB **and** Supabase `attempts.paper_snapshot` (or a `papers` table you add with the same RLS pattern) | Uploaded on save, listed across devices. |

Implementation: `src/lib/indexedDb.ts`

- `papers` store — `LocalPaper` (`id`, `title`, `sourceFileName`, `createdAt`,
  `questionCount`, `questions[]`, `origin: "local" | "cloud"`).
- `attempts` store — `LocalAttempt` (`answers`, `score`, `maxScore`,
  `submittedAt`, `synced`).
- Helpers: `savePaper`, `savePaperFromQuestions`, `getPaper`, `listPapers`,
  `deletePaper`, `saveAttempt`, `listAttempts`, `markAttemptSynced`,
  `clearLocalData`.
- The DB handle is created once via a lazily-memoised `openDB` promise and
  upgraded in a single `upgrade()` callback. To add a store, bump
  `DB_VERSION` and handle the migration — never delete the database.
- IDB is async and can fail (private mode, quota). Every call rejects with a
  readable error; callers must catch and fall back to in-memory state.

PDF → questions: `api/parse-pdf.js` is a stateless, JWT-authenticated extraction
endpoint. The browser rasterises the pages, so the server never parses a PDF;
it only verifies the caller, checks quota and calls the vision model (see §8).
It never writes custom tests to storage — the browser persists the result via
`savePaperFromQuestions`, and Pro users additionally sync it to `custom_tests`.

Pro sync flow: submit → keep the attempt locally (IndexedDB) → if
`profile.plan_tier === "pro"`, `saveTestAttempt()` inserts it into
`test_attempts` and the local record is marked synced. If the network fails the
attempt stays local; retry on next app load. Free and signed-out users get
`PaywallError("cloud_sync")`. Reading a Pro custom paper on a new device is a
Supabase read gated by RLS.

---

## 4. Maths rendering: KaTeX only

- Libraries: `katex` + `react-katex`, stylesheet imported once in
  `src/lib/tex.tsx` (`katex/dist/katex.min.css`).
- Delimiters: `$...$` inline, `$$...$$` block. Nothing else — no `\(...\)`, no
  `\[...\]`, no MathJax.
- Statements support `\n` line breaks and GitHub-style pipe tables
  (`| a | b |` header + `|---|` divider); cells may contain inline maths.
- Components: `<MathText text={...} />` for question statements and solutions
  (handles both delimiters, block maths gets its own scroll container),
  `<InlineMathText text={...} />` for option labels and chips.
- Authoring: in JSON, backslashes must be escaped (`"$\\frac{1}{2}$"`).
  Avoid `\text{}` with raw `%`; escape as `\%`.
- Layout: block maths is wrapped in an `overflow-x-auto` container so a long
  equation scrolls inside the question canvas instead of breaking the two-column
  grid. `.katex-display` margins are set in `src/index.css`.
- Never `dangerouslySetInnerHTML` KaTeX output by hand; render through the
  components so `throwOnError` behaviour stays consistent.

---

## 5. NTA CBT visual fidelity (MathonGo layout)

Desktop-first, exact NTA/MathonGo chrome. Components:
`src/components/cbt/TestRunner.tsx` (runner + question pane),
`QuestionPalette.tsx` (sidebar), `SubmitConfirmModal.tsx`, `NumericKeypad.tsx`.

The whole runner is mounted inside `<div className="nta-exam-scope">`
(`src/routes/TestRunner.tsx`). That scope resets the page to white, light
`color-scheme`, `#222` text and its own stacking context, so the Twilight theme
(see §9) can never change the exam chrome.

**Top bars**

- Charcoal `#222222` header with the yellow `#FFD400` bold title
  “JEE Main Mock Test UPDATED AS PER LATEST NTA PATTERN”, plus right-side
  **Accessibility** (`A-`/`A+` font scale, clamped 0.8–1.4) and **Screen
  Magnifier** (adds 20% zoom to the question body) toggles.
- White sub-bar with a blue `#1976D2` rounded paper badge (`JEE Main <year>`) and
  `Time Left : MM:SS` (minutes may exceed 59 on the 3-hour paper).

**Six-tab section strip**

- `Physics (Section A)`, `Physics (Section B)`, `Chemistry (Section A)`,
  `Chemistry (Section B)`, `Mathematics (Section A)`, `Mathematics (Section B)`.
- Active tab: solid `#1976D2`, white text. Inactive: white fill, `#D0D7DE`
  border, `#1976D2` text. Each tab carries an `i` tooltip with question count,
  max marks and the +4/−1 scheme; empty sections are disabled.
- Section A = single-correct MCQ, Section B = numerical value, both **+4 / −1**.
- Section grouping lives in `src/lib/sections.ts` (`buildSections`); the runner
  indexes a flattened section-ordered question list.

**Question card**

- “Question Type: Multiple Choice / Numerical Value” on the left,
  “Marks for correct answer: +4 | Negative Marks: 1” on the right.
- “Question No. X” row with a toggleable **Bookmark** pill and a circular blue
  down-arrow that smooth-scrolls to the options/keypad.
- Collapsible instruction card: `<Section> (Maximum Marks: N)` with marking
  bullets and a chevron.

**Right sidebar** (`#E6F3FA`, `w-80` fixed on desktop, stacked full-width on
mobile, `lg:sticky`)

- Candidate silhouette avatar, name and roll number.
- Two-column live legend for the whole test, using custom `clip-path` shapes:

| Status | Colour | Shape |
| --- | --- | --- |
| Answered | `#4CAF50` | upward pentagon `polygon(50% 0%, 100% 35%, 100% 100%, 0% 100%, 0% 35%)` |
| Not Answered | `#E53935` | inverted pentagon `polygon(0% 0%, 100% 0%, 100% 65%, 50% 100%, 0% 65%)` |
| Not Visited | `#E0E0E0` + `#9E9E9E` border | rounded square |
| Marked for Review | `#673AB7` | circle (`rounded-full`) |
| Answered & Marked (will be evaluated) | `#673AB7` | circle + `#4CAF50` dot bottom-right |

- Dark blue `#1D5B96` bar with the active section title and “Choose a Question”.
- Four-column palette grid using the same shapes, numbered per section, with an
  orange `#FF9800` ring on the current question.

**Status semantics**

- First visit → Not Answered (red); answer → Answered; Bookmark / Mark for
  Review & Next → Marked (or Answered & Marked with a value); Clear Response
  drops the value but keeps the mark.
- Numerical input uses the on-screen keypad constrained to `^-?\d*\.?\d*$`.
- The timer counts down from `paper.durationMinutes` (180) and turns red under
  5 minutes; 00:00 auto-submits.

**Bottom action bar** (sticky): left “Mark for Review & Next” and “Clear
Response” (white, `#D0D7DE` border); right “Save & Next” and “Submit”
(`#1976D2`). Submit opens the section-wise confirmation modal.

---

## 6. Test runner (`/test/:testId`): session, timing, submission

The runner is a real exam session, not a demo: it must survive refreshes and
submit on its own at 00:00.

### Routes (`src/App.tsx`)

| Route | Component | Behaviour |
| --- | --- | --- |
| `/` | `src/routes/LandingPage.tsx` | Editorial twilight landing page with the archway hero. |
| `/pyqs` | `src/routes/PyqBank.tsx` | PYQ archive listing; guests can start tests. |
| `/dashboard` | `src/routes/Dashboard.tsx` | Signed-in / guest control room: tests, PDF, quota. |
| `/analytics` | `src/routes/Analytics.tsx` | Redirects to the newest attempt's analysis, else an empty state. |
| `/test/:testId` | `src/routes/TestRunner.tsx` | Active exam session, wrapped in `.nta-exam-scope`. |
| `/analysis/:attemptId` | `src/routes/AnalysisDashboard.tsx` | Client-side attempt record, with a Supabase fallback. |
| `/test/:testId/analysis` | redirect | Legacy bookmark → newest attempt for that paper. |
| `/upload-pdf` | `src/routes/UploadPdf.tsx` | JWT-gated PDF → CBT generator. |

Test ids resolve through `src/lib/papers.ts` (`getPaperById`). Bundled papers
live in `src/data`; hosted PYQ chunks are added to the same registry once their
manifest entry is fetched. Unknown ids show a “Test not found” panel.

### Session lifecycle and persistence

The runner is an explicit phase machine: `loading → ready → running →
submitting → submitted`. `timeLeft` starts as `null` and is only populated after
the paper is ready (or from a resumed session's wall-clock remainder). The
countdown interval and the auto-submit effect are both gated on `phase ===
"running"`, `orderedQuestions.length > 0` and a hydrated paper, so a stale or
still-loading paper can never tick down or skip the exam window.

Live attempts live at `cbt_active_<testId>` (`sessionKey()`). `saveSession()`
writes only `status === "active"` sessions with `remainingSeconds > 0`. Every
Start/Retake button navigates with `?fresh=1`; the runner clears the slot and
consumes the flag with `history.replaceState`, so the next refresh can offer
Resume. Opening `/test/:testId` with a live session shows **Resume Previous
Session** vs **Start Fresh** rather than hydrating silently.

```ts
interface TestSession {
  version: 1;
  paperId: string;
  status: "active" | "submitted";
  startedAt: number;      // epoch ms
  endsAt: number;         // absolute deadline — refreshing never extends time
  submittedAt: number | null;
  remainingSeconds: number;
  currentIndex: number;
  visited: Record<string, boolean>;
  marked: Record<string, boolean>;
  answers: Record<string, string | null>; // option id | numeric string
  timeSpent: Record<string, number>;      // seconds per question id
}
```

`loadSession()` validates the version/paper and defaults missing maps; it
returns `null` for submitted or expired slots, and corrupt JSON is discarded.

### Timing and auto-submit

- `endsAt` is wall-clock based; the displayed clock is recomputed from it every
  second, so a refresh shows the true remaining time.
- Each tick credits `+1 s` to `timeSpent[currentQuestion.id]`. Time is only
  accrued while the runner is mounted and active; closing the tab freezes
  per-question credit (the overall clock still expires).
- At `timeLeft === 0` the runner auto-submits once (guarded by a ref), then
  navigates to `/analysis/<attemptId>`.
- On submission — manual or automatic — the runner clears
  `cbt_active_<testId>`, evaluates the paper, writes a UUID-keyed record to
  `localStorage.cbt_attempts_history` **first**, fires a best-effort Supabase
  `test_attempts` insert (guests/RLS/network failures are swallowed), and only
  then navigates. The record carries `testId`, `testSource`, `testTitle`,
  `responses`, `timings`, score/accuracy and the submitted session snapshot.
- Per-question time is stored in `session.timeSpent` and surfaced in the
  analysis dashboard (heatmap and solution cards).

### Marking and evaluated answers

- Section A (single) and Section B (numerical): `+4` correct, `−1` incorrect.
- Unattempted: `0`. Max score is `4 × questionCount`.
- Answered **and** Answered & Marked for Review both count as attempted in
evaluation. Marked alone does not.

### Action bar semantics (`components/cbt/TestRunner.tsx`)

| Control | Session effect |
| --- | --- |
| Save & Next | keeps the answer, clears the review mark, moves to the next question |
| Clear Response | deletes the answer, keeps the review mark |
| Mark for Review & Next | marks the question and moves to the next |
| Bookmark pill (header) | toggles the review mark without moving |
| Submit | opens the section-wise confirmation modal |

Palette state is never stored: `deriveStatus()` computes it from
`visited`/`marked`/`answers`. First visit → Not Answered (red).

### Analysis dashboard

`src/routes/AnalysisDashboard.tsx` + `src/lib/scoring.ts` (`evaluate()`). It
loads `:attemptId` from `cbt_attempts_history` first, resolves the paper from
the registry / hosted JSON / IndexedDB, then falls back to a Supabase attempt
for signed-in users. It renders explicit loading and error panels (never
`null`), and KaTeX uses `{ throwOnError: false }`.

- Total score / max, accuracy = `correct / attempted` (0 when nothing was
  attempted), attempted count, time used.
- Subject-wise breakdown with score, correct/incorrect/unattempted and accuracy bars.
- Time-per-question heatmap buckets: Fast & Correct (≤ `FAST_SECONDS` = 90 s),
  Slow & Correct, Fast & Incorrect, Slow & Incorrect, Unattempted.
- Question-by-question reviewer with the candidate's answer, correct answer,
  marking line and the stored KaTeX solution; diagrams render from
  `question.diagram` when present.

## 7. Auth, quotas and the paywall

### Schema (`supabase/schema.sql`)

| Table | Purpose | Key columns |
| --- | --- | --- |
| `profiles` | One row per auth user, created by trigger | `id` FK `auth.users`, `email`, `plan_tier`, `pdf_parses_used`, `pdf_parse_limit`, `created_at` |
| `test_attempts` | Pro cloud-synced attempts | `id`, `user_id`, `test_source` (`pyq`/`custom_pdf`), `test_title`, `score`, `max_score`, `accuracy`, `responses_json`, `created_at` |
| `custom_tests` | Pro cloud-synced PDF tests | `id`, `user_id`, `title`, `questions_json`, `created_at` |

`responses_json` is a compact array: `{ qId, ans, timeSec, status }` per
question. `status` is the derived palette state, so the dashboard can be
rebuilt without storing the whole paper.

### RLS (every table)

`ALTER TABLE ... ENABLE ROW LEVEL SECURITY` is run explicitly on all three
tables. Policies only allow `auth.uid() = id` (profiles) or
`auth.uid() = user_id` (attempts, custom tests) for SELECT, INSERT and UPDATE —
there are **no DELETE policies**.

### Billing columns are server-only

Two independent layers keep `plan_tier`, `pdf_parse_limit` and
`pdf_parses_used` out of client hands:

1. Column privileges: clients have `select` on `profiles`, `insert (id, email)`
   and `update (email)` only. `UPDATE (plan_tier | pdf_parse_limit |
   pdf_parses_used)` is revoked from `anon` and `authenticated`.
2. A `BEFORE INSERT OR UPDATE` trigger (`protect_profile_billing_columns`)
   raises `42501` if a non-service caller changes those columns, and forces
   `free / 0 / 3` defaults on any client INSERT. It recognises `service_role`
   (payment webhook) and `postgres` (SECURITY DEFINER RPC/trigger owner).

Quota consumption uses the SECURITY DEFINER RPC `consume_pdf_parse()`, which
locks the profile row, refuses Free users at the limit without incrementing,
and is the only path that changes `pdf_parses_used`. Never increment the
counter from the browser.

### Client (`src/lib/supabase.ts`)

- One `supabase` client from `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`;
  the service key never reaches the bundle.
- Auth: `getSession`, `getCurrentUser`, `signInWithPassword`,
  `signUpWithPassword` (sends `options.data.full_name`), `signInWithGoogle`
  (OAuth), `signOut`, `onAuthStateChange`.
- The signup trigger copies `raw_user_meta_data.full_name` into
  `profiles.full_name`; `AuthContext` retries the profile fetch briefly because
  the trigger/commit can lag the auth event.
- Profiles/quota: `getProfile`, `quotaFromProfile`, `fetchPdfQuota`,
  `consumePdfParse`. Signed-out visitors use a local guest counter
  (`jee-cbt:guest-pdf-parses`, limit 3) so the paywall works with no backend.
- Pro sync: `saveTestAttempt`, `listTestAttempts`, `saveCustomTest`,
  `listCustomTests`. Each throws `PaywallError('cloud_sync')` for Free or
  signed-out users; RLS still scopes rows to the caller.

### Paywall

`PaywallProvider` (wrapped around `<App />` in `main.tsx`) owns one
`QuotaPaywallModal`. Any flow calls `showPaywall(reason, quota)`:

- `reason: "pdf_limit"` — Free user is at/over `pdf_parse_limit`; triggered in
  `AccountQuotaCard` **before** uploading a PDF.
- `reason: "cloud_sync"` — Free/signed-out user clicks cloud sync, or a
  Pro-only call throws `PaywallError`.

The modal shows the PDF usage bar, Free vs Pro comparison, and an
“Upgrade to Pro” CTA driven by `VITE_PRO_CHECKOUT_URL` (with an inline notice
when checkout is not configured). `Escape`, backdrop click and “Maybe later”
close it.

### Auth UI and guest-first flow

- `src/context/AuthContext.tsx` owns the Supabase session, the matching
  `profiles` row and the global `AuthModal`. It exposes `user`, `session`,
  `profile`, `loading`, `signOut()`, `refreshProfile()`, `openAuthModal(mode)`
  and `closeAuthModal()`.
- `AuthModal` supports Google OAuth and Email + Password with Sign In / Sign Up
  tabs; signup captures `full_name` in user metadata. Email confirmation, when
  enabled in Supabase, leaves the modal showing a “confirm your email” notice.
- `SiteHeader` (`src/components/layout/SiteHeader.tsx`) is the shared twilight
  navbar: transparent over the landing hero, blurred on scroll, solid on inner
  routes. It shows “SIGN IN” for guests and a name + Free/Pro pill linking to
  `/dashboard` once signed in; `PRICING` opens the paywall modal.
- **Guest-first:** `/test/:testId` never requires auth. The runner displays
  `profile.full_name → email prefix → "Guest Aspirant"` (bound in
  `routes/TestRunner.tsx`, passed into `TestRunner`/`QuestionPalette`). The
  analysis view shows a “Sign in to save attempt & view detailed analytics”
  banner to guests.
- **Sign-in gated:** `/upload-pdf` hides the generator behind `AuthModal` until a
  user exists, because `/api/parse-pdf` verifies the JWT and server-side quota.
- `AccountQuotaCard` and the upload page read auth from `AuthContext`; they no
  longer keep their own session state.

## 8. Custom PDF generator (`/upload-pdf` + `POST /api/parse-pdf`)

Workflow: **sign in → upload → page range → extract → Quick Review & Answer Key
→ launch CBT**. The page gates the generator behind `AuthModal`; the server
verifies the JWT, so a guest can never consume quota anonymously. Nothing about
the PDF is stored on the server.

### Browser rendering (`src/lib/pdfRender.ts`)

- `pdfjs-dist` 4.x, worker loaded through Vite (`?url` on
  `pdfjs-dist/build/pdf.worker.min.mjs`).
- Upload cap: **15 MB**. Accepted types: `application/pdf` or `.pdf`.
- Each page is rendered at **1.5×** to a white-filled canvas and exported as
  **JPEG quality 0.7**; the data URL is kept for previews, cropper input and
  upload. Rendering is sequential with a progress callback and a yield between
  pages so the UI stays responsive.
- The endpoint receives only base64 JPEGs, never the PDF file.

### Page range and extraction limits

- Default range `1–5`; user edits From/To. At most **12 pages per extraction**
  (server-enforced too). Longer papers are scanned in ranges; each successful
  extraction consumes one parse.
- Images are sent as `{ images: [{ page, data }], fileName }` with
  `Authorization: Bearer <supabase access token>`.
- Server rejects non-POST, missing JWT, unreadable base64, non-JPEG magic bytes
  and oversized payloads (≈3 MB of base64).

### Endpoint security and quota

1. `createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)` (server-only env),
   `auth.getUser(token)` → 401 if invalid.
2. Read `profiles.plan_tier / pdf_parses_used / pdf_parse_limit` with the
   service client — the browser never supplies its own quota.
3. Free users at/over the limit get **402** `{ code: "pdf_limit", quota }`
   (Pro bypasses the cap).
4. `pdf_parses_used` is incremented **after** a non-empty successful extraction,
   with the service role; a failed model call never burns quota.

### Vision model

`VISION_PROVIDER=gemini|groq` selects the provider; models via
`GEMINI_MODEL` (default `gemini-3.5-flash-lite`) or `GROQ_VISION_MODEL`
(default `llama-3.2-11b-vision-preview`). Gemini gets 3 pages per request,
Groq 1 (its vision preview is most reliable single-image). Responses are forced
to JSON (`responseMimeType` / `response_format: json_object`) and parsed
leniently (fence/array salvage).

Strict output contract, per question:

```json
{
  "qNum": 1,
  "subject": "Physics",
  "type": "mcq",
  "statementLatex": "The value of $x$ is",
  "options": ["$1$", "$2$", "$3$", "$4$"],
  "hasDiagram": false,
  "diagramPage": null,
  "correctOption": null
}
```

Server normalisation: drops empty statements, coerces `subject`/`type`, pads
MCQ options to exactly 4, forces `correctOption: null` (the model never supplies
answers), renumbers `qNum` sequentially across batches.

### Quick Review & Answer Key (`/upload-pdf`)

Split screen: source page + cropper on the left, editable question cards on the
right.

- Each card edits subject, MCQ/numerical type, statement LaTeX (live KaTeX
  preview; maths must be `$...$`/`$$...$$`), four options and the correct answer.
- `DiagramCropper` lets the user drag a rectangle on a rendered page and attach
  that crop to the selected question as a JPEG snippet.
- Answer key paste: `1:A, 2:C, 3:42` (comma/newline/semicolon separated) is
  parsed by `parseAnswerKey()` and applied by question number.
- “Launch NTA CBT Test” builds a `Paper` (`buildPaper`, 2 min/question clamped to
  30–180), saves it with `savePaperFromQuestions` (IndexedDB), registers it for
  `getPaperById`, and navigates to `/test/<id>`.

### Storage

- **Free:** IndexedDB only (`papers` store) plus the localStorage pointer for the
  test registry.
- **Pro:** the same local record, then `saveCustomTest()` inserts
  `{ id, title, questions_json }` into `custom_tests` under RLS. A sync failure
  keeps the local paper and surfaces an error instead of losing the test.

### Server env (never `VITE_`)

```bash
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
VISION_PROVIDER=gemini
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
GROQ_API_KEY=
GROQ_VISION_MODEL=llama-3.2-11b-vision-preview
```

## 9. Twilight Horizon / Sky-Blue Light themes and the landing page

Every route except the CBT runner shares one themable visual system with two
modes: **Dark Mode** (“dark”, the Twilight default) and **Sky-Blue Light Mode**
(“light”). `ThemeContext` (`src/context/ThemeContext.tsx`) stores the choice in
`localStorage` under `jee-theme` (default `"dark"`), toggles
`<html data-theme="dark" | "light">` and syncs across tabs. `index.html`
applies the stored theme in a pre-paint script so Light Mode never flashes dark.
`ThemeToggle` (`src/components/layout/ThemeToggle.tsx`, a Sun/Moon pill) sits in
`SiteHeader` on every non-exam page and in the `/upload-pdf` header.

The `twilight-*` Tailwind colours are CSS **channel** variables, so every existing
utility flips with the attribute. Tokens live in `:root` (dark) and
`[data-theme="light"]` in `src/index.css`.

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `twilight-bg` | `#0B121B` | `#EAF5FC` | Page background |
| `twilight-obsidian` | `#080F18` | `#F4FBFF` | Navbar on scroll, section bands, modal headers |
| `twilight-surface` | `#121C29` | `#FFFFFF` | Cards (`.glass-card` is 80% white in light) |
| `twilight-sunken` | `#0E1724` | `#F7FCFF` | Inputs, inset tiles |
| `twilight-line` | `rgba(216,181,134,0.16)` | `rgba(14,116,184,0.18)` | Hairline borders |
| `twilight-edge` | `rgba(216,181,134,0.28)` | `rgba(14,116,184,0.30)` | Input borders |
| `twilight-ink` | `#F4F2EE` | `#0E2238` | Primary text |
| `twilight-body` | `#C3CBD6` | `#1E3E5A` | Dense body text |
| `twilight-muted` | `#9CA8B8` | `#355470` | Secondary text |
| `twilight-faint` | `#7F8B9B` | `#5C7A94` | Captions |
| `twilight-gold` | `#D8B586` | `#9E6B20` | Primary accent |
| `twilight-gold-hover` | `#E8C696` | `#B8812F` | Accent hover |

Landing in Light Mode uses the airy sky gradient
`linear-gradient(180deg,#6EC1F0 0%,#A9DCF7 48%,#E6F4FC 100%)`
(`.landing-shell`), while inner pages sit on the soft `#EAF5FC` canvas.
The hero CTA (`.cta-ring`, `.cta-label`) is gold-outlined in Dark and
`#0E2238`-outlined, filling with ink and an ivory arrow on hover, in Light.
`.cbt-btn-primary` becomes an ink button with ivory text in Light. The gold
headline gains a warm white sheen (`.hero-gold`) to stay readable on sky blue.

Fonts: **Plus Jakarta Sans** for UI and **Outfit** for display editorial headings,
loaded in `index.html`. The hero headline uses `font-display font-light` (300)
with negative tracking; body copy stays at 12–14 px with generous leading.

### CRITICAL: exam isolation

- `src/routes/TestRunner.tsx` wraps the runner in `<div className="nta-exam-scope">`.
  `.nta-exam-scope` (in `src/index.css`) forces `background: #ffffff`,
  `color: #222222`, `color-scheme: light` and `isolation: isolate`, overriding the
  app body in either mode. No `[data-theme]` rule targets the exam scope, so
  toggling Dark/Light never changes the CBT screen.
- The CBT components (`components/cbt/*`) keep their hard-coded NTA values:
  white canvas, `#E6F3FA` sidebar, `#222222` top bar, `#1976D2` buttons. Never
  substitute twilight tokens, `.glass-card`, `.cbt-btn-*` or translucent gold
  borders inside the exam.
- Auth and paywall modals render outside the exam scope (they sit under the app
  providers), so they use the dark theme freely.
- When adding a new exam-surface style, prefer explicit hex values or a dedicated
  `.nta-*` class over shared app utilities.

### Landing page (`/`)

- `src/routes/LandingPage.tsx` is a full-viewport (`min-h-screen`) hero with the
  editorial column on the left ≈42% and the archway focal point at ≈62%.
- Navbar: `SiteHeader overlay` is transparent until 16 px of scroll, then
  `twilight-bg/85` + backdrop blur + hairline. Links: PYQ BANK (`/pyqs`),
  PDF TO CBT (`/upload-pdf`), ANALYTICS (`/analytics`), PRICING (opens the
  paywall), the Sun/Moon `ThemeToggle`, then SIGN IN or the profile pill.
- Copy: “Step through” in ivory, “to 99%ile & your dream NIT.” in champagne gold,
  the muted one-line value proposition, then the 48 px circular arrow CTA
  (`GET STARTED` → `/pyqs`) and the animated `SCROLL` hairline.
- Below the fold: three glass feature cards (NTA CBT Fidelity, PYQ Archive,
  Custom PDF-to-CBT Engine) numbered `01–03` with gold hairlines.

### `ArchwayHeroScene`

The scene (`src/components/landing/ArchwayHeroScene.tsx`) is a layered SVG of a
**sculpted quartz gateway in 3/4 perspective**: yawed ~25° around the vertical
axis, right-of-centre (~62% X), inside a 1440×900 viewBox. Every pillar edge is
strictly plumb — no 2D `rotate()` on the architecture.

1. **Sloping lintel**: top edge slopes up left→right (left ≈14%, right ≈8%), and
   the base slopes down left→right, so the right side reads closer.
2. **Front face**: trapezoid with an asymmetrical arched cutout on the same plane
   (left pillar 128 px, right pillar 152 px).
3. **Inner-left depth wall + arch underside**: a warm `#E8C696 → #A88355`
   (Dark) / `#FFFDF8 → #F6E2BE` (Light) ribbon along the inner-left jamb and
   arch soffit, with a 2 px luminous edge and veins across the inner wall.
4. **Outer-right bevel**: a slim vertical front catching specular rim light.

Materials: Dark front face is moonlit slate-quartz (`#2B3E54 → #516B87`) under a
`#080F18 → #162436` sky with a `#D8B586` low-right sunset glow and a veiled
moon top-left; Light front face is glacier quartz (`#A9C8E2 → #CFE4F5`,
`#7FA4C4` facet shadows, `#FFFFFF` edges) under `#4BA8E6 → #8ACCF4 →
#D9F0FC` so it never washes out. Both modes layer crisp facet planes, ~15%
mineral veins and 1–2 px specular highlights along the silhouette and arch.

Atmosphere and ground: three parallax cloud layers (`scene-cloud-back/mid/front`,
46–96 s) — two behind the gateway and one wisp in front of the mid-section of
the pillars; a reflective water plane below; a sleek causeway running from the
bottom-left foreground into the opening; ascending `99 %ile` / `DREAM NIT` stairs
in golden mist; and the silhouetted aspirant in front of the gateway with an
angled shadow.

Motion is GPU-only (`transform`/`opacity`): mist drifts over 42 s/56 s, stars
twinkle at 7 s, the arch glow breathes at 12 s (`@keyframes` in `index.css`).
All of it is disabled under `prefers-reduced-motion: reduce`.

### Theming secondary routes

`/pyqs`, `/dashboard`, `/analytics`, `/upload-pdf`, `/test/:testId/analysis`,
the auth modal, the paywall modal and the 404 all use the twilight palette:
`#121C29` cards, gold hairlines and gold primary buttons with `#0B121B` text.
The `/analytics` route redirects to the analysis dashboard when the sample
session is already submitted; otherwise it shows the themed empty state.

## Folder structure

```
api/parse-pdf.js              JWT + quota + vision extraction endpoint (stateless)
supabase/schema.sql           Tables, RLS policies, billing guard trigger, quota RPC
knowledge.md                  This document
src/
  App.tsx                     Router: /, /pyqs, /dashboard, /analytics, /test/*, /upload-pdf
  main.tsx                    React root + Theme/Paywall/Auth providers
  index.css                   Twilight theme, glass buttons, hero motion, exam scope
  types.ts                    Paper, Question (with optional diagram), statuses
  context/AuthContext.tsx     Session + profile + global AuthModal
  context/ThemeContext.tsx    Dark/Light theme in localStorage → data-theme
  components/
    landing/ArchwayHeroScene.tsx  Cinematic twilight archway (SVG + CSS motion)
    layout/SiteHeader.tsx         Shared navbar (transparent → blur, auth pill)
    layout/ThemeToggle.tsx        Sun/Moon theme pill for non-exam pages
    account/AccountQuotaCard.tsx  Profile, quota meters, cloud sync
    auth/AuthModal.tsx            Google + email/password auth UI
    paywall/QuotaPaywallModal.tsx Free vs Pro upgrade modal
    paywall/PaywallProvider.tsx   Global showPaywall() context
    upload/DiagramCropper.tsx     Drag-to-crop figure snippets from a page
    upload/DraftEditor.tsx        LaTeX/options/answer editor card
  components/cbt/
    TestRunner.tsx            MathonGo/NTA shell: top bars, 6 tabs, question pane, actions
    QuestionPalette.tsx       #E6F3FA sidebar, clip-path shapes, legend, 4-column grid
    NumericKeypad.tsx         NTA virtual keypad (digits, minus, dot, ⌫, clear)
    SubmitConfirmModal.tsx    Section-wise attempted/unattempted confirmation
  routes/
    LandingPage.tsx           Editorial hero, scroll cue, 3-card feature showcase
    PyqBank.tsx               PYQ archive listing and start-test CTA
    Dashboard.tsx             Control room at /dashboard (tests, PDF, quota)
    Analytics.tsx             Latest submitted analysis or an empty state
    TestRunner.tsx            Route wrapper → .nta-exam-scope → runner
    AnalysisDashboard.tsx     Score, accuracy, breakdown, heatmap, solutions
    UploadPdf.tsx             Sign-in gate, upload, extraction and review editor
  data/samplePyq.json         6 bundled sample questions (CDN fixture schema)
  lib/
    session.ts                localStorage session + derived status + timing
    sections.ts               Six-section NTA plan (A: MCQ, B: numerical)
    scoring.ts                Marking rules, evaluate(), time buckets
    papers.ts                 testId → Paper registry (sample + imported PDFs)
    localPapers.ts            localStorage pointer for imported PDF papers
    pdfRender.ts              pdfjs-dist rasteriser (1.5× JPEG, 15 MB cap)
    pdfExtraction.ts          Extraction contract, answer-key parser, paper builder
    format.ts                 HH:MM:SS / MM:SS countdown / duration formatters
    supabase.ts               Auth, profiles, quota RPC, Pro sync, PaywallError
    indexedDb.ts              idb schema + helpers for local papers/attempts
    pyq.ts                    CDN chunk manifest/paper loaders
    hostedPapers.ts           actual paper JSON → Paper mapping (diagrams, tables)
    tex.tsx                   KaTeX renderers for $…$ and $$…$$
    status.ts                 Official NTA palette colours/labels
  react-katex.d.ts            Types for react-katex
  vite-env.d.ts               Typed import.meta.env
index.html                    Pre-paint data-theme script, fonts, theme-color
tailwind.config.js            Twilight channel tokens + NTA + state, display font
vite.config.ts                Static client build; loopback dev server
```

## Environment

```bash
cp .env.example .env
# VITE_SUPABASE_URL=https://<project>.supabase.co
# VITE_SUPABASE_ANON_KEY=<public anon key>   (never service_role)
# VITE_PYQ_BASE_URL=https://<r2-custom-domain>   (optional locally)
```

## Commands

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run typecheck
npm run build
```

## Adding a new question type

1. Extend `QuestionType` and `Question` in `src/types.ts`.
2. Add the CDN chunk shape in `knowledge.md` + publish a chunk.
3. Render it in `components/cbt/TestRunner.tsx` (keep options inside the question card).
4. Update `applyValue`/`submit` in `App.tsx` for its answer encoding.

Do not add a second data path (e.g. a second database) for a new type; extend
the static chunk schema or the existing Supabase tables instead.
