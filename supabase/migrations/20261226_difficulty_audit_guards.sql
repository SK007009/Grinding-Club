begin;
create table if not exists public.difficulty_audit_claims (
  id bigint generated always as identity primary key,
  paper_id text not null,
  user_id uuid not null,
  created_at timestamptz not null default now()
);
alter table public.difficulty_audit_claims enable row level security;
revoke all on public.difficulty_audit_claims from public, anon, authenticated;

create or replace function public.claim_difficulty_audit(p_user_id uuid, p_paper_id text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_user_id is null or p_paper_id is null or length(p_paper_id) < 1 or length(p_paper_id) > 200 then return 'invalid'; end if;
  perform pg_advisory_xact_lock(78319262);
  if exists (select 1 from public.pyq_difficulty_audits where paper_id = p_paper_id) then return 'exists'; end if;
  if exists (select 1 from public.difficulty_audit_claims where paper_id = p_paper_id and created_at >= now() - interval '24 hours') then return 'paper_limited'; end if;
  if (select count(*) from public.difficulty_audit_claims where user_id = p_user_id and created_at >= now() - interval '24 hours') >= 3
    or (select count(*) from public.difficulty_audit_claims where created_at >= now() - interval '24 hours') >= 20 then return 'rate_limited'; end if;
  insert into public.difficulty_audit_claims(paper_id, user_id) values (p_paper_id, p_user_id);
  return 'ok';
end $$;
revoke all on function public.claim_difficulty_audit(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_difficulty_audit(uuid, text) to service_role;
commit;
