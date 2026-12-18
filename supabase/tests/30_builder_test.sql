-- Course builder ownership, quiz editor, live session links, assignments, roster. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'teacher-a@test.in', '{"full_name":"Asha Teacher"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'teacher-b@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000e3', 'student@test.in', '{"full_name":"Sam Student"}'),
  ('00000000-0000-0000-0000-0000000000e4', 'outsider@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000e5', 'boss@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'instructor'),
  ('00000000-0000-0000-0000-0000000000e2', 'instructor'),
  ('00000000-0000-0000-0000-0000000000e5', 'admin');

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.reset_user() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;
create or replace function pg_temp.expect_error(_sql text, _msg text) returns void language plpgsql as $$
begin
  begin execute _sql; exception when others then raise notice 'ok - % (%)', _msg, sqlerrm; return; end;
  raise exception 'ASSERTION FAILED (no error): %', _msg;
end $$;
-- RLS-filtered writes silently touch 0 rows; this asserts that.
create or replace function pg_temp.rows(_sql text) returns int language plpgsql as $$
declare _n int; begin execute _sql; get diagnostics _n = row_count; return _n; end $$;

-- ---------------------------------------------------------------------------
-- Phase 1 advisor fix
-- ---------------------------------------------------------------------------
select pg_temp.expect(not has_function_privilege('authenticated', 'public.handle_new_user()', 'execute'), 'trigger fn handle_new_user not executable by clients');
select pg_temp.expect(not has_function_privilege('authenticated', 'public.audit_profile_update()', 'execute'), 'trigger fn audit_profile_update not executable by clients');

-- ---------------------------------------------------------------------------
-- Builder: instructor A creates and edits their own course
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
insert into public.courses (id, slug, title, instructor_id)
  values ('a0000000-0000-4000-8000-000000000001', 'builder-course', 'Builder course', '00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect((select instructor_id from public.courses where id = 'a0000000-0000-4000-8000-000000000001') = '00000000-0000-0000-0000-0000000000e1',
  'creator becomes owner whatever instructor_id they send');
select pg_temp.expect_error($q$insert into public.courses (slug, title, status) values ('sneaky', 'Sneaky published', 'published')$q$,
  'status not insertable by clients');
insert into public.course_modules (id, course_id, title) values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'First'),
  ('a1000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Second');
select pg_temp.expect((select array_agg(position order by title) from public.course_modules where course_id = 'a0000000-0000-4000-8000-000000000001') = '{1,2}',
  'module positions auto-assigned');
select pg_temp.expect_error($q$select public.staff_set_course_status('a0000000-0000-4000-8000-000000000001', 'published')$q$,
  'cannot publish an empty course');
