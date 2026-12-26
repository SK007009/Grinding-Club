begin;
create table if not exists public.feedback_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  email text check (email is null or char_length(email) <= 254),
  category text not null check (category in ('bug', 'question_error', 'pdf_parse', 'billing', 'feature', 'other')),
  message text not null check (char_length(message) between 5 and 2000),
  page_url text check (page_url is null or char_length(page_url) <= 500),
  context jsonb not null default '{}'::jsonb,
  plan_tier text,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  created_at timestamptz not null default now()
);
alter table public.feedback_reports enable row level security;
revoke all on public.feedback_reports from public, anon, authenticated;
create index if not exists feedback_reports_created_at_idx on public.feedback_reports(created_at);
create index if not exists feedback_reports_user_created_idx on public.feedback_reports(user_id, created_at);

-- Shared, transactional limits. Anonymous traffic has a shared bucket; it is
-- not an IP-based limit and can be exhausted by other anonymous visitors.
create or replace function public.submit_feedback_report(
  p_user_id uuid, p_email text, p_category text, p_message text,
  p_page_url text, p_context jsonb, p_plan_tier text
) returns text language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(78319263);
  if (select count(*) from public.feedback_reports where created_at > now() - interval '10 minutes') >= 100
     or (p_user_id is null and (select count(*) from public.feedback_reports where user_id is null and created_at > now() - interval '10 minutes') >= 30)
     or (p_user_id is not null and (select count(*) from public.feedback_reports where user_id = p_user_id and created_at > now() - interval '10 minutes') >= 5) then
    return 'rate_limited';
  end if;
  insert into public.feedback_reports(user_id, email, category, message, page_url, context, plan_tier)
  values (p_user_id, p_email, p_category, p_message, p_page_url, p_context, p_plan_tier);
  return 'ok';
end $$;
revoke all on function public.submit_feedback_report(uuid, text, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_feedback_report(uuid, text, text, text, text, jsonb, text) to service_role;
commit;
