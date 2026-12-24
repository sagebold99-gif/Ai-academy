-- Other admins cannot suspend the superadmin or take away their roles (migration 20261226500000).
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'sg-owner@test.in', '{"full_name":"Owner"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'sg-admin2@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'admin'),
  ('00000000-0000-0000-0000-0000000000e1', 'instructor'),
  ('00000000-0000-0000-0000-0000000000e2', 'admin');
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000e1';

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;
create or replace function pg_temp.expect_error(_sql text, _msg text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    raise notice 'ok - % (%)', _msg, sqlerrm;
    return;
  end;
  raise exception 'ASSERTION FAILED (no error): %', _msg;
end $$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_error($q$select public.admin_set_suspended('00000000-0000-0000-0000-0000000000e1', true, 'x')$q$,
  'another admin cannot suspend the superadmin');
select pg_temp.expect_error($q$select public.admin_set_role('00000000-0000-0000-0000-0000000000e1', 'admin', false)$q$,
  'another admin cannot remove the superadmin''s admin role');
select pg_temp.expect_error($q$select public.admin_set_role('00000000-0000-0000-0000-0000000000e1', 'instructor', false)$q$,
  'another admin cannot remove the superadmin''s other roles');
select public.admin_set_role('00000000-0000-0000-0000-0000000000e1', 'affiliate', true);
select pg_temp.expect(exists (select 1 from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000e1' and role = 'affiliate'),
  'granting a role to the superadmin still works');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.admin_set_role('00000000-0000-0000-0000-0000000000e1', 'instructor', false);
select pg_temp.expect(not exists (select 1 from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000e1' and role = 'instructor'),
  'the superadmin can change their own roles');
select public.admin_set_suspended('00000000-0000-0000-0000-0000000000e2', true, 'test');
select pg_temp.expect((select is_suspended from public.profiles where id = '00000000-0000-0000-0000-0000000000e2'),
  'the superadmin can still suspend another admin');

rollback;
