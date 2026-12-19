-- Phase 5 remainder: course leaderboards. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'lb-teacher@test.in', '{"full_name":"Lata Teacher"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'lb-other@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000d3', 'lb-asha@test.in', '{"full_name":"Asha  Rao"}'),
  ('00000000-0000-0000-0000-0000000000d4', 'lb-ravi@test.in', '{"full_name":"Ravi"}'),
  ('00000000-0000-0000-0000-0000000000d5', 'lb-priya@test.in', '{"full_name":"Priya Shah"}'),
  ('00000000-0000-0000-0000-0000000000d6', 'lb-zero@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000d7', 'lb-outsider@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'instructor'),
  ('00000000-0000-0000-0000-0000000000d2', 'instructor');

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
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
-- Enroll, answer the 2-question quiz with _right correct answers (0, 1 or 2), opt in or out.
create or replace function pg_temp.learner(_uid text, _right int, _show boolean) returns void language plpgsql as $$
declare _q jsonb := (select v from t where k = 'q');
begin
  perform pg_temp.as_user(_uid);
  perform public.enroll_free('d0000000-0000-4000-8000-000000000001');
  perform public.submit_quiz('d2000000-0000-4000-8000-000000000002',
    jsonb_build_object(_q->>0, case when _right >= 1 then '["a"]' else '["b"]' end::jsonb,
                       _q->>1, case when _right >= 2 then '["b"]' else '["a"]' end::jsonb), gen_random_uuid());
  perform public.set_leaderboard_opt_in(_show);
  perform pg_temp.reset_user();
end $$;
create temp table t (k text primary key, v jsonb);
grant all on t to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Names
-- ---------------------------------------------------------------------------
select pg_temp.expect(public.leaderboard_name('Asha  Rao') = 'Asha R.', 'two words: first name and last initial');
select pg_temp.expect(public.leaderboard_name('asha rao kumar') = 'asha K.', 'three words: last word initial');
select pg_temp.expect(public.leaderboard_name('Ravi') = 'Ravi', 'one word stays');
select pg_temp.expect(public.leaderboard_name('  ') = 'Learner' and public.leaderboard_name(null) = 'Learner', 'blank name: Learner');

-- ---------------------------------------------------------------------------
-- Setup: published course with one 2-question quiz (quizzes are the only graded part)
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into public.courses (id, slug, title, instructor_name) values ('d0000000-0000-4000-8000-000000000001', 'lb-course', 'Ranked', 'Lata Teacher');
insert into public.course_modules (id, course_id, title) values ('d1000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'M1');
insert into public.lessons (id, course_id, module_id, slug, title, kind) values
  ('d2000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'check', 'Check', 'quiz');
select public.staff_save_quiz('d2000000-0000-4000-8000-000000000002', $j$[
  {"prompt":"Q1","options":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"correct_option_ids":["a"]},
  {"prompt":"Q2","options":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"correct_option_ids":["b"]}
]$j$);
select public.staff_set_course_status('d0000000-0000-4000-8000-000000000001', 'published');
select pg_temp.reset_user();
insert into t select 'q', jsonb_agg(id order by position) from public.quiz_questions where lesson_id = 'd2000000-0000-4000-8000-000000000002';

select pg_temp.expect(not (select show_on_leaderboards from public.profiles where id = '00000000-0000-0000-0000-0000000000d3'), 'hidden by default');

select pg_temp.learner('00000000-0000-0000-0000-0000000000d3', 2, true);   -- Asha 100%, shown
select pg_temp.learner('00000000-0000-0000-0000-0000000000d4', 1, true);   -- Ravi 50%, shown
select pg_temp.learner('00000000-0000-0000-0000-0000000000d5', 1, false);  -- Priya 50%, hidden
select pg_temp.learner('00000000-0000-0000-0000-0000000000d6', 0, true);   -- 0%, shown but nothing to rank

-- ---------------------------------------------------------------------------
-- Reading the board
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d7');
select pg_temp.expect_error($q$select public.course_leaderboard('d0000000-0000-4000-8000-000000000001')$q$, 'not enrolled: no board');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d5');
insert into t values ('b1', public.course_leaderboard('d0000000-0000-4000-8000-000000000001'));
select pg_temp.expect((select (v->>'total')::int = 2 and jsonb_array_length(v->'rows') = 2 from t where k = 'b1'), 'only opted-in learners with a score are listed');
select pg_temp.expect((select v->'rows'->0->>'name' = 'Asha R.' and (v->'rows'->0->>'rank')::int = 1 and (v->'rows'->0->>'pct')::int = 100 from t where k = 'b1'), 'top: Asha R., 100%');
select pg_temp.expect((select v->'rows'->1->>'name' = 'Ravi' and (v->'rows'->1->>'rank')::int = 2 from t where k = 'b1'), 'second: Ravi');
select pg_temp.expect((select not (v->>'opted_in')::boolean and not (v->'me'->>'shown')::boolean and (v->'me'->>'rank')::int = 2 and (v->'me'->>'pct')::int = 50 from t where k = 'b1'),
  'hidden learner still sees where they would stand');
select pg_temp.expect((select position('@' in v::text) = 0 and position('Shah' in v::text) = 0 and position('Rao' in v::text) = 0 from t where k = 'b1'), 'no emails or surnames in the board');

select public.set_leaderboard_opt_in(true);
insert into t values ('b2', public.course_leaderboard('d0000000-0000-4000-8000-000000000001'));
select pg_temp.expect((select (v->>'total')::int = 3 and (v->'rows'->1->>'rank')::int = 2 and (v->'rows'->2->>'rank')::int = 2 from t where k = 'b2'), 'tie shares a rank');
select pg_temp.expect((select (v->'rows'->1->>'me')::boolean or (v->'rows'->2->>'me')::boolean from t where k = 'b2'), 'own row is marked');
insert into t values ('b3', public.course_leaderboard('d0000000-0000-4000-8000-000000000001', 1));
select pg_temp.expect((select jsonb_array_length(v->'rows') = 1 from t where k = 'b3'), 'limit is honoured');
select pg_temp.expect_error($q$select public.set_leaderboard_opt_in(null)$q$, 'show or hide must be chosen');
select pg_temp.expect_error($q$select public.staff_set_leaderboard('d0000000-0000-4000-8000-000000000001', false)$q$, 'learners cannot turn the board off');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d6');
insert into t values ('b4', public.course_leaderboard('d0000000-0000-4000-8000-000000000001'));
select pg_temp.expect((select v->'me'->>'rank' is null and (v->'me'->>'pct')::int = 0 from t where k = 'b4'), 'no rank with a zero score');

-- ---------------------------------------------------------------------------
-- Editors
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_error($q$select public.staff_set_leaderboard('d0000000-0000-4000-8000-000000000001', false)$q$, 'another instructor cannot change it');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into t values ('e1', public.course_leaderboard('d0000000-0000-4000-8000-000000000001'));
select pg_temp.expect((select (v->>'total')::int = 3 and v->'me' = 'null'::jsonb from t where k = 'e1'), 'the course editor sees the board');
select public.staff_set_leaderboard('d0000000-0000-4000-8000-000000000001', false);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
insert into t values ('b5', public.course_leaderboard('d0000000-0000-4000-8000-000000000001'));
select pg_temp.expect((select not (v->>'enabled')::boolean and jsonb_array_length(v->'rows') = 0 from t where k = 'b5'), 'turned off: empty board');
select pg_temp.reset_user();
select pg_temp.expect((select weight_quizzes = 20 and pass_pct = 60 from public.course_grading where course_id = 'd0000000-0000-4000-8000-000000000001'), 'turning it off keeps the default grading rules');
select pg_temp.expect(exists (select 1 from public.audit_log where action = 'course.leaderboard_set'), 'change is audited');

select pg_temp.as_anon();
select pg_temp.expect_error($q$select public.course_leaderboard('d0000000-0000-4000-8000-000000000001')$q$, 'anonymous visitors cannot read boards');
select pg_temp.reset_user();

rollback;
\echo 'LEADERBOARD TESTS PASSED'
