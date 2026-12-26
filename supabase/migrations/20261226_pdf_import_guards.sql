-- Server-only reservations for PDF provider work. Apply before deploying the
-- matching API. Each started import consumes one allowance, even on failure.
begin;
create table if not exists public.pdf_import_jobs (
  id uuid primary key,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  total_batches integer not null check (total_batches between 1 and 30),
  next_batch integer not null default 0,
  pages_claimed integer not null default 0
);
alter table public.pdf_import_jobs enable row level security;
revoke all on public.pdf_import_jobs from public, anon, authenticated;

create or replace function public.claim_pdf_import_batch(
  p_user_id uuid, p_job_id uuid, p_batch integer, p_total integer, p_pages integer
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job public.pdf_import_jobs%rowtype;
  v_profile public.profiles%rowtype;
  v_limit integer;
  v_tier text;
  v_used integer;
begin
  if p_user_id is null or p_job_id is null or p_batch is null or p_total is null or p_pages is null
     or p_total < 1 or p_total > 30 or p_batch < 0 or p_batch >= p_total
     or p_pages < 1 or p_pages > 2 then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- Serialize reservation checks across function instances, including the
  -- global budget. The lock is released when this transaction commits.
  perform pg_advisory_xact_lock(78319261);
  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found then return jsonb_build_object('status', 'profile_missing'); end if;
  v_tier := case
    when v_profile.plan_tier = 'ultra' and (v_profile.plan_expires_at is null or v_profile.plan_expires_at > now()) then 'ultra'
    when v_profile.plan_tier = 'pro_plus' and (v_profile.plan_expires_at is null or v_profile.plan_expires_at > now()) then 'pro_plus'
    when v_profile.plan_tier = 'pro' and v_profile.trial_ends_at > now() then 'pro'
    when now() < timestamptz '2027-02-16 18:30:00+00' then 'pro'
    else 'starter' end;
  v_limit := case v_tier when 'ultra' then 0 when 'pro_plus' then 30 when 'pro' then 10 else 3 end;
  v_used := v_profile.pdf_parses_used;
  if p_batch = 0 then
    if exists (select 1 from public.pdf_import_jobs where id = p_job_id) then
      return jsonb_build_object('status', 'invalid');
    end if;
    if v_tier <> 'ultra' and v_used >= v_limit then
      return jsonb_build_object('status', 'quota', 'tier', v_tier, 'used', v_used, 'limit', v_limit);
    end if;
    if (select count(*) from public.pdf_import_jobs where user_id = p_user_id and created_at >= now() - interval '24 hours') >= 5
       or (select count(*) from public.pdf_import_jobs where created_at >= now() - interval '24 hours') >= 100 then
      return jsonb_build_object('status', 'rate_limited');
    end if;
    insert into public.pdf_import_jobs(id, user_id, total_batches) values (p_job_id, p_user_id, p_total);
    update public.profiles set pdf_parses_used = pdf_parses_used + 1 where id = p_user_id returning pdf_parses_used into v_used;
  end if;
  select * into v_job from public.pdf_import_jobs where id = p_job_id for update;
  if not found or v_job.user_id <> p_user_id or v_job.total_batches <> p_total
     or v_job.next_batch <> p_batch or v_job.created_at < now() - interval '30 minutes'
     or v_job.pages_claimed + p_pages > 30 then
    return jsonb_build_object('status', 'invalid');
  end if;
  update public.pdf_import_jobs set next_batch = next_batch + 1, pages_claimed = pages_claimed + p_pages where id = p_job_id;
  return jsonb_build_object('status', 'ok', 'tier', v_tier, 'used', v_used, 'limit', v_limit);
end $$;
revoke all on function public.claim_pdf_import_batch(uuid, uuid, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_pdf_import_batch(uuid, uuid, integer, integer, integer) to service_role;
commit;
