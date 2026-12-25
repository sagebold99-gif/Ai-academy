-- First-week emails and the unsubscribe link (migration 20261229000000): off until the superadmin approves each text,
-- one of each per learner, the right day for each, opt-out honoured by every reminder, and access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f0', 'fw-owner@test.in', '{"full_name":"Owner"}'),
  ('00000000-0000-0000-0000-0000000000f1', 'fw-admin@test.in', '{"full_name":"Admin Only"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'fw-day1@test.in', '{"full_name":"Day One"}'),
  ('00000000-0000-0000-0000-0000000000f3', 'fw-day1-opened@test.in', '{"full_name":"Opened Already"}'),
  ('00000000-0000-0000-0000-0000000000f4', 'fw-day3@test.in', '{"full_name":"Day Three"}'),
  ('00000000-0000-0000-0000-0000000000f5', 'fw-day7@test.in', '{"full_name":"Day Seven"}'),
  ('00000000-0000-0000-0000-0000000000f6', 'fw-day7-quiet@test.in', '{"full_name":"Quiet Seven"}'),
  ('00000000-0000-0000-0000-0000000000f7', 'fw-old@test.in', '{"full_name":"Old Learner"}'),
  ('00000000-0000-0000-0000-0000000000f8', 'fw-gone@test.in', '{"full_name":"Suspended"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f0', 'admin'),
  ('00000000-0000-0000-0000-0000000000f1', 'admin') on conflict do nothing;
select set_config('ops.superadmin_change', 'on', true);
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000f0', stopped_at = null where id;
update public.profiles set is_suspended = true where id = '00000000-0000-0000-0000-0000000000f8';
insert into public.courses (id, slug, title, status, price_paise) values
  ('f0000000-0000-4000-8000-000000000001', 'fw-course', 'RAG {done} Basics', 'published', 0),
  ('f0000000-0000-4000-8000-000000000002', 'fw-second', 'Second Course', 'published', 0);
insert into public.course_modules (id, course_id, position, title) values
  ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 1, 'Module');
