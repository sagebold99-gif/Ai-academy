-- Production hardening: audit hash chain, keyed rate limits, admin-denied log, auth events.
\set ON_ERROR_STOP on
begin;

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.reset_user() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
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

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000005a1', 'sec-admin@test.in'),
  ('00000000-0000-0000-0000-0000000005b2', 'sec-student@test.in')
on conflict do nothing;
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000005a1', 'admin') on conflict do nothing;

-- 1. Chain
select pg_temp.expect(not exists (select 1 from public.audit_log where row_hash is null or chain_seq is null), 'every audit row is chained');
select pg_temp.expect((select ok from public.verify_audit_chain()), 'chain verifies after the backfill and test inserts');
select public.write_audit('test.chain_one', 'test', '1');
select public.write_audit('test.chain_two', 'test', '2');
select pg_temp.expect(
  (select prev_hash from public.audit_log where action = 'test.chain_two') =
  (select row_hash from public.audit_log where action = 'test.chain_one'), 'a new row links to the one before it');
select pg_temp.expect((select ok from public.verify_audit_chain()), 'chain still verifies');

-- Tampering (as the owner, with the append-only trigger switched off) is caught.
alter table public.audit_log disable trigger audit_log_no_update;
update public.audit_log set metadata = '{"edited":true}' where action = 'test.chain_one';
select pg_temp.expect(not (select ok from public.verify_audit_chain()), 'an edited row breaks the chain');
select pg_temp.expect((select first_bad_seq from public.verify_audit_chain()) = (select chain_seq from public.audit_log where action = 'test.chain_one'),
  'verify names the edited row');
update public.audit_log set metadata = '{}' where action = 'test.chain_one';
select pg_temp.expect((select ok from public.verify_audit_chain()), 'restoring the row restores the chain');
alter table public.audit_log enable trigger audit_log_no_update;

select pg_temp.expect_error($$update public.audit_log set action = 'x.y' where action = 'test.chain_one'$$, 'updates are refused');
select pg_temp.expect_error($$truncate public.audit_log$$, 'truncate is refused');

select pg_temp.as_user('00000000-0000-0000-0000-0000000005b2');
select pg_temp.expect_error($$select * from public.verify_audit_chain()$$, 'a learner cannot run the chain check');
select pg_temp.expect_error($$insert into public.audit_log (action, entity_type) values ('x.y', 'x')$$, 'a learner cannot write the log');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000005a1');
select pg_temp.expect((select ok from public.verify_audit_chain()), 'an admin can run the chain check');
select pg_temp.reset_user();

-- 2. Keyed rate limits
select pg_temp.expect(public.check_keyed_rate_limit('otp.phone', repeat('a', 64), 2, 3600), 'first hit allowed');
select pg_temp.expect(public.check_keyed_rate_limit('otp.phone', repeat('a', 64), 2, 3600), 'second hit allowed');
select pg_temp.expect(not public.check_keyed_rate_limit('otp.phone', repeat('a', 64), 2, 3600), 'third hit refused');
select pg_temp.expect(public.check_keyed_rate_limit('otp.phone', repeat('b', 64), 2, 3600), 'another subject has its own count');
select pg_temp.expect_error($$select public.check_keyed_rate_limit('otp.phone', '+919876543210', 2, 3600)$$, 'a raw phone number is refused as a key');
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b2');
select pg_temp.expect_error($$select public.check_keyed_rate_limit('otp.phone', repeat('c', 64), 2, 3600)$$, 'learners cannot call the keyed limiter');
select pg_temp.expect_error($$select * from public.rate_limits_keyed$$, 'learners cannot read keyed limits');

-- 3. Admin denied
select public.log_admin_denied('/admin/users');
select public.log_admin_denied('/admin/users');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) from public.audit_log where action = 'admin.access_denied'
  and actor_id = '00000000-0000-0000-0000-0000000005b2') = 1, 'a denied admin visit is logged once a minute');
select pg_temp.as_user('00000000-0000-0000-0000-0000000005a1');
select public.log_admin_denied('/admin');
select pg_temp.reset_user();
select pg_temp.expect(not exists (select 1 from public.audit_log where action = 'admin.access_denied'
  and actor_id = '00000000-0000-0000-0000-0000000005a1'), 'admins are not logged as denied');

-- 4. Auth events
select public.record_auth_event('auth.otp_requested', '+91******3210', '{"channel":"sms","phone":"+919876543210"}');
select pg_temp.expect((select metadata from public.audit_log where action = 'auth.otp_requested' order by id desc limit 1) = '{"channel":"sms"}'::jsonb,
  'auth events drop any whole phone number from metadata');
select pg_temp.expect_error($$select public.record_auth_event('auth.otp_requested', '+919876543210')$$, 'an unmasked number is refused');
select pg_temp.expect_error($$select public.record_auth_event('auth.anything', '+91******3210')$$, 'unknown auth actions are refused');
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b2');
select pg_temp.expect_error($$select public.record_auth_event('auth.otp_verified', '+91******3210')$$, 'learners cannot write auth events');
select pg_temp.reset_user();
select pg_temp.expect((select ok from public.verify_audit_chain()), 'chain verifies at the end');

rollback;
