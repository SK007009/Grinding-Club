-- ============================================================================
-- Grinder's Club — Supabase schema (single multi-tenant backend)
--
-- Apply with:  supabase db push
--   or paste this file into the Supabase SQL editor.
--
-- Security model
-- --------------
-- * One Supabase project for every user. Tenancy is isolated by RLS on
--   auth.uid(), never by per-user projects.
-- * Billing columns (plan_tier, pdf_parse_limit) and the usage counter
--   (pdf_parses_used) are immutable for clients. Only the service_role key
--   (payment webhook / quota service) may change them, enforced by BOTH
--   column-level GRANTs and a BEFORE INSERT OR UPDATE trigger.
-- * Quota consumption goes through the SECURITY DEFINER function
--   public.consume_pdf_parse(), so clients cannot reset their own counter.
-- ============================================================================

begin;

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. profiles — one row per auth user, created by trigger on signup
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  plan_tier text not null default 'starter' check (plan_tier in ('starter', 'pro', 'pro_plus', 'ultra')),
  pdf_parses_used integer not null default 0 check (pdf_parses_used >= 0),
  pdf_parse_limit integer not null default 3 check (pdf_parse_limit >= 0),
  created_at timestamptz not null default now()
);

-- Existing projects: add the display name captured at signup.
alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists trial_ends_at timestamptz;
alter table public.profiles add column if not exists plan_expires_at timestamptz;

-- 4-tier migration: normalize legacy rows before replacing the old check.
alter table public.profiles drop constraint if exists profiles_plan_tier_check;
update public.profiles
   set plan_tier = 'starter'
 where plan_tier = 'free';
alter table public.profiles alter column plan_tier set default 'starter';
alter table public.profiles
  add constraint profiles_plan_tier_check
  check (plan_tier in ('starter', 'pro', 'pro_plus', 'ultra'));

comment on column public.profiles.plan_tier is
  'Billing-managed. Only the service_role key may change this column.';
comment on column public.profiles.pdf_parse_limit is
  'Billing-managed. Only the service_role key may change this column.';
comment on column public.profiles.pdf_parses_used is
  'Quota-managed. Incremented only by public.consume_pdf_parse().';
comment on column public.profiles.trial_ends_at is
  'Billing-managed. End of the 14-day Pro signup trial.';
comment on column public.profiles.plan_expires_at is
  'Billing-managed. Paid Pro Plus / Ultra period end.';

-- ----------------------------------------------------------------------------
-- Billing-column guard (trigger). Runs for every INSERT/UPDATE, including
-- service_role and SECURITY DEFINER calls.
-- ----------------------------------------------------------------------------
-- IMPORTANT: this trigger function is SECURITY INVOKER on purpose. Inside a
-- SECURITY DEFINER function `current_user` is the owner (postgres), which would
-- make every caller look privileged. As an invoker trigger it sees the real
-- session role: `authenticated` for browser clients, `service_role` for the
-- billing webhook, and `postgres` when fired from a SECURITY DEFINER RPC.
create or replace function public.protect_profile_billing_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  caller_is_service boolean :=
    coalesce(auth.role(), '') = 'service_role'
    or current_user in ('service_role', 'postgres', 'supabase_admin');
begin
  if tg_op = 'INSERT' then
    -- Clients can never create a Pro profile or a custom limit.
    if caller_is_service then
      return new;
    end if;
    new.plan_tier := 'starter';
    new.pdf_parses_used := 0;
    new.pdf_parse_limit := 3;
    new.trial_ends_at := null;
    new.plan_expires_at := null;
    return new;
  end if;

  if not caller_is_service then
    if new.plan_tier is distinct from old.plan_tier then
      raise exception 'plan_tier is managed by the billing service'
        using errcode = '42501';
    end if;

    if new.pdf_parse_limit is distinct from old.pdf_parse_limit then
      raise exception 'pdf_parse_limit is managed by the billing service'
        using errcode = '42501';
    end if;

    if new.pdf_parses_used is distinct from old.pdf_parses_used then
      raise exception 'pdf_parses_used is managed by the quota service'
        using errcode = '42501';
    end if;

    if new.trial_ends_at is distinct from old.trial_ends_at then
      raise exception 'trial_ends_at is managed by the billing service'
        using errcode = '42501';
    end if;

    if new.plan_expires_at is distinct from old.plan_expires_at then
      raise exception 'plan_expires_at is managed by the billing service'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_protect_billing on public.profiles;
