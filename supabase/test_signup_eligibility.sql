-- Run after installing the migration in a disposable Supabase database.
begin;
do $$
declare result jsonb;
begin
  result := public.hook_require_signup_eligibility('{"user":{"app_metadata":{"provider":"email"},"user_metadata":{"age_eligibility_confirmed":true}}}'::jsonb);
  if result <> '{}'::jsonb then raise exception 'confirmed email signup rejected'; end if;
  for result in select public.hook_require_signup_eligibility(value) from (values
    ('{}'::jsonb),
    ('{"user":{"app_metadata":{"provider":"email"},"user_metadata":{}}}'::jsonb),
    ('{"user":{"app_metadata":{"provider":"email"},"user_metadata":{"age_eligibility_confirmed":false}}}'::jsonb),
    ('{"user":{"app_metadata":{"provider":"email"},"user_metadata":{"age_eligibility_confirmed":"true"}}}'::jsonb),
    ('{"user":{"app_metadata":{"provider":"google"},"user_metadata":{"age_eligibility_confirmed":true}}}'::jsonb)
  ) as cases(value) loop
    if result->'error'->>'http_code' is distinct from '403' then raise exception 'invalid signup accepted'; end if;
  end loop;
end $$;
rollback;
