-- Warm learners and course suggestions (migration 20270105000000): the sign-up source, course page visits, the score,
-- the learner's own opt-in and card, the email that stays off until the superadmin approves it, and access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a0', 'wl-owner@test.in', '{"full_name":"Owner"}'),
  ('00000000-0000-0000-0000-0000000000a1', 'wl-admin@test.in', '{"full_name":"Admin Only"}'),
  ('00000000-0000-0000-0000-0000000000a2', 'wl-free@test.in', '{"full_name":"Finished Free"}'),
  ('00000000-0000-0000-0000-0000000000a3', 'wl-viewer@test.in', '{"full_name":"Keeps Looking"}'),
  ('00000000-0000-0000-0000-0000000000a4', 'wl-cold@test.in', '{"full_name":"One Lesson"}'),
  ('00000000-0000-0000-0000-0000000000a5', 'wl-gone@test.in', '{"full_name":"Suspended"}'),
  ('00000000-0000-0000-0000-0000000000a6', 'wl-teacher@test.in', '{"full_name":"Teacher"}'),
  ('00000000-0000-0000-0000-0000000000a7', 'wl-bought@test.in', '{"full_name":"Already Bought"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a0', 'admin'),
  ('00000000-0000-0000-0000-0000000000a1', 'admin'),
  ('00000000-0000-0000-0000-0000000000a6', 'instructor') on conflict do nothing;
select set_config('ops.superadmin_change', 'on', true);
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000a0', stopped_at = null where id;
update public.profiles set is_suspended = true where id = '00000000-0000-0000-0000-0000000000a5';
insert into public.courses (id, slug, title, status, price_paise, published_at) values
  ('a0000000-0000-4000-8000-000000000001', 'wl-free-course', 'Free Start', 'published', 0, now()),
  ('a0000000-0000-4000-8000-000000000002', 'wl-paid-course', 'Paid {course} Deep Dive', 'published', 500000, now()),
  ('a0000000-0000-4000-8000-000000000003', 'test-wl-paid', '[TEST] Paid', 'published', 500000, now()),
  ('a0000000-0000-4000-8000-000000000004', 'wl-draft-paid', 'Draft Paid', 'draft', 500000, null);