create trigger trg_profiles_protect_billing
  before insert or update on public.profiles
  for each row
  execute function public.protect_profile_billing_columns();

-- ----------------------------------------------------------------------------
-- New-user trigger: every signup gets the 14-day Early Bird Pro trial with
-- 10 PDF parses. After the trial the app treats the account as Starter (3).
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (
    id, email, full_name, plan_tier, trial_ends_at,
    pdf_parses_used, pdf_parse_limit
  )
  values (
    new.id,
    new.email,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), '')
    ),
    'pro',
    now() + interval '14 days',
    0,
    10
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- Quota RPC: atomically check + increment the caller's PDF parse counter.
-- Returns allowed=false without incrementing when a Free user is at the limit.
-- ----------------------------------------------------------------------------
create or replace function public.consume_pdf_parse()
returns table (allowed boolean, used integer, max_allowed integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tier text;
  v_used integer;
  v_limit integer;
  v_trial_ends_at timestamptz;
  v_plan_expires_at timestamptz;
  v_uncapped boolean := false;
begin
  select p.plan_tier, p.pdf_parses_used, p.pdf_parse_limit,
         p.trial_ends_at, p.plan_expires_at
    into v_tier, v_used, v_limit, v_trial_ends_at, v_plan_expires_at
  from public.profiles p
  where p.id = auth.uid()
  for update;

  if not found then
    raise exception 'profile not found for user %', auth.uid()
      using errcode = '42501';
  end if;

  -- Early Bird rules: Ultra is uncapped while unexpired; Pro Plus allows 30
  -- imports; Pro allows 10 during its 14-day trial; everything else gets 3.
  if v_tier = 'ultra'
     and (v_plan_expires_at is null or v_plan_expires_at > now()) then
    v_uncapped := true;
  elsif v_tier = 'pro_plus'
        and (v_plan_expires_at is null or v_plan_expires_at > now()) then
    v_limit := 30;
  elsif v_tier = 'pro'
        and v_trial_ends_at is not null
        and v_trial_ends_at > now() then
    v_limit := 10;
  else
    v_limit := 3;
  end if;

  -- Starter, expired trial, or expired paid plan: enforce the Starter cap.
  if not v_uncapped and v_used >= v_limit then
    return query select false, v_used, v_limit;
    return;
  end if;

  update public.profiles
     set pdf_parses_used = pdf_parses_used + 1
   where id = auth.uid()
   returning pdf_parses_used into v_used;

  return query select true, v_used, v_limit;
end;
$$;

-- ----------------------------------------------------------------------------
-- Billing webhook events — server-only idempotency log.
-- event_id is the provider event id, so a retried delivery is a no-op.
-- No client grants and no policies: only service_role can read or write.
-- ----------------------------------------------------------------------------
create table if not exists public.billing_events (
  event_id text primary key,
  provider text not null,
  event_type text not null,
  payload_hash text not null,
  received_at timestamptz not null default now()
);

alter table public.billing_events enable row level security;
revoke all on table public.billing_events from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. test_attempts — Pro cloud-synced attempts
-- ----------------------------------------------------------------------------
create table if not exists public.test_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  test_source text not null check (test_source in ('pyq', 'custom_pdf')),
  test_title text not null,
  score numeric not null default 0,
  max_score numeric not null default 0 check (max_score >= 0),
  accuracy numeric not null default 0 check (accuracy >= 0 and accuracy <= 100),
  responses_json jsonb not null default '[]'::jsonb
    check (jsonb_typeof(responses_json) = 'array'),
  created_at timestamptz not null default now()
);

comment on column public.test_attempts.responses_json is
  'Compact responses: [{"qId": "...", "ans": "B", "timeSec": 42, "status": "answered"}]';