insert into public.lessons (id, course_id, module_id, position, slug, title, kind) values
  ('f2000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 1, 'one', 'One', 'article'),
  ('f2000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 2, 'two', 'Two', 'article');
insert into public.enrollments (user_id, course_id, source, enrolled_at) values
  ('00000000-0000-0000-0000-0000000000f2', 'f0000000-0000-4000-8000-000000000001', 'free', now() - interval '30 hours'),
  ('00000000-0000-0000-0000-0000000000f3', 'f0000000-0000-4000-8000-000000000001', 'free', now() - interval '30 hours'),
  ('00000000-0000-0000-0000-0000000000f4', 'f0000000-0000-4000-8000-000000000001', 'free', now() - interval '4 days'),
  ('00000000-0000-0000-0000-0000000000f5', 'f0000000-0000-4000-8000-000000000001', 'free', now() - interval '8 days'),
  ('00000000-0000-0000-0000-0000000000f6', 'f0000000-0000-4000-8000-000000000001', 'free', now() - interval '8 days'),
  -- Joined long ago; a second course yesterday doesn't make them new.
  ('00000000-0000-0000-0000-0000000000f7', 'f0000000-0000-4000-8000-000000000001', 'free', now() - interval '60 days'),
  ('00000000-0000-0000-0000-0000000000f7', 'f0000000-0000-4000-8000-000000000002', 'free', now() - interval '30 hours'),
  ('00000000-0000-0000-0000-0000000000f8', 'f0000000-0000-4000-8000-000000000001', 'free', now() - interval '30 hours');
insert into public.lesson_progress (user_id, lesson_id, course_id, completed_at, last_viewed_at) values
  ('00000000-0000-0000-0000-0000000000f3', 'f2000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', null, now()),
  ('00000000-0000-0000-0000-0000000000f5', 'f2000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', now(), now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000f6', 'f2000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', now(), now() - interval '7 days 2 hours');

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

select pg_temp.expect((select count(*) = 3 and not bool_or(enabled) from learn.email_texts), 'three emails, all switched off');
select pg_temp.expect(learn.first_week_run() = 0, 'nothing is queued while they are off');

-- Only the superadmin approves a text.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect_error($q$select * from public.learn_admin_first_week()$q$, 'a learner cannot read the texts');
select pg_temp.expect_error($q$select learn.first_week_run()$q$, 'a learner cannot run it');
select pg_temp.expect_error($q$select learn.reminder_token('00000000-0000-0000-0000-0000000000f4')$q$, 'a learner cannot get a token');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect((select count(*) = 3 from public.learn_admin_first_week()), 'an admin can read them');
select pg_temp.expect_error($q$select public.learn_owner_save_first_week('first_start', 'Start now', 'Open the first lesson of the course.', true)$q$,
  'an admin who is not the superadmin cannot switch one on');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f0');
select pg_temp.expect_error($q$select public.learn_owner_save_first_week('first_start', 'Start {name}', 'Open the first lesson of the course.', true)$q$,
  'an unknown placeholder is refused');
select pg_temp.expect_error($q$select public.learn_owner_save_first_week('first_ask', 'Stuck?', 'You finished {done} lessons in the course.', true)$q$,
  'lesson counts belong to the day 7 email only');
select pg_temp.expect_error($q$select public.learn_owner_save_first_week('first_start', 'Start', 'short', true)$q$, 'too short a text is refused');
select public.learn_owner_save_first_week('first_start', 'Start {course}', 'Open the first lesson of {course} today.', true);
select pg_temp.expect((select enabled and approved_at is not null and subject = 'Start {course}' from public.learn_admin_first_week() where key = 'first_start'),
  'saving it switched on approves that text');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'learn.first_week_saved'), 'the approval is audited');

select pg_temp.expect(learn.first_week_run() = 1, 'only the day 1 email goes, to the one learner who opened nothing');
select pg_temp.expect((select recipient = 'fw-day1@test.in' and payload ->> 'body' = 'Open the first lesson of RAG {done} Basics today.'
                              and payload ->> 'courseSlug' = 'fw-course' and payload ->> 'unsubscribeToken' ~ '^[0-9a-f]{64}$'
                         from notify.outbox where template = 'first_week'), 'with the approved words, the course and an unsubscribe token');
select pg_temp.expect(learn.first_week_run() = 0, 'nobody gets it twice');

-- Day 3 and day 7.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f0');
select public.learn_owner_save_first_week(t.key, t.subject, t.body, true) from public.learn_admin_first_week() t where t.key <> 'first_start';
select pg_temp.reset_user();
update learn.settings set tutor_enabled = false where id;
select pg_temp.expect(learn.first_week_run() = 1, 'day 7 goes to the active learner; day 3 waits while the tutor is off');
select pg_temp.expect((select recipient = 'fw-day7@test.in' and payload ->> 'body' like '%finished 1 of 2 lessons in RAG {done} Basics%'
                         from notify.outbox where idempotency_key like 'learn-first-week:first_week:%'), 'with their own lesson count');
update learn.settings set tutor_enabled = true where id;
select pg_temp.expect(learn.first_week_run() = 1, 'day 3 goes once the tutor is on');
select pg_temp.expect(exists (select 1 from notify.outbox where template = 'first_week' and recipient = 'fw-day3@test.in'), 'to the day 3 learner');
select pg_temp.expect(not exists (select 1 from notify.outbox where template = 'first_week'
                                   and recipient in ('fw-day1-opened@test.in', 'fw-day7-quiet@test.in', 'fw-old@test.in', 'fw-gone@test.in')),
  'not to someone who started, went quiet, is not new, or is suspended');

-- The daily cap.
delete from learn.nudges where user_id = '00000000-0000-0000-0000-0000000000f2';
insert into learn.nudges (user_id, kind, ref) select '00000000-0000-0000-0000-0000000000f0', 'first_start', 'cap' || g from generate_series(1, 40) g;
select pg_temp.expect(learn.first_week_run() = 0, 'no more than 40 a day');
delete from learn.nudges where user_id = '00000000-0000-0000-0000-0000000000f0';
delete from notify.outbox where template = 'first_week' and recipient = 'fw-day1@test.in';
select pg_temp.expect(learn.first_week_run() = 1, 'and it goes on when there is room');

-- The stop switch holds them, and the clock runs the scanner.
select pg_temp.expect(ops.scan_run(true) ? 'first-week', 'the clock runs the scanner');
select pg_temp.expect((select last_error is null from ops.scanners where key = 'first-week'), 'without an error');

-- Unsubscribe, signed out, from the link.
select payload ->> 'unsubscribeToken' as tok from notify.outbox where recipient = 'fw-day1@test.in' and template = 'first_week' \gset
set local role anon;
select pg_temp.expect(not public.learn_set_reminders(repeat('0', 64), false), 'an unknown token does nothing');
select pg_temp.expect(not public.learn_set_reminders('x', false), 'a malformed token does nothing');
select pg_temp.expect(public.learn_set_reminders(:'tok', false), 'the link works without signing in');
select pg_temp.expect(public.learn_set_reminders(:'tok', false), 'twice is fine');
reset role;
select pg_temp.expect(not learn.reminders_on('00000000-0000-0000-0000-0000000000f2') and learn.reminders_on('00000000-0000-0000-0000-0000000000f4'), 'only that person is opted out');
select pg_temp.expect(not exists (select 1 from notify.outbox where recipient = 'fw-day1@test.in' and template = 'first_week' and status = 'pending'),
  'their waiting reminder is dropped');
select pg_temp.expect(exists (select 1 from notify.outbox where recipient = 'fw-day1@test.in' and template = 'welcome'), 'other emails stay');
delete from learn.nudges where user_id = '00000000-0000-0000-0000-0000000000f2';
select pg_temp.expect(learn.first_week_run() = 0, 'no first-week email after opting out');

-- The older reminders honour it too, and carry the link.
update learn.settings set nudge_inactive = true, nudge_live = true where id;
select learn.reminder_token('00000000-0000-0000-0000-0000000000f6') as quiet \gset
select pg_temp.expect(public.learn_set_reminders(:'quiet', false), 'the quiet learner opts out');
select pg_temp.expect(learn.nudge_run() = 0, 'no quiet-learner reminder after opting out');
select pg_temp.expect(public.learn_set_reminders(:'quiet', true), 'and can turn them back on');
select pg_temp.expect(learn.nudge_run() = 1, 'then it goes');
select pg_temp.expect((select payload ->> 'unsubscribeToken' = :'quiet' from notify.outbox where template = 'learner_inactive' and recipient = 'fw-day7-quiet@test.in'),
  'with their unsubscribe token');
insert into public.live_sessions (id, course_id, title, starts_at, duration_minutes, provider, join_url, audience, status) values
  ('f3000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'Office hour', now() + interval '50 minutes', 60,
   'google_meet', 'https://meet.google.com/aaa-bbbb-ccc', 'all', 'scheduled');
select ops.scan_live_reminders();
select pg_temp.expect((select count(*) = 5 and bool_and(payload ->> 'unsubscribeToken' ~ '^[0-9a-f]{64}$') and not bool_or(recipient = 'fw-day1@test.in')
                         from notify.outbox where template = 'live_session_reminder' and payload ->> 'courseSlug' = 'fw-course'),
  'live class reminders skip the opted-out learner and carry the link');

rollback;
\echo 'FIRST WEEK TESTS PASSED'