insert into public.course_modules (id, course_id, position, title) values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 1, 'Module');
insert into public.lessons (id, course_id, module_id, position, slug, title, kind) values
  ('a2000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 1, 'one', 'One', 'article'),
  ('a2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 2, 'two', 'Two', 'article'),
  ('a2000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 3, 'three', 'Three', 'article');
insert into public.enrollments (user_id, course_id, source, enrolled_at, completed_at) values
  ('00000000-0000-0000-0000-0000000000a2', 'a0000000-0000-4000-8000-000000000001', 'free', now() - interval '5 days', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000a4', 'a0000000-0000-4000-8000-000000000001', 'free', now() - interval '5 days', null),
  ('00000000-0000-0000-0000-0000000000a5', 'a0000000-0000-4000-8000-000000000001', 'free', now() - interval '5 days', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000a6', 'a0000000-0000-4000-8000-000000000001', 'free', now() - interval '5 days', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000a7', 'a0000000-0000-4000-8000-000000000001', 'free', now() - interval '5 days', now() - interval '1 day');
insert into public.lesson_progress (user_id, lesson_id, course_id, completed_at, last_viewed_at)
select u.id, l.id, l.course_id, now() - interval '1 day', now() - interval '1 day'
  from (values ('00000000-0000-0000-0000-0000000000a2'::uuid), ('00000000-0000-0000-0000-0000000000a5'::uuid),
               ('00000000-0000-0000-0000-0000000000a6'::uuid), ('00000000-0000-0000-0000-0000000000a7'::uuid)) u (id)
  cross join public.lessons l where l.course_id = 'a0000000-0000-4000-8000-000000000001';
insert into public.lesson_progress (user_id, lesson_id, course_id, completed_at, last_viewed_at) values
  ('00000000-0000-0000-0000-0000000000a4', 'a2000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', now() - interval '2 days', now() - interval '2 days');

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
-- The test's own people only: the seed has learners and courses of its own.
create or replace function pg_temp.mine() returns table (user_id uuid, score integer, reasons text[], course_id uuid)
language sql as $$
  select w.* from learn.warm_scores() w
   where w.user_id::text like '00000000-0000-0000-0000-0000000000a%';
$$;

-- ---------------------------------------------------------------------------
-- Everything starts off
-- ---------------------------------------------------------------------------
select pg_temp.expect((select not in_app and not email_on and approved_at is null from learn.suggest_settings), 'the card and the email start switched off');
select pg_temp.expect(learn.suggest_run() = 0, 'nothing is queued while the email is off');
select pg_temp.expect((select count(*) = 1 from ops.scanners where key = 'course-suggestions' and agent = 'learner-success' and every_minutes = 60),
  'the scanner is registered with the learner success agent');

-- ---------------------------------------------------------------------------
-- Sign-up source
-- ---------------------------------------------------------------------------
select pg_temp.expect_error($q$select public.learn_note_source('linkedin', 'social', 'fde-guide', '/courses')$q$, 'nobody signed in, no source');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select public.learn_note_source('LinkedIn <script>', 'social', null, '/courses');
select public.learn_note_source('linkedin', 'social', 'bad campaign!', '/courses/wl-paid-course?x=1');
select public.learn_note_source('youtube', 'video', 'later', '/');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 and bool_and(source = 'linkedin' and medium = 'social' and campaign is null and landing is null and new_account)
                         from learn.signup_sources where user_id = '00000000-0000-0000-0000-0000000000a3'),
  'the first well-formed source is kept, odd parts are dropped, later calls change nothing');
update public.profiles set created_at = now() - interval '40 days' where id = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select public.learn_note_source('newsletter');
select pg_temp.reset_user();
select pg_temp.expect((select not new_account from learn.signup_sources where user_id = '00000000-0000-0000-0000-0000000000a4'),
  'an old account that clicks a campaign link is not counted as a sign-up');

-- ---------------------------------------------------------------------------
-- Course page visits
-- ---------------------------------------------------------------------------
select pg_temp.expect_error($q$select public.learn_note_course_view('wl-paid-course')$q$, 'nobody signed in, no visit');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select public.learn_note_course_view('wl-paid-course');
select public.learn_note_course_view('wl-paid-course');
select public.learn_note_course_view('wl-paid-course', true);
select public.learn_note_course_view('wl-draft-paid');
select public.learn_note_course_view('no-such-course');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 and max(views) = 2 and max(checkout_views) = 1 from learn.course_views
                        where user_id = '00000000-0000-0000-0000-0000000000a3'),
  'visits are counted per day for a published course; a draft or unknown course is ignored');
insert into learn.course_views (user_id, course_id, day, views) values
  ('00000000-0000-0000-0000-0000000000a3', 'a0000000-0000-4000-8000-000000000002', (now() at time zone 'Asia/Kolkata')::date - 3, 49),
  ('00000000-0000-0000-0000-0000000000a3', 'a0000000-0000-4000-8000-000000000002', (now() at time zone 'Asia/Kolkata')::date - 200, 1),
  -- Looked at a test course and at a course they already bought: neither counts.
  ('00000000-0000-0000-0000-0000000000a4', 'a0000000-0000-4000-8000-000000000003', (now() at time zone 'Asia/Kolkata')::date - 1, 5),
  ('00000000-0000-0000-0000-0000000000a4', 'a0000000-0000-4000-8000-000000000003', (now() at time zone 'Asia/Kolkata')::date - 2, 5);
update learn.course_views set views = 50
 where user_id = '00000000-0000-0000-0000-0000000000a3' and day = (now() at time zone 'Asia/Kolkata')::date;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select public.learn_note_course_view('wl-paid-course');
select pg_temp.reset_user();
select pg_temp.expect((select views = 50 from learn.course_views
                        where user_id = '00000000-0000-0000-0000-0000000000a3' and day = (now() at time zone 'Asia/Kolkata')::date),
  'a day never counts more than 50 visits');

-- ---------------------------------------------------------------------------
-- The score
-- ---------------------------------------------------------------------------
select pg_temp.expect((select score = 5 and 'Finished a free course' = any (reasons) and course_id is not null
                         from pg_temp.mine() where user_id = '00000000-0000-0000-0000-0000000000a2'),
  'finishing the free course with three lessons this fortnight is 5 points, with a course to point to');
select pg_temp.expect((select score = 7 and course_id = 'a0000000-0000-4000-8000-000000000002'
                              and 'Opened the checkout for a paid course in the last 14 days' = any (reasons)
                         from pg_temp.mine() where user_id = '00000000-0000-0000-0000-0000000000a3'),
  'two days on a paid course page plus its checkout is 7 points, and that course is the suggestion');