create index if not exists test_attempts_user_created_idx
  on public.test_attempts (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 3. custom_tests — Pro cloud-synced PDF tests
-- ----------------------------------------------------------------------------
create table if not exists public.custom_tests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  questions_json jsonb not null default '[]'::jsonb
    check (jsonb_typeof(questions_json) = 'array'),
  created_at timestamptz not null default now()
);

create index if not exists custom_tests_user_created_idx
  on public.custom_tests (user_id, created_at desc);

-- responses_json now carries the advanced telemetry object (durationSec,
-- subjectSplit, intervalJourney, questionMetrics, reattemptResults) instead of
-- a bare array. Older rows stay readable either way.
alter table public.test_attempts
  drop constraint if exists test_attempts_responses_json_check;
alter table public.test_attempts
  add constraint test_attempts_responses_json_check
  check (jsonb_typeof(responses_json) in ('array', 'object'));

-- ----------------------------------------------------------------------------
-- 4. mistake_entries — Mistakes Hub (auto-fed on every submit)
-- ----------------------------------------------------------------------------
create table if not exists public.mistake_entries (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  question_id text not null,
  test_id text,
  test_title text,
  subject text not null,
  chapter text not null default 'Uncategorized',
  difficulty text not null default 'untagged',
  question_snapshot jsonb not null default '{}'::jsonb
    check (jsonb_typeof(question_snapshot) = 'object'),
  wrong_count integer not null default 1 check (wrong_count >= 1),
  last_status text not null default 'incorrect'
    check (last_status in ('correct', 'incorrect', 'unattempted')),
  error_tag text
    check (error_tag is null or error_tag in (
      'Conceptual Gap', 'Formula Forgotten', 'Silly Mistake',
      'Time Pressure', 'Misread Question'
    )),
  mastery_status text not null default 'active'
    check (mastery_status in ('active', 'reattempted', 'mastered')),
  notebook_ids text[] not null default '{}',
  personal_note text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists mistake_entries_user_updated_idx
  on public.mistake_entries (user_id, updated_at desc);

-- ----------------------------------------------------------------------------
-- 5. revision_notebooks — custom revision notebooks
-- ----------------------------------------------------------------------------
create table if not exists public.revision_notebooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  subject text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists revision_notebooks_user_created_idx
  on public.revision_notebooks (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 6. shift_benchmarks — public read-only cache of live 99%ile cutoffs
-- ----------------------------------------------------------------------------
create table if not exists public.shift_benchmarks (
  shift_key text primary key,
  paper_title text not null,
  p99_score integer not null,
  p95_score integer,
  p90_score integer,
  source_title text,
  source_url text,
  is_estimated boolean default false,
  updated_at timestamptz default now()
);

-- ----------------------------------------------------------------------------
-- Row Level Security — enabled explicitly on EVERY table
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.test_attempts enable row level security;
alter table public.custom_tests enable row level security;
alter table public.mistake_entries enable row level security;
alter table public.revision_notebooks enable row level security;
alter table public.shift_benchmarks enable row level security;

-- profiles: a user may read/insert/update only their own row.
drop policy if exists "profiles_select_self" on public.profiles;
create policy "profiles_select_self" on public.profiles
  for select to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles
  for insert to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- test_attempts: SELECT / INSERT / UPDATE only on your own attempts.
drop policy if exists "test_attempts_select_own" on public.test_attempts;
create policy "test_attempts_select_own" on public.test_attempts
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "test_attempts_insert_own" on public.test_attempts;
create policy "test_attempts_insert_own" on public.test_attempts
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "test_attempts_update_own" on public.test_attempts;
create policy "test_attempts_update_own" on public.test_attempts
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- custom_tests: SELECT / INSERT / UPDATE only on your own tests.
drop policy if exists "custom_tests_select_own" on public.custom_tests;
create policy "custom_tests_select_own" on public.custom_tests
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "custom_tests_insert_own" on public.custom_tests;
create policy "custom_tests_insert_own" on public.custom_tests
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "custom_tests_update_own" on public.custom_tests;
create policy "custom_tests_update_own" on public.custom_tests
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- mistake_entries: your own mistakes only, including removal from the hub.
drop policy if exists "mistake_entries_select_own" on public.mistake_entries;
create policy "mistake_entries_select_own" on public.mistake_entries
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "mistake_entries_insert_own" on public.mistake_entries;
create policy "mistake_entries_insert_own" on public.mistake_entries
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "mistake_entries_update_own" on public.mistake_entries;
create policy "mistake_entries_update_own" on public.mistake_entries
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "mistake_entries_delete_own" on public.mistake_entries;
create policy "mistake_entries_delete_own" on public.mistake_entries
  for delete to authenticated
  using (auth.uid() = user_id);

-- revision_notebooks: your own notebooks only.
drop policy if exists "revision_notebooks_select_own" on public.revision_notebooks;
create policy "revision_notebooks_select_own" on public.revision_notebooks
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "revision_notebooks_insert_own" on public.revision_notebooks;
create policy "revision_notebooks_insert_own" on public.revision_notebooks
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "revision_notebooks_update_own" on public.revision_notebooks;
create policy "revision_notebooks_update_own" on public.revision_notebooks
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "revision_notebooks_delete_own" on public.revision_notebooks;
create policy "revision_notebooks_delete_own" on public.revision_notebooks
  for delete to authenticated
  using (auth.uid() = user_id);

-- shift_benchmarks: everyone can read the shared cache, nobody can write it
-- from the browser. The server uses service_role, which bypasses RLS.
drop policy if exists "shift_benchmarks_select_public" on public.shift_benchmarks;
create policy "shift_benchmarks_select_public" on public.shift_benchmarks
  for select to anon, authenticated
  using (true);

-- No DELETE policies for attempts and custom tests: append/update only.

-- ----------------------------------------------------------------------------
-- Privileges — RLS filters rows, GRANTs restrict columns.
-- ----------------------------------------------------------------------------
revoke all on table public.profiles from anon;
revoke all on table public.test_attempts from anon;
revoke all on table public.custom_tests from anon;
revoke all on table public.mistake_entries from anon;
revoke all on table public.revision_notebooks from anon;

-- Profiles: read own row; the only client-writable column is email.
revoke all on table public.profiles from authenticated;
grant select on table public.profiles to authenticated;
grant insert (id, email) on table public.profiles to authenticated;
grant update (email) on table public.profiles to authenticated;

-- Billing + usage columns can never be written by a client, even if a policy
-- were loosened later. Only service_role (which bypasses RLS) retains them.
revoke update (plan_tier) on table public.profiles from authenticated, anon;
revoke update (pdf_parse_limit) on table public.profiles from authenticated, anon;
revoke update (pdf_parses_used) on table public.profiles from authenticated, anon;
revoke update (trial_ends_at) on table public.profiles from authenticated, anon;
revoke update (plan_expires_at) on table public.profiles from authenticated, anon;

revoke all on table public.test_attempts from authenticated;
grant select, insert, update on table public.test_attempts to authenticated;

revoke all on table public.custom_tests from authenticated;
grant select, insert, update on table public.custom_tests to authenticated;

revoke all on table public.mistake_entries from anon;
revoke all on table public.mistake_entries from authenticated;
grant select, insert, update, delete on table public.mistake_entries to authenticated;

revoke all on table public.revision_notebooks from anon;
revoke all on table public.revision_notebooks from authenticated;
grant select, insert, update, delete on table public.revision_notebooks to authenticated;

-- shift_benchmarks: public read-only. Only the service_role key may upsert.
revoke all on table public.shift_benchmarks from anon;
revoke all on table public.shift_benchmarks from authenticated;
grant select on table public.shift_benchmarks to anon, authenticated;

-- Quota RPC
revoke all on function public.consume_pdf_parse() from public, anon;
grant execute on function public.consume_pdf_parse() to authenticated;

-- Internal trigger functions are not callable by clients.
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.protect_profile_billing_columns() from public, anon, authenticated;

commit;
