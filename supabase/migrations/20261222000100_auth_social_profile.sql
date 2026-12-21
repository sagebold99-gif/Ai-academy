-- Sign in with GitHub and LinkedIn: fill the new profile from what those providers send.
-- - LinkedIn (provider linkedin_oidc) sends its photo as `picture`, not `avatar_url`.
-- - GitHub sends `full_name`/`name` only when the person set a display name; otherwise fall back to the username
--   (`user_name`, also sent as `preferred_username`).
-- - Names are cut to 120 characters, the profiles.full_name limit, so a long display name can't block the sign-up.
-- Every new account still starts as a student, whichever way it signs up. Same body as Phase 1 otherwise.
-- `create or replace` keeps the function's grants (Phase 2 closed it to clients); the revoke below repeats that.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  _meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  _avatar text := coalesce(nullif(_meta->>'avatar_url', ''), nullif(_meta->>'picture', ''));
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    left(nullif(trim(coalesce(
      nullif(trim(_meta->>'full_name'), ''),
      nullif(trim(_meta->>'name'), ''),
      nullif(trim(_meta->>'user_name'), ''),
      nullif(trim(_meta->>'preferred_username'), ''),
      ''
    )), ''), 120),
    case when _avatar ~ '^https://' then _avatar end
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role) values (new.id, 'student')
  on conflict do nothing;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, after)
  values (new.id, 'user.signed_up', 'profile', new.id::text, jsonb_build_object('email', new.email));
  return new;
end$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