select pg_temp.expect((select count(*) = 0 from pg_temp.mine()
                        where user_id in ('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a5',
                                          '00000000-0000-0000-0000-0000000000a6', '00000000-0000-0000-0000-0000000000a0')),
  'one lesson is not warm; suspended accounts, instructors and admins are never scored');
select pg_temp.expect((select count(*) = 1 from learn.warm_scores('00000000-0000-0000-0000-0000000000a3')), 'the score can be asked for one learner');
select pg_temp.expect((select count(*) = 0 from learn.warm_scores('00000000-0000-0000-0000-0000000000a4')), 'and is empty for a learner who is not warm');
-- Someone who has every paid course has nothing left to be pointed to.
insert into public.enrollments (user_id, course_id, source)
select '00000000-0000-0000-0000-0000000000a7', c.id, 'admin' from public.courses c
 where c.status = 'published' and (c.price_paise > 0 or c.cohort_price_paise is not null)
on conflict do nothing;
select pg_temp.expect((select count(*) = 0 from pg_temp.mine() where user_id = '00000000-0000-0000-0000-0000000000a7'),
  'a learner who already has every paid course is not scored');

-- ---------------------------------------------------------------------------
-- Admin > Learning
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.expect_error($q$select * from public.learn_admin_warm_learners()$q$, 'a learner cannot read the list');
select pg_temp.expect_error($q$select * from public.learn_admin_suggest()$q$, 'a learner cannot read the settings');
select pg_temp.expect_error($q$select * from public.learn_admin_signup_sources()$q$, 'a learner cannot read the sources');
select pg_temp.expect_error($q$select public.learn_admin_save_suggest_card(true)$q$, 'a learner cannot switch the card on');
select pg_temp.expect_error($q$select * from learn.warm_scores()$q$, 'a learner cannot read scores directly');
select pg_temp.expect_error($q$select * from learn.course_views$q$, 'a learner cannot read visits directly');
select pg_temp.expect((select count(*) = 0 from public.learn_my_suggestion()), 'no card while the card is off');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select score = 7 and course_slug = 'wl-paid-course' and not offers_on and suggested_at is null and source = 'linkedin'
                         from public.learn_admin_warm_learners(200) where user_id = '00000000-0000-0000-0000-0000000000a3'),
  'an admin sees the warm learner, the reasons, the course and the sign-up source');
select pg_temp.expect((select warm >= 2 and not in_app and not email_on and sent_30d = 0 from public.learn_admin_suggest()), 'an admin reads the settings and counts');
select pg_temp.expect((select count(*) = 1 and max(signups) = 1 from public.learn_admin_signup_sources() where source = 'linkedin'),
  'sign-ups by source count new accounts only');
select pg_temp.expect((select count(*) = 0 from public.learn_admin_signup_sources() where source = 'newsletter'), 'the old account is left out');
select pg_temp.expect_error($q$select public.learn_owner_save_suggest_email('A next step', 'Have a look at {course} when you have time.', true)$q$,
  'an admin who is not the superadmin cannot approve the email');
select public.learn_admin_save_suggest_card(true);
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'learn.suggest_card_saved'), 'switching the card is in the audit trail');

-- ---------------------------------------------------------------------------
-- The learner's card and opt-in
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.expect((select count(*) = 1 and bool_and(course_slug = 'wl-paid-course' and not offers_on) from public.learn_my_suggestion()),
  'the warm learner now gets a card for the course they looked at');
select pg_temp.expect(not public.learn_my_offers(), 'nobody is opted in to suggestion emails by default');
select public.learn_set_my_offers(true);
select pg_temp.expect(public.learn_my_offers() and (select offers_on from public.learn_my_suggestion()), 'ticking the box opts them in');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select pg_temp.expect((select count(*) = 0 from public.learn_my_suggestion()), 'a learner who is not warm gets no card');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select public.learn_set_my_offers(true);
select pg_temp.reset_user();

-- ---------------------------------------------------------------------------
-- The email
-- ---------------------------------------------------------------------------
select pg_temp.expect(learn.suggest_run() = 0, 'opted-in learners get nothing while the email is off');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a0');
select pg_temp.expect_error($q$select public.learn_owner_save_suggest_email('Hello {name}', 'Have a look at {course} when you have time.', true)$q$,
  'only {course} can be used');
