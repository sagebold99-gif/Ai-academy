-- Phase 5: scoring and certificates. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'cert-teacher@test.in', '{"full_name":"Chitra Teacher"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'cert-other@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000c3', 'cert-student@test.in', '{"full_name":"Meera Learner"}'),
  ('00000000-0000-0000-0000-0000000000c4', 'cert-noname@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000c5', 'cert-admin@test.in', '{"full_name":"Admin"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'instructor'),
  ('00000000-0000-0000-0000-0000000000c2', 'instructor'),
  ('00000000-0000-0000-0000-0000000000c5', 'admin');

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
create temp table t (k text primary key, v jsonb);
grant all on t to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Setup: published course with an article and a 2-question quiz
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into public.courses (id, slug, title, instructor_name) values ('c0000000-0000-4000-8000-000000000001', 'cert-course', 'Applied RAG', 'Chitra Teacher');
insert into public.course_modules (id, course_id, title) values ('c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'M1');
insert into public.lessons (id, course_id, module_id, slug, title, kind) values
  ('c2000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'intro', 'Intro', 'article'),
  ('c2000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'check', 'Check', 'quiz');
select public.staff_save_quiz('c2000000-0000-4000-8000-000000000002', $j$[
  {"prompt":"Q1","options":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"correct_option_ids":["a"]},
  {"prompt":"Q2","options":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"correct_option_ids":["b"]}
]$j$);
select public.staff_set_course_status('c0000000-0000-4000-8000-000000000001', 'published');
select pg_temp.reset_user();
insert into t select 'q', jsonb_agg(id order by position) from public.quiz_questions where lesson_id = 'c2000000-0000-4000-8000-000000000002';

-- ---------------------------------------------------------------------------
-- Learner: progress, score, claim
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.expect_error($q$select public.my_course_score('c0000000-0000-4000-8000-000000000001')$q$, 'score needs enrollment');
select public.enroll_free('c0000000-0000-4000-8000-000000000001');
insert into t select 's0', public.my_course_score('c0000000-0000-4000-8000-000000000001');
select pg_temp.expect((select not (v->>'eligible')::boolean and (v->>'lessons_done')::int = 0 and (v->>'lessons_total')::int = 2 from t where k = 's0'),
  'fresh learner: 0 of 2 lessons, not eligible');
select pg_temp.expect((select v->'reasons'->>0 like 'Finish every lesson%' from t where k = 's0'), 'reason names the lessons');
select pg_temp.expect((select (v->'quizzes'->>'pct')::int = 0 and (v->>'overall_pct')::int = 0 from t where k = 's0'), 'untried quiz counts as 0');
select pg_temp.expect_error($q$select public.claim_certificate('c0000000-0000-4000-8000-000000000001')$q$, 'cannot claim before eligible');

select public.set_lesson_complete('c2000000-0000-4000-8000-000000000001', true);
select public.submit_quiz('c2000000-0000-4000-8000-000000000002',
  jsonb_build_object((select v->>0 from t where k = 'q'), '["a"]'::jsonb, (select v->>1 from t where k = 'q'), '["a"]'::jsonb), gen_random_uuid());
insert into t select 's1', public.my_course_score('c0000000-0000-4000-8000-000000000001');
select pg_temp.expect((select (v->'quizzes'->>'pct')::int = 50 and (v->>'overall_pct')::int = 50 and not (v->>'eligible')::boolean from t where k = 's1'),
  'half right: quiz 50%, overall 50% (only quizzes graded), not eligible');
select public.submit_quiz('c2000000-0000-4000-8000-000000000002',
  jsonb_build_object((select v->>0 from t where k = 'q'), '["a"]'::jsonb, (select v->>1 from t where k = 'q'), '["b"]'::jsonb), gen_random_uuid());
insert into t select 's2', public.my_course_score('c0000000-0000-4000-8000-000000000001');
select pg_temp.expect((select (v->>'eligible')::boolean and (v->>'overall_pct')::int = 100 and (v->>'lessons_done')::int = 2 from t where k = 's2'),
  'best quiz attempt counts: 100%, all lessons done, eligible');
select pg_temp.expect((select v->'certificate' = 'null'::jsonb from t where k = 's2'), 'no certificate yet');

insert into t select 'c1', public.claim_certificate('c0000000-0000-4000-8000-000000000001');
select pg_temp.expect((select (v->>'issued')::boolean and v->>'code' ~ '^AIA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$' from t where k = 'c1'),
  'certificate issued with a well-formed code');
select pg_temp.expect((select public.claim_certificate('c0000000-0000-4000-8000-000000000001')->>'code') = (select v->>'code' from t where k = 'c1')
  and not (public.claim_certificate('c0000000-0000-4000-8000-000000000001')->>'issued')::boolean, 'claiming again returns the same certificate');
select pg_temp.expect((select count(*) from public.my_certificates()) = 1
  and (select recipient_name = 'Meera Learner' and course_title = 'Applied RAG' and score_pct = 100 and course_slug = 'cert-course' from public.my_certificates()),
  'my certificates shows the snapshot');
select pg_temp.expect_error($q$select * from public.certificates$q$, 'no direct certificates access');
select pg_temp.expect_error($q$select public.compute_course_score('c0000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-0000000000c1')$q$,
  'internal score function not callable');
select pg_temp.expect_error($q$insert into public.course_grading (course_id) values ('c0000000-0000-4000-8000-000000000001')$q$, 'learner cannot write grading rules');

-- name change after issue does not change the certificate
update public.profiles set full_name = 'Someone Else' where id = '00000000-0000-0000-0000-0000000000c3';

-- ---------------------------------------------------------------------------
-- Public verification
-- ---------------------------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.expect((select (public.verify_certificate(lower(v->>'code')))->>'recipient_name' = 'Meera Learner' from t where k = 'c1'),
  'anyone can verify (case-insensitive), name is the snapshot');
select pg_temp.expect((select not (public.verify_certificate(v->>'code')->>'revoked')::boolean from t where k = 'c1'), 'shows as valid');
select pg_temp.expect(public.verify_certificate('AIA-AAAA-AAAA-AAAA') is null, 'unknown code: null');
select pg_temp.expect(public.verify_certificate('x'' or 1=1 --') is null, 'malformed code: null');
select pg_temp.expect_error($q$select public.my_course_score('c0000000-0000-4000-8000-000000000001')$q$, 'anon cannot read scores');
select pg_temp.expect_error($q$select public.claim_certificate('c0000000-0000-4000-8000-000000000001')$q$, 'anon cannot claim');

-- ---------------------------------------------------------------------------
-- Editor: grading rules, assignment, exam, scores table
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect_error($q$select public.staff_save_grading('c0000000-0000-4000-8000-000000000001', 50, 50, 10, 70, true, true, true)$q$,
  'weights must add up to 100');
select public.staff_save_grading('c0000000-0000-4000-8000-000000000001', 50, 50, 0, 70, true, false, true);
select pg_temp.expect((select weight_quizzes = 50 and pass_pct = 70 and not require_exams_passed from public.course_grading
  where course_id = 'c0000000-0000-4000-8000-000000000001'), 'grading saved');
insert into public.assignments (id, course_id, title, max_points, status)
  values ('c3000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Build a retriever', 10, 'published');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4');
select public.enroll_free('c0000000-0000-4000-8000-000000000001');
select public.set_lesson_complete('c2000000-0000-4000-8000-000000000001', true);
select public.submit_quiz('c2000000-0000-4000-8000-000000000002',
  jsonb_build_object((select v->>0 from t where k = 'q'), '["a"]'::jsonb, (select v->>1 from t where k = 'q'), '["b"]'::jsonb), gen_random_uuid());
select public.submit_assignment('c3000000-0000-4000-8000-000000000001', 'My work', null);
insert into t select 'n1', public.my_course_score('c0000000-0000-4000-8000-000000000001');
select pg_temp.expect((select (v->>'overall_pct')::int = 50 and (v->'assignments'->>'pct')::int = 0 from t where k = 'n1'),
  'ungraded assignment counts 0: (50*100 + 50*0)/100 = 50');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.grade_submission((select id from public.assignment_submissions where user_id = '00000000-0000-0000-0000-0000000000c4'), 5, 'ok', false);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4');
insert into t select 'n2', public.my_course_score('c0000000-0000-4000-8000-000000000001');
select pg_temp.expect((select (v->>'overall_pct')::int = 75 and (v->>'eligible')::boolean from t where k = 'n2'),
  'graded 5 of 10: (50*100 + 50*50)/100 = 75, eligible at 70');
select pg_temp.expect_error($q$select public.claim_certificate('c0000000-0000-4000-8000-000000000001')$q$, 'claim needs a full name on the profile');

-- A published exam not yet passed blocks the certificate when required.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into public.exams (id, course_id, title) values ('c4000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Final');
select public.staff_save_exam('c4000000-0000-4000-8000-000000000001',
  '[{"prompt":"Q","options":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"correct_option_ids":["a"]}]');
update public.exams set status = 'published' where id = 'c4000000-0000-4000-8000-000000000001';
select public.staff_save_grading('c0000000-0000-4000-8000-000000000001', 20, 30, 50, 60, true, true, true);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4');
insert into t select 'n3', public.my_course_score('c0000000-0000-4000-8000-000000000001');
select pg_temp.expect((select not (v->>'eligible')::boolean and (v->'exams'->>'not_passed')::int = 1 and (v->>'overall_pct')::int = 35 from t where k = 'n3'),
  'untaken exam: not passed, (20*100 + 30*50 + 50*0)/100 = 35');
insert into t select 'x1', public.start_exam('c4000000-0000-4000-8000-000000000001');
select public.submit_exam((select (v->>'attempt_id')::uuid from t where k = 'x1'));  -- handed in blank: fails
select pg_temp.reset_user();
insert into t select 'eq', to_jsonb((select id from public.exam_questions where exam_id = 'c4000000-0000-4000-8000-000000000001'));
-- One attempt is used up; allow a second and pass it.
update public.exams set max_attempts = 2 where id = 'c4000000-0000-4000-8000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4');
insert into t select 'x2', public.start_exam('c4000000-0000-4000-8000-000000000001');
select public.submit_exam((select (v->>'attempt_id')::uuid from t where k = 'x2'),
  jsonb_build_object((select v #>> '{}' from t where k = 'eq'), '["a"]'::jsonb));
insert into t select 'n4', public.my_course_score('c0000000-0000-4000-8000-000000000001');
select pg_temp.expect((select (v->>'eligible')::boolean and (v->'exams'->>'pct')::int = 100 and (v->>'overall_pct')::int = 85 from t where k = 'n4'),
  'passed exam: (20*100 + 30*50 + 50*100)/100 = 85, eligible');

-- scores table
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.staff_course_scores('c0000000-0000-4000-8000-000000000001')) = 2, 'editor sees both learners');
select pg_temp.expect((select certificate_code is not null from public.staff_course_scores('c0000000-0000-4000-8000-000000000001')
  where user_id = '00000000-0000-0000-0000-0000000000c3'), 'editor sees the certificate code');
select pg_temp.expect_error($q$select public.admin_set_certificate_revoked((select certificate_id from public.staff_course_scores('c0000000-0000-4000-8000-000000000001') where certificate_id is not null), true, 'x')$q$,
  'instructor cannot revoke');
insert into t select 'cid', to_jsonb((select certificate_id from public.staff_course_scores('c0000000-0000-4000-8000-000000000001') where certificate_id is not null));

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect_error($q$select * from public.staff_course_scores('c0000000-0000-4000-8000-000000000001')$q$, 'other instructor cannot read scores');
select pg_temp.expect_error($q$select public.staff_save_grading('c0000000-0000-4000-8000-000000000001', 100, 0, 0, 0, false, false, true)$q$,
  'other instructor cannot change grading');
select pg_temp.expect((select count(*) from public.course_grading) = 0, 'other instructor cannot read grading rules');

-- ---------------------------------------------------------------------------
-- Admin: revoke and restore
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
select pg_temp.expect_error($q$select public.admin_set_certificate_revoked((select (v #>> '{}')::uuid from t where k = 'cid'), true, '  ')$q$,
  'revoking needs a reason');
select public.admin_set_certificate_revoked((select (v #>> '{}')::uuid from t where k = 'cid'), true, 'Issued in error');
select pg_temp.as_anon();
select pg_temp.expect((select (public.verify_certificate(v->>'code')->>'revoked')::boolean from t where k = 'c1'), 'verification shows revoked');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.expect_error($q$select public.claim_certificate('c0000000-0000-4000-8000-000000000001')$q$, 'revoked certificate cannot be re-claimed');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
select public.admin_set_certificate_revoked((select (v #>> '{}')::uuid from t where k = 'cid'), false);
select pg_temp.as_anon();
select pg_temp.expect((select not (public.verify_certificate(v->>'code')->>'revoked')::boolean from t where k = 'c1'), 'restored certificate is valid again');

-- ---------------------------------------------------------------------------
-- Privileges and audit
-- ---------------------------------------------------------------------------
select pg_temp.reset_user();
select pg_temp.expect(not has_function_privilege('authenticated', 'public.compute_course_score(uuid, uuid)', 'execute'), 'score internals not callable');
select pg_temp.expect(not has_function_privilege('anon', 'public.claim_certificate(uuid)', 'execute'), 'anon cannot execute claim');
select pg_temp.expect(has_function_privilege('anon', 'public.verify_certificate(text)', 'execute'), 'anon can verify');
select pg_temp.expect((select count(*) from public.audit_log where action in ('certificate.issued', 'certificate.revoked', 'certificate.restored')) = 3,
  'issue, revoke and restore audited');
select pg_temp.expect((select count(*) from public.audit_log where action = 'course.grading_saved') = 2, 'grading changes audited');

-- Regression: the reasons list for someone not enrolled (text[] || text literal).
select pg_temp.reset_user();
select pg_temp.expect((public.compute_course_score('c0000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-0000000000c2')->'reasons') ? 'Enroll in the course',
  'not enrolled: reason says enroll');

rollback;
\echo 'CERTIFICATE TESTS PASSED'
