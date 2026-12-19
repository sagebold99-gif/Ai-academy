-- Phase 4: timed exams. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'exam-teacher@test.in', '{"full_name":"Esha Teacher"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'other-teacher@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000f3', 'exam-student@test.in', '{"full_name":"Ravi Student"}'),
  ('00000000-0000-0000-0000-0000000000f4', 'exam-outsider@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'instructor'),
  ('00000000-0000-0000-0000-0000000000f2', 'instructor');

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
create or replace function pg_temp.rows(_sql text) returns int language plpgsql as $$
declare _n int; begin execute _sql; get diagnostics _n = row_count; return _n; end $$;
create temp table t (k text primary key, v jsonb);
grant all on t to authenticated;

-- ---------------------------------------------------------------------------
-- Setup: a published course owned by the exam teacher
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
insert into public.courses (id, slug, title) values ('b0000000-0000-4000-8000-000000000001', 'exam-course', 'Exam course');
insert into public.course_modules (id, course_id, title) values ('b1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'M1');
insert into public.lessons (id, course_id, module_id, slug, title, kind)
  values ('b2000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'intro', 'Intro', 'article');
select public.staff_set_course_status('b0000000-0000-4000-8000-000000000001', 'published');

-- ---------------------------------------------------------------------------
-- Editor: create exam, questions, publish rules
-- ---------------------------------------------------------------------------
insert into public.exams (id, course_id, title, duration_minutes, pass_pct, max_attempts, shuffle_questions, shuffle_options)
  values ('b3000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Final exam', 20, 60, 2, false, false);
select pg_temp.expect((select created_by from public.exams where id = 'b3000000-0000-4000-8000-000000000001') = '00000000-0000-0000-0000-0000000000f1', 'created_by set');
select pg_temp.expect_error($q$update public.exams set status = 'published' where id = 'b3000000-0000-4000-8000-000000000001'$q$,
  'cannot publish an exam without questions');
select pg_temp.expect_error($q$select public.staff_save_exam('b3000000-0000-4000-8000-000000000001',
  '[{"prompt":"Q","options":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"correct_option_ids":["a","b"]}]')$q$,
  'single-answer question with two correct options rejected');
select pg_temp.expect_error($q$select public.staff_save_exam('b3000000-0000-4000-8000-000000000001',
  '[{"prompt":"Q","points":500,"options":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"correct_option_ids":["a"]}]')$q$,
  'points out of range rejected');
select pg_temp.expect(public.staff_save_exam('b3000000-0000-4000-8000-000000000001', $j$[
  {"prompt":"What is RAG?","points":2,"options":[{"id":"a","text":"Retrieval augmented generation"},{"id":"b","text":"A rag"}],"correct_option_ids":["a"],"explanation":"Retrieval first."},
  {"prompt":"Pick vector DBs","multi":true,"options":[{"id":"a","text":"pgvector"},{"id":"b","text":"Qdrant"},{"id":"c","text":"Excel"}],"correct_option_ids":["a","b"]},
  {"prompt":"Tokens are words?","options":[{"id":"y","text":"Always"},{"id":"n","text":"Not always"}],"correct_option_ids":["n"]}
]$j$) = 3, 'editor saves 3 questions');
select pg_temp.expect(jsonb_array_length(public.staff_get_exam('b3000000-0000-4000-8000-000000000001')) = 3, 'editor reads key');
update public.exams set status = 'published' where id = 'b3000000-0000-4000-8000-000000000001';
select pg_temp.expect_error($q$select public.staff_save_exam('b3000000-0000-4000-8000-000000000001', '[]')$q$,
  'published exam cannot be emptied');
insert into public.exams (id, course_id, title, status) values ('b3000000-0000-4000-8000-000000000009', 'b0000000-0000-4000-8000-000000000001', 'Draft exam', 'draft');

-- other instructor
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect(pg_temp.rows($q$update public.exams set title = 'Hijack' where id = 'b3000000-0000-4000-8000-000000000001'$q$) = 0, 'other instructor cannot edit exam');
select pg_temp.expect_error($q$select public.staff_get_exam('b3000000-0000-4000-8000-000000000001')$q$, 'other instructor cannot read key');
select pg_temp.expect_error($q$insert into public.exams (course_id, title) values ('b0000000-0000-4000-8000-000000000001', 'Nope')$q$, 'other instructor cannot add exams');

-- ---------------------------------------------------------------------------
-- Learner: not enrolled, then enrolled
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect((select count(*) from public.exams where course_id = 'b0000000-0000-4000-8000-000000000001') = 0, 'not enrolled sees no exams');
select pg_temp.expect_error($q$select public.start_exam('b3000000-0000-4000-8000-000000000001')$q$, 'not enrolled cannot start');
select public.enroll_free('b0000000-0000-4000-8000-000000000001');
select pg_temp.expect((select count(*) from public.exams where course_id = 'b0000000-0000-4000-8000-000000000001') = 1, 'enrolled sees published exam only');
select pg_temp.expect((select count(*) from public.exam_questions) = 0, 'learner cannot read answer key table');
select pg_temp.expect_error($q$select * from public.exam_attempts$q$, 'learner has no direct attempts access');
select pg_temp.expect_error($q$select public.start_exam('b3000000-0000-4000-8000-000000000009')$q$, 'draft exam cannot be started');
select pg_temp.expect((select count(*) from public.learner_course_exams('b0000000-0000-4000-8000-000000000001')) = 1, 'learner list shows one exam');

insert into t select 's1', public.start_exam('b3000000-0000-4000-8000-000000000001');
select pg_temp.expect((select (v->>'resumed')::boolean from t where k = 's1') = false, 'attempt started');
select pg_temp.expect((select public.start_exam('b3000000-0000-4000-8000-000000000001')->>'attempt_id') = (select v->>'attempt_id' from t where k = 's1'),
  'starting again resumes the open attempt');
insert into t select 'v1', public.get_exam_attempt((select (v->>'attempt_id')::uuid from t where k = 's1'));
select pg_temp.expect((select jsonb_array_length(v->'questions') from t where k = 'v1') = 3, 'attempt shows 3 questions');
select pg_temp.expect((select bool_and(q->'correct_option_ids' = 'null'::jsonb and q->'explanation' = 'null'::jsonb) from t, jsonb_array_elements(v->'questions') q where k = 'v1'),
  'no answer key while in progress');
select pg_temp.expect((select v->>'deadline_at' from t where k = 'v1')::timestamptz between now() + interval '19 minutes' and now() + interval '21 minutes',
  'deadline is start + duration');
select pg_temp.expect((select (v->>'mine')::boolean from t where k = 'v1'), 'learner''s own attempt is marked mine');

-- answers: q1 right, q2 right (multi), q3 wrong
create or replace function pg_temp.q(_n int) returns uuid language sql as $$
  select (select v->'questions'->(_n - 1)->>'id' from t where k = 'v1')::uuid $$;
create or replace function pg_temp.att() returns uuid language sql as $$ select (v->>'attempt_id')::uuid from t where k = 's1' $$;
select pg_temp.expect((public.save_exam_answer(pg_temp.att(), pg_temp.q(1), '{a}')->>'ok')::boolean, 'save answer 1');
select pg_temp.expect_error($q$select public.save_exam_answer(pg_temp.att(), pg_temp.q(1), '{a,b}')$q$, 'single question takes one option');
select pg_temp.expect_error($q$select public.save_exam_answer(pg_temp.att(), pg_temp.q(1), '{z}')$q$, 'unknown option rejected');
select pg_temp.expect_error($q$select public.save_exam_answer(pg_temp.att(), 'b3000000-0000-4000-8000-0000000000ff', '{a}')$q$, 'foreign question rejected');
select public.save_exam_answer(pg_temp.att(), pg_temp.q(2), '{b,a}');
select public.save_exam_answer(pg_temp.att(), pg_temp.q(3), '{n}');

-- outsider cannot touch it
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f4');
select pg_temp.expect_error($q$select public.get_exam_attempt(pg_temp.att())$q$, 'outsider cannot read attempt');
select pg_temp.expect_error($q$select public.save_exam_answer(pg_temp.att(), pg_temp.q(1), '{b}')$q$, 'outsider cannot save');
select pg_temp.expect_error($q$select public.submit_exam(pg_temp.att())$q$, 'outsider cannot submit');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
insert into t select 'r1', public.submit_exam(pg_temp.att(), jsonb_build_object(pg_temp.q(3)::text, '["y"]'::jsonb));
select pg_temp.expect((select v->>'status' from t where k = 'r1') = 'submitted', 'submitted');
select pg_temp.expect((select (v->>'score')::int from t where k = 'r1') = 3 and (select (v->>'max_score')::int from t where k = 'r1') = 4,
  'scored 3 of 4 (points weighted, final answer from submit counted)');
select pg_temp.expect((select (v->>'passed')::boolean from t where k = 'r1'), 'passed at 75% vs 60%');
select pg_temp.expect((select (v->>'reveal')::boolean from t where k = 'r1'), 'answers revealed after submit');
select pg_temp.expect((select (public.submit_exam(pg_temp.att())->>'score')::int) = 3, 'submit again is idempotent');
select pg_temp.expect((public.save_exam_answer(pg_temp.att(), pg_temp.q(3), '{n}')->>'ok')::boolean = false, 'no saving after submit');

-- editor: questions locked, results visible
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect_error($q$select public.staff_save_exam('b3000000-0000-4000-8000-000000000001', '[]')$q$, 'questions locked after attempts');
select pg_temp.expect(pg_temp.rows($q$delete from public.exams where id = 'b3000000-0000-4000-8000-000000000001'$q$) = 0, 'exam with attempts cannot be deleted');
select pg_temp.expect((select best_pct from public.staff_exam_results('b3000000-0000-4000-8000-000000000001')) = 75, 'editor sees best 75%');
select pg_temp.expect((select (public.get_exam_attempt(pg_temp.att())->>'reveal')::boolean), 'editor sees the learner''s attempt with answers');
select pg_temp.expect(not (select (public.get_exam_attempt(pg_temp.att())->>'mine')::boolean), 'editor view is not marked mine');
update public.exams set show_answers = 'never' where id = 'b3000000-0000-4000-8000-000000000001';

-- second attempt: time runs out
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
insert into t select 's2', public.start_exam('b3000000-0000-4000-8000-000000000001');
select pg_temp.reset_user();
update public.exam_attempts set deadline_at = now() - interval '5 minutes', started_at = now() - interval '25 minutes'
 where id = (select (v->>'attempt_id')::uuid from t where k = 's2');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect((public.save_exam_answer((select (v->>'attempt_id')::uuid from t where k = 's2'), pg_temp.q(1), '{a}')->>'status') = 'timed_out',
  'saving after the deadline closes the attempt');
insert into t select 'r2', public.get_exam_attempt((select (v->>'attempt_id')::uuid from t where k = 's2'));
select pg_temp.expect((select v->>'status' from t where k = 'r2') = 'timed_out' and (select (v->>'score')::int from t where k = 'r2') = 0,
  'timed out attempt graded on saved answers (none)');
select pg_temp.expect((select (v->>'reveal')::boolean = false and jsonb_array_length(v->'questions') = 0 from t where k = 'r2'),
  'show_answers=never hides questions and key');
select pg_temp.expect_error($q$select public.start_exam('b3000000-0000-4000-8000-000000000001')$q$, 'no attempts left after 2');
select pg_temp.expect((select attempts_used = 2 and best_pct = 75 and passed from public.learner_course_exams('b0000000-0000-4000-8000-000000000001')),
  'learner summary: 2 used, best 75, passed');

-- closed window
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
update public.exams set max_attempts = 5, closes_at = now() - interval '1 minute', opens_at = now() - interval '1 day'
 where id = 'b3000000-0000-4000-8000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect_error($q$select public.start_exam('b3000000-0000-4000-8000-000000000001')$q$, 'closed exam cannot be started');

-- service-role sweeper
select pg_temp.reset_user();
select pg_temp.expect(not has_function_privilege('authenticated', 'public.finalize_expired_exam_attempts()', 'execute'), 'sweeper not callable by clients');
select pg_temp.expect(not has_function_privilege('authenticated', 'public.finalize_exam_attempt(uuid)', 'execute'), 'finalize not callable by clients');

select pg_temp.expect((select count(*) from public.audit_log where action in ('exam.started', 'exam.submitted', 'exam.timed_out')) = 4, 'exam starts and hand-ins audited');

rollback;
\echo 'EXAM TESTS PASSED'