insert into public.lessons (id, course_id, module_id, slug, title, kind) values
  ('a2000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'intro', 'Intro', 'video'),
  ('a2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'check', 'Check', 'quiz'),
  ('a2000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002', 'build', 'Build', 'lab');
insert into public.lesson_content (lesson_id, video_provider, video_ref, body_md)
  values ('a2000000-0000-4000-8000-000000000001', 'youtube', 'dQw4w9WgXcQ', 'Notes');
update public.courses set title = 'Builder course v2' where id = 'a0000000-0000-4000-8000-000000000001';
select pg_temp.expect((select title from public.courses where id = 'a0000000-0000-4000-8000-000000000001') = 'Builder course v2', 'owner edits course details');
select pg_temp.expect_error($q$update public.courses set status = 'published' where id = 'a0000000-0000-4000-8000-000000000001'$q$,
  'status not updatable directly');

-- reorder
select public.staff_reorder_lessons('a1000000-0000-4000-8000-000000000001',
  array['a2000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000001']::uuid[]);
select pg_temp.expect((select position from public.lessons where id = 'a2000000-0000-4000-8000-000000000002') = 1, 'lessons reordered');
select public.staff_reorder_modules('a0000000-0000-4000-8000-000000000001',
  array['a1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001']::uuid[]);
select pg_temp.expect((select position from public.course_modules where id = 'a1000000-0000-4000-8000-000000000002') = 1, 'modules reordered');
select pg_temp.expect_error($q$select public.staff_reorder_lessons('a1000000-0000-4000-8000-000000000001', array['a2000000-0000-4000-8000-000000000002']::uuid[])$q$,
  'partial reorder rejected');

-- quiz editor
select pg_temp.expect_error($q$select public.staff_save_quiz('a2000000-0000-4000-8000-000000000002',
  '[{"prompt":"Q","options":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"correct_option_ids":["z"]}]')$q$,
  'answer key must reference an option');
select pg_temp.expect_error($q$select public.staff_save_quiz('a2000000-0000-4000-8000-000000000002',
  '[{"prompt":"Q","multi":false,"options":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"correct_option_ids":["a","b"]}]')$q$,
  'single-choice needs exactly one answer');
select pg_temp.expect(public.staff_save_quiz('a2000000-0000-4000-8000-000000000002',
  '[{"prompt":"2+2?","options":[{"id":"a","text":"4"},{"id":"b","text":"5"}],"correct_option_ids":["a"],"explanation":"Maths"},
    {"prompt":"Pick primes","multi":true,"options":[{"id":"a","text":"2"},{"id":"b","text":"3"},{"id":"c","text":"4"}],"correct_option_ids":["a","b"]}]') = 2,
  'quiz saved');
select pg_temp.expect(jsonb_array_length(public.staff_get_quiz('a2000000-0000-4000-8000-000000000002')) = 2
  and public.staff_get_quiz('a2000000-0000-4000-8000-000000000002')->0->'correct_option_ids' = '["a"]', 'owner reads answer key via RPC');
select pg_temp.expect_error($q$select public.staff_save_quiz('a2000000-0000-4000-8000-000000000001', '[]')$q$, 'quiz RPC only for quiz lessons');

-- live session + assignment (draft course)
insert into public.live_sessions (id, course_id, title, starts_at, duration_minutes, provider, join_url) values
  ('a3000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Kickoff Q&A', now() + interval '3 days', 60, 'google_meet', 'https://meet.google.com/abc-defg-hij'),
  ('a3000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Office hours', now() + interval '5 minutes', 45, 'zoom', 'https://zoom.us/j/123');
select pg_temp.expect((select created_by from public.live_sessions where id = 'a3000000-0000-4000-8000-000000000001') = '00000000-0000-0000-0000-0000000000e1', 'created_by stamped');
select pg_temp.expect_error($q$insert into public.live_sessions (course_id, title, starts_at, join_url) values ('a0000000-0000-4000-8000-000000000001', 'Bad link', now(), 'javascript:alert(1)')$q$,
  'join link must be https');
insert into public.assignments (id, course_id, lesson_id, title, instructions_md, due_at, max_points, status) values
  ('a4000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000003', 'Build a RAG bot', 'Share your repo', now() + interval '7 days', 50, 'published'),
  ('a4000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', null, 'Draft task', null, null, 10, 'draft');
select pg_temp.expect_error($q$insert into public.assignments (course_id, lesson_id, title) values ('a0000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'Wrong lesson')$q$,
  'assignment lesson must be in the same course');
select public.staff_set_course_status('a0000000-0000-4000-8000-000000000001', 'published');
select pg_temp.expect((select status from public.courses where id = 'a0000000-0000-4000-8000-000000000001') = 'published', 'owner publishes');
select pg_temp.expect(pg_temp.rows($q$delete from public.lessons where id = 'a2000000-0000-4000-8000-000000000003'$q$) = 0,
  'no lesson deletes while published');
select pg_temp.reset_user();

-- ---------------------------------------------------------------------------
-- Other instructor and learners cannot touch it
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect(pg_temp.rows($q$update public.courses set title = 'Hijacked' where id = 'a0000000-0000-4000-8000-000000000001'$q$) = 0, 'other instructor cannot edit');
select pg_temp.expect(pg_temp.rows($q$update public.courses set title = 'Hijacked' where id = '20000000-0000-4000-8000-000000000001'$q$) = 0, 'instructor cannot edit unowned seed course');
select pg_temp.expect_error($q$insert into public.course_modules (course_id, title) values ('a0000000-0000-4000-8000-000000000001', 'Injected')$q$, 'other instructor cannot add modules');
select pg_temp.expect_error($q$select public.staff_set_course_status('a0000000-0000-4000-8000-000000000001', 'draft')$q$, 'other instructor cannot unpublish');
select pg_temp.expect_error($q$select public.staff_get_quiz('a2000000-0000-4000-8000-000000000002')$q$, 'other instructor cannot read answer key');
select pg_temp.expect_error($q$select public.staff_course_roster('a0000000-0000-4000-8000-000000000001')$q$, 'other instructor cannot read roster');
select pg_temp.reset_user();

-- anon: schedule yes, links no
set local role anon;
select pg_temp.expect((select count(*) from public.live_sessions where course_id = 'a0000000-0000-4000-8000-000000000001') = 2, 'anon sees schedule of published course');
select pg_temp.expect_error($q$select join_url from public.live_sessions$q$, 'anon cannot select join links');
select pg_temp.expect_error($q$select * from public.assignments$q$, 'anon cannot read assignments');
reset role;

-- learner, not enrolled
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select pg_temp.expect_error($q$select join_url from public.live_sessions$q$, 'learner cannot select join links directly');
select pg_temp.expect_error($q$select public.live_session_links('a3000000-0000-4000-8000-000000000002')$q$, 'not enrolled => no links');
select pg_temp.expect((select count(*) from public.assignments where course_id = 'a0000000-0000-4000-8000-000000000001') = 0, 'not enrolled => no assignments');
select pg_temp.expect_error($q$select public.submit_assignment('a4000000-0000-4000-8000-000000000001', 'hi', null)$q$, 'not enrolled => cannot submit');
select pg_temp.expect_error($q$insert into public.lessons (course_id, module_id, slug, title, kind) values ('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'x', 'X', 'article')$q$, 'learner cannot add lessons');
select pg_temp.expect_error($q$insert into public.courses (slug, title) values ('learner-course', 'Learner course')$q$, 'learner cannot create courses');
select public.enroll_free('a0000000-0000-4000-8000-000000000001');

-- enrolled
select pg_temp.expect((public.live_session_links('a3000000-0000-4000-8000-000000000001')->>'join_url') is null, 'join link hidden before the window');
select pg_temp.expect((public.live_session_links('a3000000-0000-4000-8000-000000000002')->>'join_url') = 'https://zoom.us/j/123', 'join link open 15 min before start');
select pg_temp.expect((select count(*) from public.assignments where course_id = 'a0000000-0000-4000-8000-000000000001') = 1, 'enrolled sees published assignments only');
select pg_temp.expect_error($q$select public.submit_assignment('a4000000-0000-4000-8000-000000000001', null, null)$q$, 'empty submission rejected');
select pg_temp.expect_error($q$select public.submit_assignment('a4000000-0000-4000-8000-000000000001', null, 'http://insecure.example')$q$, 'link must be https');
select pg_temp.expect((public.submit_assignment('a4000000-0000-4000-8000-000000000001', 'v1', 'https://github.com/x/y')->>'revision')::int = 1, 'submitted');
select pg_temp.expect((public.submit_assignment('a4000000-0000-4000-8000-000000000001', 'v1 edited', 'https://github.com/x/y')->>'revision')::int = 1, 'edit before grading keeps revision');
select pg_temp.expect((select count(*) from public.assignment_submissions) = 1, 'one submission row per learner');
select pg_temp.expect_error($q$update public.assignment_submissions set points = 50$q$, 'learner cannot grade themselves');
select pg_temp.expect_error($q$select public.grade_submission((select id from public.assignment_submissions limit 1), 50, 'great', false)$q$, 'learner cannot call grade');
select pg_temp.reset_user();

-- outsider sees nothing of it
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
select pg_temp.expect((select count(*) from public.assignment_submissions) = 0, 'others cannot see submissions');
select pg_temp.reset_user();

-- owner grades
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect((public.live_session_links('a3000000-0000-4000-8000-000000000001')->>'join_url') is not null, 'owner always gets the link');
select pg_temp.expect((select submissions_pending from public.staff_course_roster('a0000000-0000-4000-8000-000000000001')) = 1, 'roster shows pending submission');
select pg_temp.expect_error($q$select public.grade_submission((select id from public.assignment_submissions limit 1), 51, null, false)$q$, 'points capped at max');
select public.grade_submission((select id from public.assignment_submissions limit 1), 0, 'Add a README', true);
select pg_temp.expect((select status from public.assignment_submissions limit 1) = 'returned', 'returned for revision');
select pg_temp.expect(pg_temp.rows($q$delete from public.assignments where id = 'a4000000-0000-4000-8000-000000000001'$q$) = 0, 'assignment with submissions cannot be deleted');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select pg_temp.expect((public.submit_assignment('a4000000-0000-4000-8000-000000000001', 'v2', 'https://github.com/x/y')->>'revision')::int = 2, 'resubmission bumps revision');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.grade_submission((select id from public.assignment_submissions limit 1), 45, 'Nice work', false);
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select pg_temp.expect((select points from public.assignment_submissions limit 1) = 45, 'learner sees grade');
select pg_temp.expect_error($q$select public.submit_assignment('a4000000-0000-4000-8000-000000000001', 'v3', null)$q$, 'locked once graded');
select pg_temp.reset_user();

-- admin can manage any course; deletes need an unpublished course without enrollments
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e5');
select pg_temp.expect(pg_temp.rows($q$update public.courses set subtitle = 'Edited by admin' where id = 'a0000000-0000-4000-8000-000000000001'$q$) = 1, 'admin edits any course');
select public.staff_set_course_status('a0000000-0000-4000-8000-000000000001', 'draft');
select pg_temp.expect(pg_temp.rows($q$delete from public.courses where id = 'a0000000-0000-4000-8000-000000000001'$q$) = 0, 'course with enrollments cannot be deleted');
select pg_temp.expect(pg_temp.rows($q$delete from public.lessons where id = 'a2000000-0000-4000-8000-000000000003'$q$) = 1, 'unpublished course lessons can be deleted');
select pg_temp.reset_user();

select pg_temp.expect((select count(*) from public.audit_log where action in ('assignment.graded', 'assignment.returned')) = 2, 'grading audited');
select pg_temp.expect((select count(*) from public.audit_log where action = 'quiz.saved') = 1, 'quiz save audited');

rollback;
\echo 'BUILDER TESTS PASSED'
