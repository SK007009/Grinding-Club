-- Configure this function as Supabase Auth's Before User Created hook after
-- deploying the client that supplies age_eligibility_confirmed. Merely applying
-- this migration does not activate the hook.
begin;
create or replace function public.hook_require_signup_eligibility(event jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  -- Provider-controlled metadata is required: an OAuth profile must not be
  -- able to supply a similarly named field to bypass this email signup flow.
  if event->'user'->'app_metadata'->>'provider' = 'email'
     and event->'user'->'user_metadata'->'age_eligibility_confirmed' = 'true'::jsonb then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'Sign up using the app and confirm the age and guardian requirements.'
  ));
end;
$$;
revoke all on function public.hook_require_signup_eligibility(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_require_signup_eligibility(jsonb) to supabase_auth_admin;
commit;
