-- Live class reminders (migration 20261226400000): off by default, a day and an hour before, cohort-only classes,
-- no repeats, a moved class is reminded again, cancelled and unpublished get nothing, and only admins flip the switch.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'live-admin@test.in', '{"full_name":"Live Admin"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'live-self@test.in', '{"full_name":"Self Paced"}'),
  ('00000000-0000-0000-0000-0000000000e3', 'live-cohort@test.in', '{"full_name":"Cohort Learner"}'),
  ('00000000-0000-0000-0000-0000000000e4', 'live-gone@test.in', '{"full_name":"Suspended Learner"}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000e1', 'admin');
update public.profiles set is_suspended = true where id = '00000000-0000-0000-0000-0000000000e4';
insert into public.courses (id, slug, title, status, price_paise) values
  ('e0000000-0000-4000-8000-000000000001', 'live-course', 'Live Course', 'published', 1999900),
  ('e0000000-0000-4000-8000-000000000002', 'live-draft', 'Live Draft', 'draft', 1999900);
insert into public.enrollments (user_id, course_id, source, tier) values
  ('00000000-0000-0000-0000-0000000000e2', 'e0000000-0000-4000-8000-000000000001', 'free', 'self_paced'),
  ('00000000-0000-0000-0000-0000000000e3', 'e0000000-0000-4000-8000-000000000001', 'purchase', 'cohort'),
  ('00000000-0000-0000-0000-0000000000e4', 'e0000000-0000-4000-8000-000000000001', 'free', 'self_paced'),
  ('00000000-0000-0000-0000-0000000000e2', 'e0000000-0000-4000-8000-000000000002', 'free', 'self_paced');
insert into public.live_sessions (id, course_id, title, starts_at, duration_minutes, provider, join_url, audience, status) values
  -- about an hour away, open to all: 2 learners (the suspended one is skipped)
  ('e2000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'Open office hour', now() + interval '50 minutes', 60,
   'google_meet', 'https://meet.google.com/aaa-bbbb-ccc', 'all', 'scheduled'),
  -- about a day away, cohort only: 1 learner
  ('e2000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'Cohort class', now() + interval '23 hours', 90,
   'zoom', 'https://zoom.us/j/123', 'cohort', 'scheduled'),
  -- cancelled, unpublished course, and too far away: nothing
  ('e2000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000001', 'Cancelled class', now() + interval '50 minutes', 60,
   'google_meet', 'https://meet.google.com/ccc-dddd-eee', 'all', 'cancelled'),
  ('e2000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000002', 'Draft course class', now() + interval '50 minutes', 60,
   'google_meet', 'https://meet.google.com/fff-gggg-hhh', 'all', 'scheduled'),
  ('e2000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000001', 'Next week', now() + interval '7 days', 60,
   'google_meet', 'https://meet.google.com/iii-jjjj-kkk', 'all', 'scheduled');

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.reset_user() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '{}', true); end $$;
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

select pg_temp.expect((select key = 'live-reminders' and agent = 'learner-success' and every_minutes = 10
                         from ops.scanners where fn = 'scan_live_reminders'), 'the scanner belongs to Learner success, every 10 minutes');
select pg_temp.expect(not (select nudge_live from learn.settings), 'live reminders start switched off');
select pg_temp.expect(ops.scan_live_reminders() = 0, 'nothing is queued while switched off');

-- Only an admin can switch it on.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_error($q$select public.learn_admin_save_live_reminders(true)$q$, 'a learner cannot switch reminders on');
select pg_temp.expect_error($q$select public.learn_admin_live_reminders()$q$, 'a learner cannot read the switch');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.learn_admin_save_live_reminders(true);
select pg_temp.expect(public.learn_admin_live_reminders(), 'the admin sees the switch on');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'learn.live_reminders_saved'), 'the switch is audited');

select pg_temp.expect(ops.scan_live_reminders() = 3, 'two one-hour reminders and one cohort-only day-before reminder');
select pg_temp.expect(ops.scan_live_reminders() = 0, 'nobody gets the same reminder twice');
select pg_temp.expect((select count(*) = 2 from notify.outbox where template = 'live_session_reminder' and (payload ->> 'soon')::boolean),
  'the hour-before emails are marked soon');
select pg_temp.expect((select recipient = 'live-cohort@test.in' from notify.outbox
                        where template = 'live_session_reminder' and payload ->> 'sessionTitle' = 'Cohort class'),
  'a cohort-only class reminds only the cohort learner');
select pg_temp.expect(not exists (select 1 from notify.outbox where template = 'live_session_reminder' and recipient = 'live-gone@test.in'),
  'a suspended account gets nothing');
select pg_temp.expect(not exists (select 1 from notify.outbox where template = 'live_session_reminder'
                                   and payload ->> 'sessionTitle' in ('Cancelled class', 'Draft course class', 'Next week')),
  'cancelled classes, unpublished courses and far-off classes get nothing');
select pg_temp.expect(not exists (select 1 from notify.outbox where template = 'live_session_reminder' and payload::text like '%meet.google.com%'),
  'the join link is never put in the email');
select pg_temp.expect((select payload ->> 'startsAtLabel' like '% IST' and payload ->> 'courseSlug' = 'live-course'
                         from notify.outbox where template = 'live_session_reminder' limit 1), 'the email gives the time in IST and the course');

-- A class moved to a new time is reminded again.
update public.live_sessions set starts_at = now() + interval '60 minutes' where id = 'e2000000-0000-4000-8000-000000000001';
select pg_temp.expect(ops.scan_live_reminders() = 2, 'a moved class is reminded at its new time');

-- The scanner runs from the clock only while the agent is on.
update ops.agents set enabled = false where key = 'learner-success';
update ops.scanners set last_run_at = null where key = 'live-reminders';
select pg_temp.expect(not (ops.scan_run(true) ? 'live-reminders'), 'the scanner skips while Learner success is off');
update ops.agents set enabled = true where key = 'learner-success';
select pg_temp.expect(ops.scan_run(true) ? 'live-reminders', 'and runs when it is on');

-- Access.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_error($q$select ops.scan_live_reminders()$q$, 'a learner cannot run the scanner');
select pg_temp.reset_user();

rollback;
\echo 'LIVE REMINDER TESTS PASSED'
