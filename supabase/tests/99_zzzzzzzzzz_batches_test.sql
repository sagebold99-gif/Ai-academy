-- Student batches (migration 20270107000000): who manages them, who sees them, the seat limit, one batch of a course
-- per student, and that a batch's class stays with its own students and instructor.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000ba01', 'ba-admin@test.in', '{"full_name":"Batch Admin"}'),
  ('00000000-0000-0000-0000-00000000ba02', 'ba-course@test.in', '{"full_name":"Course Teacher"}'),
  ('00000000-0000-0000-0000-00000000ba03', 'ba-batch@test.in', '{"full_name":"Batch Teacher"}'),
  ('00000000-0000-0000-0000-00000000ba04', 'ba-other@test.in', '{"full_name":"Other Teacher"}'),
  ('00000000-0000-0000-0000-00000000ba05', 'ba-one@test.in', '{"full_name":"Student One"}'),
  ('00000000-0000-0000-0000-00000000ba06', 'ba-two@test.in', '{"full_name":"Student Two"}'),
  ('00000000-0000-0000-0000-00000000ba07', 'ba-three@test.in', '{"full_name":"Student Three"}'),
  ('00000000-0000-0000-0000-00000000ba08', 'ba-stranger@test.in', '{"full_name":"Not Enrolled"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-00000000ba01', 'admin'), ('00000000-0000-0000-0000-00000000ba02', 'instructor'),
  ('00000000-0000-0000-0000-00000000ba03', 'instructor'), ('00000000-0000-0000-0000-00000000ba04', 'instructor');
insert into public.courses (id, slug, title, status, price_paise, instructor_id) values
  ('ba000000-0000-4000-8000-000000000001', 'ba-course', 'Batch Course', 'published', 0, '00000000-0000-0000-0000-00000000ba02'),
  ('ba000000-0000-4000-8000-000000000002', 'ba-course-2', 'Second Course', 'published', 0, null);
insert into public.course_modules (id, course_id, title, position) values
  ('ba100000-0000-4000-8000-000000000001', 'ba000000-0000-4000-8000-000000000001', 'Module', 0);
insert into public.lessons (id, course_id, module_id, slug, title, kind, position) values
  ('ba200000-0000-4000-8000-000000000001', 'ba000000-0000-4000-8000-000000000001', 'ba100000-0000-4000-8000-000000000001', 'l1', 'One', 'article', 0),
  ('ba200000-0000-4000-8000-000000000002', 'ba000000-0000-4000-8000-000000000001', 'ba100000-0000-4000-8000-000000000001', 'l2', 'Two', 'article', 1);
insert into public.enrollments (user_id, course_id, source, tier) values
  ('00000000-0000-0000-0000-00000000ba05', 'ba000000-0000-4000-8000-000000000001', 'free', 'self_paced'),
  ('00000000-0000-0000-0000-00000000ba06', 'ba000000-0000-4000-8000-000000000001', 'purchase', 'cohort'),
  ('00000000-0000-0000-0000-00000000ba07', 'ba000000-0000-4000-8000-000000000001', 'free', 'self_paced');
