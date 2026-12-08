-- ============================================================================
-- pyq_difficulty_audits — one immutable AI difficulty audit per official PYQ.
--
-- Written only by the server (service_role in api/audit-difficulty.js) and
-- readable by everyone, so a paper locks for all visitors at once. There is no
-- client write path: the audit is frozen after the first insert.
-- ============================================================================

begin;

create table if not exists public.pyq_difficulty_audits (
  paper_id text primary key,
  -- { "<question.id>": "Easy" | "Medium" | "Hard" } — every question tagged.
  tags_json jsonb not null,
  audited_at timestamptz not null default now()
);

comment on table public.pyq_difficulty_audits is
  'Frozen one-time Gemini difficulty audit per official PYQ paper (server-written, public read).';

alter table public.pyq_difficulty_audits enable row level security;

drop policy if exists "pyq_difficulty_audits_select_public"
  on public.pyq_difficulty_audits;
create policy "pyq_difficulty_audits_select_public"
  on public.pyq_difficulty_audits
  for select to anon, authenticated
  using (true);

-- Public read-only: only service_role (which bypasses RLS) may write.
revoke all on table public.pyq_difficulty_audits from anon, authenticated;
grant select on table public.pyq_difficulty_audits to anon, authenticated;

commit;
