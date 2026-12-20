-- Sign-ups through GitHub and LinkedIn get the same profile and student role as email sign-ups.
-- Metadata shapes follow what Supabase Auth stores for each provider.
\set ON_ERROR_STOP on
begin;

create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  -- GitHub with a display name
  ('00000000-0000-0000-0000-0000000005a1', 'gh-named@test.in',
   '{"iss":"https://api.github.com","full_name":"Grace Hopper","name":"Grace Hopper","user_name":"ghopper","preferred_username":"ghopper","avatar_url":"https://avatars.githubusercontent.com/u/1?v=4"}'),
  -- GitHub with no display name: falls back to the username
  ('00000000-0000-0000-0000-0000000005a2', 'gh-plain@test.in',
   '{"iss":"https://api.github.com","user_name":"octo-learner","preferred_username":"octo-learner","avatar_url":"https://avatars.githubusercontent.com/u/2?v=4"}'),
  -- LinkedIn (OIDC): photo comes as `picture`
  ('00000000-0000-0000-0000-0000000005a3', 'li@test.in',
   '{"iss":"https://www.linkedin.com/oauth","name":"Priya Sharma","given_name":"Priya","family_name":"Sharma","picture":"https://media.licdn.com/dms/image/abc"}'),
  -- A name longer than the profile allows, and a non-https photo
  ('00000000-0000-0000-0000-0000000005a4', 'long@test.in',
   jsonb_build_object('name', repeat('x', 300), 'picture', 'http://insecure.example/p.png'));

select pg_temp.expect((select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000005a1') = 'Grace Hopper',
  'GitHub sign-up keeps the display name');
select pg_temp.expect((select avatar_url from public.profiles where id = '00000000-0000-0000-0000-0000000005a1') = 'https://avatars.githubusercontent.com/u/1?v=4',
  'GitHub sign-up keeps the avatar');
select pg_temp.expect((select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000005a2') = 'octo-learner',
  'GitHub sign-up with no display name uses the username');
select pg_temp.expect((select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000005a3') = 'Priya Sharma',
  'LinkedIn sign-up keeps the name');
select pg_temp.expect((select avatar_url from public.profiles where id = '00000000-0000-0000-0000-0000000005a3') = 'https://media.licdn.com/dms/image/abc',
  'LinkedIn sign-up keeps the photo from `picture`');
select pg_temp.expect((select char_length(full_name) from public.profiles where id = '00000000-0000-0000-0000-0000000005a4') = 120,
  'a long name is cut to 120 characters instead of blocking the sign-up');
select pg_temp.expect((select avatar_url from public.profiles where id = '00000000-0000-0000-0000-0000000005a4') is null,
  'a non-https photo is dropped');
select pg_temp.expect(
  (select count(*) from public.user_roles where role = 'student' and user_id in (
    '00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000005a2',
    '00000000-0000-0000-0000-0000000005a3', '00000000-0000-0000-0000-0000000005a4')) = 4,
  'every social sign-up starts as a student');
select pg_temp.expect(not has_function_privilege('authenticated', 'public.handle_new_user()', 'execute'),
  'signup trigger function stays closed to clients');

rollback;
\echo 'SOCIAL SIGN-UP TESTS PASSED'