insert into public.lesson_progress (user_id, lesson_id, course_id, completed_at, last_viewed_at) values
  ('00000000-0000-0000-0000-00000000ba05', 'ba200000-0000-4000-8000-000000000001', 'ba000000-0000-4000-8000-000000000001', now(), now()),
  ('00000000-0000-0000-0000-00000000ba06', 'ba200000-0000-4000-8000-000000000001', 'ba000000-0000-4000-8000-000000000001', null, now() - interval '20 days');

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
-- The call must fail, and with this text in the message, so a typo in the call can't pass as a refusal.
create or replace function pg_temp.expect_error(_sql text, _like text, _msg text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if sqlerrm not like '%' || _like || '%' then raise exception 'ASSERTION FAILED: % (wrong error: %)', _msg, sqlerrm; end if;
    raise notice 'ok - % (%)', _msg, sqlerrm;
    return;
  end;
  raise exception 'ASSERTION FAILED (no error): %', _msg;
end $$;
create or replace function pg_temp.updated(_sql text) returns int language plpgsql as $$
declare n int; begin execute _sql; get diagnostics n = row_count; return n; end $$;
create temp table b (k text primary key, id uuid);
grant all on b to authenticated;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ---------------------------------------------------------------- only admins manage batches
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba02');
select pg_temp.expect_error($q$select public.admin_batch_save(null, 'ba000000-0000-4000-8000-000000000001', 'Mine', '2027-01-09', null, null, null, null)$q$,
  'forbidden', 'the course instructor cannot create a batch');
select pg_temp.expect_error('select public.admin_batch_options()', 'forbidden', 'nor open the admin lists');
select pg_temp.expect_error('select * from public.batches', 'permission denied', 'the batches table is closed');
select pg_temp.expect_error('select * from public.batch_members', 'permission denied', 'the members table is closed');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba05');
select pg_temp.expect_error('select public.staff_batches()', 'forbidden', 'a student cannot list batches');

select pg_temp.as_user('00000000-0000-0000-0000-00000000ba01');
insert into b select 'jan', public.admin_batch_save(null, 'ba000000-0000-4000-8000-000000000001', ' January weekend ', '2027-01-09', '2027-04-04',
  'Sat and Sun, 8 PM', 2, '00000000-0000-0000-0000-00000000ba03');
insert into b select 'feb', public.admin_batch_save(null, 'ba000000-0000-4000-8000-000000000001', 'February weekday', '2027-02-01', null, null, null, null);
insert into b select 'other', public.admin_batch_save(null, 'ba000000-0000-4000-8000-000000000002', 'January weekend', '2027-01-09', null, null, null, null);
select pg_temp.expect((select count(*) from b) = 3, 'an admin creates batches; two courses may use the same batch name');
select pg_temp.expect_error($q$select public.admin_batch_save(null, 'ba000000-0000-4000-8000-000000000001', 'JANUARY weekend', '2027-01-09', null, null, null, null)$q$,
  'already has a batch called', 'a course cannot have two batches of one name');
select pg_temp.expect_error($q$select public.admin_batch_save(null, 'ba000000-0000-4000-8000-000000000001', 'Backwards', '2027-02-09', '2027-02-01', null, null, null)$q$,
  'before the start', 'the end cannot come before the start');
select pg_temp.expect_error($q$select public.admin_batch_save(null, 'ba000000-0000-4000-8000-000000000001', 'Student led', '2027-02-09', null, null, null, '00000000-0000-0000-0000-00000000ba05')$q$,
  'instructor or an admin', 'a student cannot be the instructor');

-- ---------------------------------------------------------------- students in, out and across
select pg_temp.expect((select (x->>'unplaced')::int = 3 and (x->>'unplaced_cohort')::int = 1
  from jsonb_array_elements(public.admin_batch_options()->'courses') x where x->>'id' = 'ba000000-0000-4000-8000-000000000001'),
  'three students are in no batch yet, one of them on the live cohort');
select pg_temp.expect(public.admin_batch_add((select id from b where k = 'jan'),
  array['00000000-0000-0000-0000-00000000ba05', '00000000-0000-0000-0000-00000000ba06']::uuid[]) = 2, 'two students join');
select pg_temp.expect_error($q$select public.admin_batch_add((select id from b where k = 'jan'), array['00000000-0000-0000-0000-00000000ba07']::uuid[])$q$,
  '0 of 2 seats free', 'a full batch takes nobody else');
select pg_temp.expect_error($q$select public.admin_batch_add((select id from b where k = 'feb'), array['00000000-0000-0000-0000-00000000ba07', '00000000-0000-0000-0000-00000000ba08']::uuid[])$q$,
  'only students enrolled', 'someone who is not enrolled cannot join, and nobody else in that request does');
select pg_temp.expect_error($q$select public.admin_batch_save((select id from b where k = 'jan'), null, 'January weekend', '2027-01-09', null, null, 1, null)$q$,
  'already has 2 students', 'seats cannot go below the students in it');
select pg_temp.expect((select jsonb_array_length(c) = 1 and c->0->>'name' = 'Student Three' and c->0->>'batch_name' is null
  from public.admin_batch_candidates((select id from b where k = 'jan')) c), 'the add list leaves out who is already in');
select public.admin_batch_add((select id from b where k = 'feb'), array['00000000-0000-0000-0000-00000000ba05']::uuid[]);
select pg_temp.expect((public.staff_batch((select id from b where k = 'jan'))->>'students')::int = 1
  and (public.staff_batch((select id from b where k = 'feb'))->>'students')::int = 1, 'adding to another batch moves the student');
select public.admin_batch_add((select id from b where k = 'jan'), array['00000000-0000-0000-0000-00000000ba05']::uuid[]);
select pg_temp.expect((select (x->>'students')::int = 2 and (x->>'active_7d')::int = 1 and (x->>'lessons_done')::int = 1
    and (x->>'lessons_total')::int = 2 and (x->>'finished')::int = 0 and x->>'instructor_name' = 'Batch Teacher'
  from public.staff_batch((select id from b where k = 'jan')) x), 'the overview counts students, activity and finished lessons');

-- ---------------------------------------------------------------- who sees a batch and its students
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba03');
select pg_temp.expect((select jsonb_array_length(x) = 1 and x->0->>'name' = 'January weekend' from public.staff_batches() x),
  'the batch instructor sees only their batch');
select pg_temp.expect(jsonb_array_length(public.staff_batch((select id from b where k = 'jan'))->'members') = 2, 'and its students');
select pg_temp.expect(public.staff_batch((select id from b where k = 'feb')) is null, 'and no other batch');
select pg_temp.expect_error($q$select public.admin_batch_remove((select id from b where k = 'jan'), '00000000-0000-0000-0000-00000000ba05')$q$,
  'forbidden', 'and cannot move students');
select pg_temp.expect_error($q$select public.staff_course_roster('ba000000-0000-4000-8000-000000000001')$q$, 'forbidden', 'nor read the whole course list');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba02');
select pg_temp.expect(jsonb_array_length(public.staff_batches()) = 2, 'the course instructor sees the batches of their course');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba04');
select pg_temp.expect(jsonb_array_length(public.staff_batches()) = 0 and public.staff_batch((select id from b where k = 'jan')) is null,
  'another instructor sees none');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba05');
select pg_temp.expect((select x->>'name' = 'January weekend' and x->>'timing' = 'Sat and Sun, 8 PM' and not x ? 'members'
  from public.my_batch('ba000000-0000-4000-8000-000000000001') x), 'a student sees their own batch, not who is in it');
select pg_temp.expect(public.staff_batch((select id from b where k = 'jan')) is null, 'and cannot open the staff view');
select pg_temp.expect_error('select public.batch_card((select id from b limit 1))', 'permission denied', 'nor its numbers');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba07');
select pg_temp.expect(public.my_batch('ba000000-0000-4000-8000-000000000001') is null, 'a student in no batch gets nothing');

-- ---------------------------------------------------------------- a class for one batch
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba03');
select pg_temp.expect(pg_temp.updated($q$insert into public.live_sessions (course_id, title, starts_at, duration_minutes, join_url, batch_id)
  values ('ba000000-0000-4000-8000-000000000001', 'Batch class', now() + interval '10 minutes', 60, 'https://meet.google.com/bat-chcl-ass', (select id from b where k = 'jan'))$q$) = 1,
  'the batch instructor schedules a class for the batch');
select pg_temp.expect_error($q$insert into public.live_sessions (course_id, title, starts_at, join_url)
  values ('ba000000-0000-4000-8000-000000000001', 'Course class', now(), 'https://meet.google.com/x')$q$, 'row-level security', 'but not one for the whole course');
select pg_temp.expect_error($q$insert into public.live_sessions (course_id, title, starts_at, join_url, batch_id)
  values ('ba000000-0000-4000-8000-000000000001', 'Wrong batch', now(), 'https://meet.google.com/x', (select id from b where k = 'feb'))$q$, 'row-level security', 'nor one for another batch');
select pg_temp.reset_user();
insert into b select 'class', id from public.live_sessions where title = 'Batch class';
insert into public.live_sessions (course_id, title, starts_at, duration_minutes, join_url) values
  ('ba000000-0000-4000-8000-000000000001', 'Open class', now() + interval '12 minutes', 60, 'https://meet.google.com/ope-ncla-ass');
insert into b select 'open', id from public.live_sessions where title = 'Open class';
select pg_temp.expect_error($q$insert into public.live_sessions (course_id, title, starts_at, join_url, batch_id)
  values ('ba000000-0000-4000-8000-000000000001', 'Mixed up', now(), 'https://meet.google.com/x', (select id from b where k = 'other'))$q$,
  'live_sessions_batch_fkey', 'a class and its batch must be of the same course');

select pg_temp.as_user('00000000-0000-0000-0000-00000000ba03');
select pg_temp.expect(pg_temp.updated($q$update public.live_sessions set topic = 'Retrieval', speaker_notes_md = 'SECRET', learner_notes_md = 'Read this'
  where id = (select id from b where k = 'class')$q$) = 1, 'the batch instructor prepares the class');
insert into public.live_session_materials (session_id, kind, title, url) select id, 'deck', 'Slides', 'https://docs.google.com/presentation/d/x' from b where k = 'class';
select pg_temp.expect((public.live_class_room((select id from b where k = 'class'))->>'speaker_notes_md') = 'SECRET', 'and sees the speaker notes');
select pg_temp.expect(public.can_manage_live_file('ba000000-0000-4000-8000-000000000001/' || (select id from b where k = 'class') || '/deck.pdf'), 'and may upload files');
select pg_temp.expect(not public.can_manage_live_file('ba000000-0000-4000-8000-000000000001/' || (select id from b where k = 'open') || '/deck.pdf'),
  'but not to a class of the whole course');
select pg_temp.expect(pg_temp.updated($q$update public.live_sessions set title = 'Taken over' where id = (select id from b where k = 'open')$q$) = 0,
  'nor change one');
select pg_temp.expect_error($q$update public.live_sessions set batch_id = null where id = (select id from b where k = 'class')$q$,
  'permission denied', 'a batch class cannot be opened to everyone');

select pg_temp.as_user('00000000-0000-0000-0000-00000000ba05');
select pg_temp.expect((select count(*) from public.live_sessions where course_id = 'ba000000-0000-4000-8000-000000000001') = 2, 'a student of the batch sees both classes');
select pg_temp.expect((public.live_session_links((select id from b where k = 'class'))->>'join_url') is not null, 'and gets the link when it opens');
select pg_temp.expect((select x->>'speaker_notes_md' is null and x->>'learner_notes_md' = 'Read this' and jsonb_array_length(x->'materials') = 1
  from public.live_class_room((select id from b where k = 'class')) x), 'and the class notes and slides, not the speaker notes');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba07');
select pg_temp.expect((select array_agg(title) = array['Open class'] from public.live_sessions where course_id = 'ba000000-0000-4000-8000-000000000001'),
  'a student outside the batch does not see its class');
select pg_temp.expect_error($q$select public.live_session_links((select id from b where k = 'class'))$q$, 'one batch only', 'nor gets its link');
select pg_temp.expect_error($q$select public.live_class_room((select id from b where k = 'class'))$q$, 'enroll to open', 'nor its notes');
select pg_temp.expect((select count(*) from public.live_session_materials where session_id = (select id from b where k = 'class')) = 0, 'nor its materials');
select pg_temp.expect((public.live_session_links((select id from b where k = 'open'))->>'join_url') is not null, 'the open class works for everyone enrolled');

select pg_temp.reset_user();
set local role anon;
select pg_temp.expect((select array_agg(title) = array['Open class'] from public.live_sessions where course_id = 'ba000000-0000-4000-8000-000000000001'),
  'a visitor sees only the open class listed');
select pg_temp.expect((public.course_public_extras('ba000000-0000-4000-8000-000000000001')->'next_live'->>'title') = 'Open class',
  'and the course page never names a batch class, even when it is sooner');
reset role;

-- ---------------------------------------------------------------- reminders
update public.live_sessions set starts_at = now() + interval '50 minutes' where id in (select id from b where k in ('class', 'open'));
update learn.settings set nudge_live = true;
select ops.scan_live_reminders();
select pg_temp.expect((select count(*) from learn.nudges where ref like (select id::text from b where k = 'class') || ':%') = 2
  and not exists (select 1 from learn.nudges where user_id = '00000000-0000-0000-0000-00000000ba07' and ref like (select id::text from b where k = 'class') || ':%'),
  'only the batch is reminded of its class');
select pg_temp.expect((select count(*) from learn.nudges where ref like (select id::text from b where k = 'open') || ':%') = 3,
  'everyone enrolled is reminded of the open class');

-- ---------------------------------------------------------------- leaving, losing the course, deleting
select pg_temp.as_user('00000000-0000-0000-0000-00000000ba01');
select public.admin_batch_remove((select id from b where k = 'jan'), '00000000-0000-0000-0000-00000000ba05');
select pg_temp.expect_error($q$select public.admin_batch_delete((select id from b where k = 'jan'))$q$, '1 live class;', 'a batch with a class cannot be deleted');
select public.admin_batch_delete((select id from b where k = 'feb'));
select pg_temp.reset_user();
select pg_temp.expect(exists (select 1 from public.enrollments where user_id = '00000000-0000-0000-0000-00000000ba05'
  and course_id = 'ba000000-0000-4000-8000-000000000001'), 'leaving a batch keeps the course');
delete from public.enrollments where user_id = '00000000-0000-0000-0000-00000000ba06';
select pg_temp.expect(not exists (select 1 from public.batch_members where user_id = '00000000-0000-0000-0000-00000000ba06'), 'losing the course leaves the batch');
select pg_temp.expect((select count(*) from public.audit_log where entity_type = 'batch' and actor_id = '00000000-0000-0000-0000-00000000ba01') >= 8,
  'every change is in the audit log');
delete from public.user_roles where user_id = '00000000-0000-0000-0000-00000000ba03' and role = 'instructor';
select pg_temp.expect(not public.can_run_batch((select id from b where k = 'jan'), '00000000-0000-0000-0000-00000000ba03'),
  'someone who is no longer an instructor loses the batch');
delete from public.courses where id = 'ba000000-0000-4000-8000-000000000001';
select pg_temp.expect(not exists (select 1 from public.batches where course_id = 'ba000000-0000-4000-8000-000000000001'),
  'deleting a course takes its batches and classes with it');

rollback;
\echo 'BATCH TESTS PASSED'
