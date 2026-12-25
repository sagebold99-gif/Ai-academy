-- Phase 0: the clock (due jobs, claims, undo), work held back while the model route fails, health checks, alerts,
-- the website's service functions, access.
\set ON_ERROR_STOP on
begin;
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
create or replace function pg_temp.check_ok(_key text) returns boolean language sql as
  $$ select e.ok from ops.health_eval() e where e.key = _key $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'clock-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000a2', 'clock-student@test.in', '{"full_name":"Asha"}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000a1', 'admin');
delete from ops.beats; delete from ops.health_checks; delete from ops.tasks; delete from notify.outbox;
delete from learn.questions; delete from learn.drafts;
update ops.clock_jobs set last_started_at = now(), retry_at = null, last_error = null;
update ops.agents set enabled = true, stopped_at = null, consecutive_failures = 0;

-- Before the first tick ---------------------------------------------------------
select pg_temp.expect(not pg_temp.check_ok('clock') and not pg_temp.check_ok('private-model') and not pg_temp.check_ok('backup'),
  'nothing proven yet counts as failing, not as fine');
select pg_temp.expect(not public.ops_svc_clock_ok(), 'the outside monitor sees a stopped clock');

-- First tick --------------------------------------------------------------------
create temp table t as select ops.clock_tick(true, true) r;
select pg_temp.expect((select r -> 'start' = '[]'::jsonb and r -> 'alerts' = '[]'::jsonb from t), 'nothing is due and no alert goes out at once');
select pg_temp.expect((select (r ->> 'probe')::boolean and not (r ->> 'work')::boolean from t), 'an untested route is tested before any work');
select pg_temp.expect(pg_temp.check_ok('clock') and public.ops_svc_clock_ok(), 'the clock ticks');

-- Due jobs ----------------------------------------------------------------------
update ops.clock_jobs set last_started_at = now() - interval '6 minutes' where key = 'email';
select pg_temp.expect((ops.clock_tick(true, false) -> 'start') = '[]'::jsonb, 'no runner starts for an empty outbox');
select notify.enqueue('clock-test:1', 'x.test', 'email', 'a@test.in', 'welcome', '{}');
select pg_temp.expect((ops.clock_tick(false, false) -> 'start') = '[]'::jsonb, 'nothing is claimed without a GitHub token');
select pg_temp.expect((ops.clock_tick(true, false) -> 'start' -> 0) = '{"key":"email","workflow":"notify-email.yml","inputs":{}}'::jsonb,
  'a waiting email starts the sender');
select pg_temp.expect((ops.clock_tick(true, false) -> 'start') = '[]'::jsonb, 'the same job is not started twice');
select pg_temp.expect(ops.clock_undo('{email}', 'GitHub answered HTTP 403') = 1, 'a refused start is given back');
select pg_temp.expect(not pg_temp.check_ok('starts'), 'a refused start shows as a failing check');
select pg_temp.expect((ops.clock_tick(true, false) -> 'start') = '[]'::jsonb, 'and waits before the next try');
update ops.clock_jobs set retry_at = now() - interval '1 second' where key = 'email';
select pg_temp.expect(jsonb_array_length(ops.clock_tick(true, false) -> 'start') = 1, 'then tries again');
select pg_temp.expect(pg_temp.check_ok('starts'), 'and the check recovers');

-- Daily and weekly slots (IST) --------------------------------------------------
create or replace function pg_temp.due(_daily time, _weekday smallint, _last timestamptz) returns boolean language sql as $$
  select ops.clock_due(row('x', 'x.yml', '{}'::jsonb, null, _daily, _weekday, null, true, _last, null, null, null)::ops.clock_jobs) $$;