select pg_temp.expect_error($q$select public.learn_owner_save_suggest_email('Hi', 'short', true)$q$, 'too short a text is refused');
select public.learn_owner_save_suggest_email('Next: {course}', E'Have a look at {course}.\r\n\r\nNo rush.', true);
select pg_temp.reset_user();
select pg_temp.expect((select email_on and approved_at is not null and approved_by = '00000000-0000-0000-0000-0000000000a0'
                              and subject = 'Next: {course}' and body = E'Have a look at {course}.\n\nNo rush.' from learn.suggest_settings),
  'the superadmin saving it switched on approves exactly that text');
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'learn.suggest_email_saved'), 'and it is in the audit trail');

-- The stop switch holds it.
select pg_temp.expect(not notify.held('course_suggestion'), 'not held while the agents run');
update ops.settings set stopped_at = now() where id;
select pg_temp.expect(notify.held('course_suggestion') and notify.held('first_week') and not notify.held('welcome'), 'held by the stop switch, like the first-week emails');
update ops.settings set stopped_at = null where id;

create temp table sent as select learn.suggest_run() as n;
select pg_temp.expect((select count(*) = 2 from notify.outbox o
                        where o.template = 'course_suggestion' and o.recipient in ('wl-free@test.in', 'wl-viewer@test.in')),
  'both opted-in warm learners get one email');
select pg_temp.expect((select count(*) = 0 from notify.outbox o where o.template = 'course_suggestion'
                          and o.recipient in ('wl-cold@test.in', 'wl-gone@test.in', 'wl-teacher@test.in', 'wl-bought@test.in', 'wl-owner@test.in')),
  'nobody else does');
select pg_temp.expect((select o.payload ->> 'subject' = 'Next: Paid {course} Deep Dive'
                              and o.payload ->> 'body' = E'Have a look at Paid {course} Deep Dive.\n\nNo rush.'
                              and o.payload ->> 'courseSlug' = 'wl-paid-course'
                              and o.payload ->> 'unsubscribeToken' ~ '^[0-9a-f]{64}$'
                              and o.channel = 'email' and o.status = 'pending'
                         from notify.outbox o where o.template = 'course_suggestion' and o.recipient = 'wl-viewer@test.in'),
  'the email carries the approved words, the course and the stop link; a course title is never read as a placeholder twice');
select pg_temp.expect(learn.suggest_run() = 0, 'a second run sends nothing more');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select suggested_at is not null and offers_on from public.learn_admin_warm_learners(200) where user_id = '00000000-0000-0000-0000-0000000000a3'),
  'the admin list shows who was emailed');
select pg_temp.expect((select sent_30d >= 2 and opted_in >= 2 from public.learn_admin_suggest()), 'and the counts follow');
select pg_temp.reset_user();

-- The stop link ends suggestions too, and drops one still waiting.
select pg_temp.expect(public.learn_set_reminders((select token from learn.email_prefs where user_id = '00000000-0000-0000-0000-0000000000a3'), false),
  'the stop link works');
select pg_temp.expect((select count(*) = 0 from notify.outbox o where o.template = 'course_suggestion' and o.recipient = 'wl-viewer@test.in'),
  'stopping drops the waiting suggestion');
select pg_temp.expect((select offers_on_at is null and reminders_off_at is not null from learn.email_prefs where user_id = '00000000-0000-0000-0000-0000000000a3'),
  'and switches suggestions off');
select pg_temp.expect(public.learn_set_reminders((select token from learn.email_prefs where user_id = '00000000-0000-0000-0000-0000000000a3'), true),
  'the same link turns reminders back on');
select pg_temp.expect((select offers_on_at is null and reminders_off_at is null from learn.email_prefs where user_id = '00000000-0000-0000-0000-0000000000a3'),
  'but suggestions stay off until the learner ticks the box again');

-- "Not now" hides the course for good and drops a waiting email; unticking the box drops it too.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select public.learn_hide_suggestion('wl-paid-course');
select pg_temp.expect((select count(*) = 0 from public.learn_my_suggestion()), 'a hidden course is not shown again');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select public.learn_set_my_offers(false);
select pg_temp.expect(not public.learn_my_offers(), 'the learner can opt out again');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 0 from notify.outbox o where o.template = 'course_suggestion' and o.recipient = 'wl-free@test.in'),
  'opting out drops the waiting suggestion');

-- Old visits are forgotten by the scanner.
select ops.scan_course_suggestions();
select pg_temp.expect((select count(*) = 0 from learn.course_views where day < (now() at time zone 'Asia/Kolkata')::date - 90),
  'visits older than 90 days are deleted');

rollback;
\echo 'WARM LEARNERS TESTS PASSED'