select pg_temp.expect(pg_temp.due('00:00', null, date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' - interval '1 minute'),
  'a daily job is due after its time');
select pg_temp.expect(not pg_temp.due('00:00', null, date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' + interval '1 second'),
  'and not again the same day');
select pg_temp.expect((select bool_and(not pg_temp.due('00:00', d::smallint, now())) from generate_series(0, 6) d), 'a weekly job that just ran is not due');
select pg_temp.expect((select bool_and(pg_temp.due('23:59', d::smallint, now() - interval '8 days')) from generate_series(0, 6) d),
  'a weekly job missed for a week is due, whatever its day');
select pg_temp.expect((select count(*) = 1 from generate_series(0, 6) d
                        where pg_temp.due('00:00', d::smallint, date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' - interval '1 minute')),
  'only today''s weekday is due today');

-- Work waits while the route fails -------------------------------------------------
insert into ops.tasks (type, state, input, idem_key) values ('intake.help', 'queued', '{"x":1}', 'clock-test-task');
select public.ops_svc_route_result(false, 'model endpoint answered HTTP 401');
select pg_temp.expect((select not (r ->> 'work')::boolean and not (r ->> 'probe')::boolean from (select ops.clock_tick() r) x),
  'work is held back while the private route fails');
update ops.beats set last_at = now() - interval '61 minutes' where key = 'route:hub-private';
select pg_temp.expect((ops.clock_tick() ->> 'probe')::boolean, 'a failing route is tested again after an hour');
select public.ops_svc_route_result(true, null);
select pg_temp.expect((ops.clock_tick() ->> 'work')::boolean, 'work starts once the route answers');
select pg_temp.expect(pg_temp.check_ok('private-model'), 'and its check passes');
update ops.agents set enabled = false where key = 'dispatcher';
select pg_temp.expect(not (ops.clock_tick() ->> 'work')::boolean, 'a paused agent gets no work');
update ops.agents set enabled = true where key = 'dispatcher';

-- Results, not runs -------------------------------------------------------------
select pg_temp.expect(pg_temp.check_ok('help'), 'a fresh ticket is no problem');
insert into ops.tasks (type, state, input, idem_key, created_at) values ('intake.help', 'queued', '{"x":2}', 'clock-test-old', now() - interval '2 hours');
select pg_temp.expect(not pg_temp.check_ok('help'), 'a ticket nobody picked up for an hour is');
select pg_temp.expect(pg_temp.check_ok('email'), 'a fresh email is no problem');
update notify.outbox set available_at = now() - interval '31 minutes';
select pg_temp.expect(not pg_temp.check_ok('email'), 'an email waiting 30 minutes is');
select ops.beat('backup', true, null, 1000);
select pg_temp.expect(pg_temp.check_ok('backup'), 'a fresh backup passes');
update ops.beats set last_ok_at = now() - interval '27 hours' where key = 'backup';
select pg_temp.expect(not pg_temp.check_ok('backup'), 'yesterday''s missing backup does not');
select ops.beat('backup', true); select ops.beat('backup', false, 'much smaller than the last one');
select pg_temp.expect((select not ok and detail = 'much smaller than the last one' from ops.health_eval() where key = 'backup'),
  'a bad backup fails even with a good one from earlier');
update ops.agents set enabled = true, stopped_at = null, waiting_on = null, last_run_at = now() where built and duty = 'daily';
select pg_temp.expect(pg_temp.check_ok('daily'), 'daily agents that ran today pass');
update ops.agents set last_run_at = now() - interval '31 hours' where key = 'finance-clerk';
select pg_temp.expect((select not ok and detail = (select name from ops.agents where key = 'finance-clerk') from ops.health_eval() where key = 'daily'),
  'a daily agent with no run for 30 hours fails the check by name');
update ops.agents set waiting_on = 'a key' where key = 'finance-clerk';
select pg_temp.expect(pg_temp.check_ok('daily'), 'one that waits for a key does not');
update ops.agents set waiting_on = null, enabled = false where key = 'finance-clerk';
select pg_temp.expect(pg_temp.check_ok('daily'), 'nor one that is switched off');
update ops.agents set enabled = true, last_run_at = now() where key = 'finance-clerk';

-- Alerts ---------------------------------------------------------------------------
select ops.clock_tick();
update ops.health_checks set failing_since = now() - interval '6 minutes' where key = 'help';
select pg_temp.expect((ops.clock_tick(false, false) -> 'alerts') = '[]'::jsonb, 'no alert is used up without a channel');
create temp table a as select ops.clock_tick(false, true) -> 'alerts' r;
select pg_temp.expect((select jsonb_array_length(r) = 1 and r -> 0 ->> 'key' = 'help' and not (r -> 0 ->> 'ok')::boolean from a),
  'only a check that failed for 5 minutes alerts');
select pg_temp.expect((ops.clock_tick(false, true) -> 'alerts') = '[]'::jsonb, 'and only once a day');
update ops.tasks set state = 'cancelled' where idem_key = 'clock-test-old';
select pg_temp.expect((ops.clock_tick(false, true) -> 'alerts' -> 0 ->> 'ok')::boolean, 'then says when it recovered');
select pg_temp.expect((ops.clock_tick(false, true) -> 'alerts') = '[]'::jsonb, 'once');

-- Service functions and access --------------------------------------------------------
set local role service_role;
select pg_temp.expect((select count(*) = 1 from public.ops_svc_task_claim('dispatcher', 3)), 'the website''s server claims a help task');
select pg_temp.expect_error($q$select * from public.ops_svc_task_claim('publisher', 3)$q$, 'but no other agent''s work');
select pg_temp.expect_error($q$select public.ops_svc_run_start('publisher', 'brand-publish')$q$, 'and cannot run other agents');
select pg_temp.expect_error($q$select * from ops.clock_jobs$q$, 'and cannot read the tables');
reset role;
select pg_temp.expect((select bool_and(not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
                         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                        where n.nspname = 'public' and p.proname like 'ops\_svc\_%'), 'nobody signed in can call the service functions');
select pg_temp.expect((select bool_and(not has_function_privilege('authenticated', p.oid, 'execute'))
                         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'ops'), 'or any ops function');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.expect((select count(*) = 11 from public.ops_admin_health()), 'admins see the eleven checks');
select pg_temp.expect((select count >= 1 from public.ops_admin_inbox() where key = 'health'), 'failing checks reach the inbox');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select pg_temp.expect_error($q$select * from public.ops_admin_health()$q$, 'a student cannot see them');
reset role;
\echo CLOCK AND HEALTH TESTS PASSED
rollback;
