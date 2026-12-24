-- Agent team step R4, group W2: grading assistant, assessment designer, curriculum reviewer, instructor success,
-- admissions advisor. Scanners, hand-offs, the superadmin's approvals and their effects, access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'w2-owner@test.in', '{"full_name":"Owner Admin"}'),
  ('00000000-0000-0000-0000-0000000000a2', 'w2-newteacher@test.in', '{"full_name":"Nina New"}'),
  ('00000000-0000-0000-0000-0000000000a3', 'w2-teacher@test.in', '{"full_name":"Tara Teacher"}'),
  ('00000000-0000-0000-0000-0000000000a4', 'w2-student@test.in', '{"full_name":"Sam Student"}'),
  ('00000000-0000-0000-0000-0000000000a5', 'w2-signup-bio@test.in', '{"full_name":"Bina Bio"}'),
  ('00000000-0000-0000-0000-0000000000a6', 'w2-signup-plain@test.in', '{"full_name":"Pat Plain"}'),
  ('00000000-0000-0000-0000-0000000000a7', 'w2-signup-banned@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000a8', 'w2-signup-now@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000a9', 'w2-other-teacher@test.in', '{}');
insert into public.user_roles (user_id, role, granted_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin', now()),
  ('00000000-0000-0000-0000-0000000000a2', 'instructor', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000a3', 'instructor', now() - interval '10 days'),
  ('00000000-0000-0000-0000-0000000000a9', 'instructor', now() - interval '30 days');
update public.profiles set created_at = now() - interval '2 hours'
 where id in ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-0000000000a6', '00000000-0000-0000-0000-0000000000a7');
update public.profiles set headline = 'Data analyst moving into ML', bio = 'I use Python and SQL every day and want to build RAG apps at work.'
 where id = '00000000-0000-0000-0000-0000000000a5';
update public.profiles set is_suspended = true, suspended_at = now() where id = '00000000-0000-0000-0000-0000000000a7';

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_worker() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role content_service';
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
create or replace function pg_temp.brief(_title text) returns jsonb language sql as $$
  select jsonb_build_object('owner_brief', jsonb_build_object('title', _title, 'summary', 'A test brief for the superadmin.', 'risk', 'low'),
                            'sections', '[]'::jsonb, 'to', 'Someone');
$$;

update ops.settings set superadmin_id = null;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.ops_admin_claim_superadmin();
select pg_temp.reset_user();

-- Agents, task types, scanners -------------------------------------------------------------------------------------
select pg_temp.expect((select count(*) = 5 from ops.agents
                        where key in ('grading-assistant', 'assessment-designer', 'curriculum-reviewer', 'instructor-success', 'admissions-advisor')
                          and built and not enabled), 'the five agents are built and start switched off');
select pg_temp.expect((select route = 'hub-private' from ops.agents where key = 'admissions-advisor'),
  'the admissions advisor uses the private route (bios are people''s own words)');
select pg_temp.expect((select count(*) = 4 from ops.task_types
                        where key in ('grading.share', 'assessment.save', 'instructor.send', 'admissions.send')
                          and outward and agent is null and effect is not null and to_regprocedure('ops.' || effect || '(bigint,jsonb)') is not null),
  'the four outward types each name an effect that exists');
select pg_temp.expect((select memory_read = '{course:@course}' and memory_write = '{course:@course}' and handoffs = '{owner.report}'
                         from ops.task_types where key = 'curriculum.review'), 'the curriculum review reads and writes course memory and reports');
select pg_temp.expect((select count(*) = 5 from ops.scanners s
                        where s.key in ('grading-submissions', 'assessment-gaps', 'curriculum-drafts', 'instructor-readiness', 'admissions-signups')
                          and to_regprocedure('ops.' || s.fn || '()') is not null), 'five scanners are registered');
select pg_temp.expect((select every_minutes from ops.scanners where key = 'grading-submissions') = 30
                      and (select every_minutes from ops.scanners where key = 'assessment-gaps') = 1440
                      and (select every_minutes from ops.scanners where key = 'curriculum-drafts') = 60
                      and (select every_minutes from ops.scanners where key = 'instructor-readiness') = 1440
                      and (select every_minutes from ops.scanners where key = 'admissions-signups') = 60, 'scanner schedules');

-- The academy's data ------------------------------------------------------------------------------------------------
-- D: Tara's draft course (2 modules, 3 lessons, one without content, 2 outcomes, a short description).
insert into public.courses (id, slug, title, description, level, outcomes, instructor_id, status) values
  ('d0000000-0000-4000-8000-0000000000d1', 'w2-draft', 'Draft RAG basics', 'Short.', 'beginner', '{Embed text,Retrieve chunks}',
   '00000000-0000-0000-0000-0000000000a3', 'draft');
insert into public.course_modules (id, course_id, position, title) values
  ('d1000000-0000-4000-8000-0000000000d1', 'd0000000-0000-4000-8000-0000000000d1', 1, 'Embeddings'),
  ('d1000000-0000-4000-8000-0000000000d2', 'd0000000-0000-4000-8000-0000000000d1', 2, 'Retrieval');
insert into public.lessons (id, course_id, module_id, position, slug, title, kind) values
  ('d2000000-0000-4000-8000-0000000000d1', 'd0000000-0000-4000-8000-0000000000d1', 'd1000000-0000-4000-8000-0000000000d1', 1, 'what', 'What embeddings are', 'article'),
  ('d2000000-0000-4000-8000-0000000000d2', 'd0000000-0000-4000-8000-0000000000d1', 'd1000000-0000-4000-8000-0000000000d1', 2, 'how', 'Making embeddings', 'video'),
  ('d2000000-0000-4000-8000-0000000000d3', 'd0000000-0000-4000-8000-0000000000d1', 'd1000000-0000-4000-8000-0000000000d2', 1, 'search', 'Vector search', 'article');
insert into public.lesson_content (lesson_id, body_md) values
  ('d2000000-0000-4000-8000-0000000000d1', 'Embeddings turn text into vectors.'),
  ('d2000000-0000-4000-8000-0000000000d3', 'Vector search finds the nearest chunks.');

-- P: a published course with no exam, an article and an empty quiz, a published assignment.
insert into public.courses (id, slug, title, level, outcomes, instructor_id, status, published_at) values
  ('e0000000-0000-4000-8000-0000000000e1', 'w2-published', 'Published prompting', 'beginner', '{Write prompts,Test prompts,Fix prompts}',
   '00000000-0000-0000-0000-0000000000a3', 'published', now());
insert into public.course_modules (id, course_id, position, title) values
  ('e1000000-0000-4000-8000-0000000000e1', 'e0000000-0000-4000-8000-0000000000e1', 1, 'Prompts');
insert into public.lessons (id, course_id, module_id, position, slug, title, kind) values
  ('e2000000-0000-4000-8000-0000000000e1', 'e0000000-0000-4000-8000-0000000000e1', 'e1000000-0000-4000-8000-0000000000e1', 1, 'intro', 'Prompt basics', 'article'),
  ('e2000000-0000-4000-8000-0000000000e2', 'e0000000-0000-4000-8000-0000000000e1', 'e1000000-0000-4000-8000-0000000000e1', 2, 'check', 'Check yourself', 'quiz');
insert into public.lesson_content (lesson_id, body_md) values
  ('e2000000-0000-4000-8000-0000000000e1', 'A prompt says who the model is, what to do and what a good answer looks like.');
insert into public.assignments (id, course_id, title, instructions_md, max_points, status) values
  ('e3000000-0000-4000-8000-0000000000e1', 'e0000000-0000-4000-8000-0000000000e1', 'Write a prompt', 'Write a prompt that summarises a news story.', 50, 'published');
insert into public.enrollments (user_id, course_id, source) values ('00000000-0000-0000-0000-0000000000a4', 'e0000000-0000-4000-8000-0000000000e1', 'free');
insert into public.assignment_submissions (id, assignment_id, course_id, user_id, body_text) values
  ('e4000000-0000-4000-8000-0000000000e1', 'e3000000-0000-4000-8000-0000000000e1', 'e0000000-0000-4000-8000-0000000000e1',
   '00000000-0000-0000-0000-0000000000a4', 'You are a news editor. Summarise the story in three sentences for a busy reader.');

-- Scanners ----------------------------------------------------------------------------------------------------------
select pg_temp.expect(not (ops.scan_run(true) ?| array['grading-submissions', 'assessment-gaps', 'curriculum-drafts', 'instructor-readiness', 'admissions-signups']),
  'nothing scans while the agents are off');
update ops.agents set enabled = true
 where key in ('grading-assistant', 'assessment-designer', 'curriculum-reviewer', 'instructor-success', 'admissions-advisor');
create temp table scan1 as select ops.scan_run(true) as out;
select pg_temp.expect((select (out ->> 'grading-submissions')::int = 1 and (out ->> 'assessment-gaps')::int >= 2
                          and (out ->> 'curriculum-drafts')::int >= 1 and (out ->> 'instructor-readiness')::int = 2
                          and (out ->> 'admissions-signups')::int = 2 from scan1), 'the scanners create tasks for new work');
select pg_temp.expect(exists (select 1 from ops.tasks where idem_key = 'grading:e4000000-0000-4000-8000-0000000000e1:1' and type = 'grading.draft' and state = 'queued'),
  'a submitted assignment becomes a grading draft task');
select pg_temp.expect(exists (select 1 from ops.tasks where idem_key = 'assess:exam:e0000000-0000-4000-8000-0000000000e1' and type = 'assessment.exam'),
  'a published course with no exam gets an exam task');
select pg_temp.expect(exists (select 1 from ops.tasks where idem_key = 'assess:quiz:e2000000-0000-4000-8000-0000000000e2' and type = 'assessment.quiz'),
  'an empty published quiz gets a quiz task');
select pg_temp.expect(not exists (select 1 from ops.tasks where idem_key like 'assess:%d0000000-0000-4000-8000-0000000000d1'),
  'draft courses get no assessment tasks');
select pg_temp.expect(exists (select 1 from ops.tasks where idem_key like 'curriculum:d0000000-0000-4000-8000-0000000000d1:%' and type = 'curriculum.review'),
  'a draft course with 3 lessons gets a curriculum review');
select pg_temp.expect(exists (select 1 from ops.tasks where type = 'instructor.check'
                                and idem_key = 'instructor:d0000000-0000-4000-8000-0000000000d1:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')),
  'an instructor''s draft course gets a readiness checklist, keyed by its IST day');
select pg_temp.expect(exists (select 1 from ops.tasks where idem_key = 'instructor-onboard:00000000-0000-0000-0000-0000000000a2'),
  'a new instructor with no course gets an onboarding checklist');
select pg_temp.expect(not exists (select 1 from ops.tasks where idem_key in ('instructor-onboard:00000000-0000-0000-0000-0000000000a9',
                                                                            'instructor-onboard:00000000-0000-0000-0000-0000000000a3')),
  'instructors from before this week, or with a course, get none');
select pg_temp.expect((select array_agg(input ->> 'user_id' order by input ->> 'user_id') = '{00000000-0000-0000-0000-0000000000a5,00000000-0000-0000-0000-0000000000a6}'
                         from ops.tasks where type = 'admissions.suggest'),
  'only new sign-ups (1 hour to 3 days, not suspended, no course, no staff role) get a suggestion');
select ops.scan_run(true);
select pg_temp.expect((select count(*) = 0 from ops.scanners where key in ('grading-submissions', 'assessment-gaps', 'curriculum-drafts', 'instructor-readiness', 'admissions-signups')
                          and (last_created <> 0 or last_error is not null)), 'a second scan creates nothing new and has no errors');

-- What the handlers get (no database access, so everything is in the input; never an email address).
select pg_temp.expect(not exists (select 1 from ops.tasks where type in ('grading.draft', 'assessment.exam', 'assessment.quiz', 'curriculum.review',
                                                                         'instructor.check', 'admissions.suggest') and input::text like '%@test.in%'),
  'no task input carries an email address');
select pg_temp.expect((select input ->> 'body_text' like 'You are a news editor%' and (input ->> 'max_points')::int = 50
                          and input ->> 'instructor_id' = '00000000-0000-0000-0000-0000000000a3' and input ->> 'instructor_name' = 'Tara Teacher'
                          and input ->> 'assignment_title' = 'Write a prompt' and (input ->> 'is_late')::boolean = false
                         from ops.tasks where type = 'grading.draft'), 'the grading task carries the assignment and the answer');
select pg_temp.expect((select jsonb_array_length(input -> 'lessons') = 2 and input #>> '{lessons,0,text}' like 'A prompt says%'
                          and jsonb_array_length(input -> 'outcomes') = 3
                         from ops.tasks where idem_key = 'assess:exam:e0000000-0000-4000-8000-0000000000e1'), 'the exam task carries the lessons');
select pg_temp.expect((select input ->> 'lesson_title' = 'Check yourself' and input ->> 'module_title' = 'Prompts'
                          and jsonb_array_length(input -> 'module_lessons') = 1
                         from ops.tasks where idem_key = 'assess:quiz:e2000000-0000-4000-8000-0000000000e2'), 'the quiz task carries its module');
select pg_temp.expect((select (input #>> '{outline,lesson_total}')::int = 3 and (input #>> '{outline,lessons_empty}')::int = 1
                          and (input #>> '{outline,module_count}')::int = 2 and (input #>> '{outline,outcome_count}')::int = 2
                          and input #>> '{outline,modules,1,lesson_count}' = '1' and input ->> 'course_updated_at' like '____-__-__T%Z'
                         from ops.tasks where type = 'curriculum.review' and input ->> 'course_id' = 'd0000000-0000-4000-8000-0000000000d1'),
  'the review task carries the outline facts');
select pg_temp.expect((select input ->> 'bio' like 'I use Python%' and input ->> 'first_name' = 'Bina'
                          and exists (select 1 from jsonb_array_elements(input #> '{catalog,courses}') c where c ->> 'slug' = 'w2-published')
                          and not exists (select 1 from jsonb_array_elements(input #> '{catalog,courses}') c where c ->> 'slug' = 'w2-draft')
                         from ops.tasks where type = 'admissions.suggest' and input ->> 'user_id' = '00000000-0000-0000-0000-0000000000a5'),
  'the admissions task carries the profile and the published catalog only');

-- 1. Grading assistant ------------------------------------------------------------------------------------------------
select pg_temp.as_worker();
create temp table g1 as select * from ops.task_claim('grading-assistant', 5);
select ops.task_finish(id, '{"points":40,"_meta":{"prompt":"grading-draft@1"}}', jsonb_build_array(jsonb_build_object('type', 'grading.share', 'input',
    input || pg_temp.brief('Grading suggestion: Write a prompt')
          || '{"draft":"You set a clear role and length. Next time say who the reader is.","draft_label":"Feedback for the learner","points":40}')))
  from g1;
select pg_temp.reset_user();
select id as share_id from ops.tasks where type = 'grading.share' \gset
select pg_temp.expect((select state = 'awaiting_owner' from ops.tasks where id = :share_id), 'the suggestion waits for the superadmin');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect(public.ops_owner_decide(:share_id, 'approve', null,
  '{"draft":"You set a clear role and length. Next time, say who the reader is and what they need."}') = 'approved', 'the superadmin approves edited feedback');
select pg_temp.reset_user();
select pg_temp.expect((select points = 40 and revision = 1 and feedback like '%what they need.' and task_id = :share_id
                         from ops.grading_suggestions where submission_id = 'e4000000-0000-4000-8000-0000000000e1'), 'the suggestion is saved');
select pg_temp.expect((select status = 'submitted' and feedback is null and points is null and graded_by is null
                         from public.assignment_submissions where id = 'e4000000-0000-4000-8000-0000000000e1'), 'the submission itself is not changed');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.expect((select feedback like 'You set%' and points = 40 from public.grading_suggestion('e4000000-0000-4000-8000-0000000000e1')),
  'the course''s instructor sees the suggestion');
select pg_temp.expect_error($q$select * from ops.grading_suggestions$q$, 'nobody reads the table directly');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a9');
select pg_temp.expect_error($q$select * from public.grading_suggestion('e4000000-0000-4000-8000-0000000000e1')$q$, 'another instructor cannot');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select pg_temp.expect_error($q$select * from public.grading_suggestion('e4000000-0000-4000-8000-0000000000e1')$q$, 'the learner cannot');
select pg_temp.reset_user();
-- A resubmission hides the old suggestion and makes a new task; a draft that the instructor overtook can't be approved.
update public.assignment_submissions set revision = 2, status = 'submitted', submitted_at = now() + interval '1 minute'
 where id = 'e4000000-0000-4000-8000-0000000000e1';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.expect((select count(*) = 0 from public.grading_suggestion('e4000000-0000-4000-8000-0000000000e1')),
  'a suggestion for an older revision is not shown');
select pg_temp.reset_user();
select pg_temp.expect(ops.scan_grading() = 1, 'the resubmission gets a new grading task');
select pg_temp.as_worker();
select ops.task_finish(id, '{}', jsonb_build_array(jsonb_build_object('type', 'grading.share', 'input',
    input || pg_temp.brief('Second suggestion') || '{"draft":"Better: the reader is named now.","points":45}')))
  from ops.task_claim('grading-assistant', 5);
select pg_temp.reset_user();
select id as share2_id from ops.tasks where type = 'grading.share' and state = 'awaiting_owner' \gset
update public.assignment_submissions set status = 'graded', points = 44, graded_at = now() where id = 'e4000000-0000-4000-8000-0000000000e1';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error(format($q$select public.ops_owner_decide(%s, 'approve')$q$, :share2_id),
  'a suggestion for a submission graded meanwhile cannot be approved');
select pg_temp.expect(public.ops_owner_decide(:share2_id, 'send_back', 'Mention the summary length.') = 'sent_back',
  'the superadmin can send a suggestion back with a note');
select pg_temp.reset_user();
select pg_temp.expect((select input ->> 'owner_note' = 'Mention the summary length.' and input ->> 'draft' like 'Better:%'
                          and input ? 'submission_id' and state = 'queued'
                         from ops.tasks where type = 'grading.draft' and parent_id = :share2_id), 'a redraft carries the note and the old draft');

-- 2. Assessment designer --------------------------------------------------------------------------------------------
create temp table qs as select '[
  {"prompt":"What does a prompt''s role line do?","multi":false,"options":[{"id":"a","text":"Says who the model is"},{"id":"b","text":"Sets the price"}],
   "correct_option_ids":["a"],"explanation":"The role line says who the model is."},
  {"prompt":"Which belong in a good prompt? Choose all that apply.","multi":true,"options":[{"id":"a","text":"The task"},{"id":"b","text":"An example answer"},{"id":"c","text":"A password"}],
   "correct_option_ids":["a","b"],"explanation":"The task and an example help; secrets never belong."}]'::jsonb as q;
grant select on qs to content_service;
select pg_temp.as_worker();
select ops.task_finish(id, '{"kind":"exam","questions":2}', jsonb_build_array(jsonb_build_object('type', 'assessment.save', 'input',
    jsonb_build_object('kind', 'exam', 'course_id', input ->> 'course_id', 'questions', (select q from qs)) || pg_temp.brief('Draft final exam'))))
  from ops.task_claim('assessment-designer', 50) where type = 'assessment.exam' and input ->> 'course_id' = 'e0000000-0000-4000-8000-0000000000e1';
select pg_temp.reset_user();
select id as quiz_task from ops.tasks where type = 'assessment.quiz' and input ->> 'lesson_id' = 'e2000000-0000-4000-8000-0000000000e2' \gset
select pg_temp.as_worker();
select ops.task_finish(:quiz_task, '{"kind":"quiz","questions":2}', jsonb_build_array(jsonb_build_object('type', 'assessment.save', 'input',
    jsonb_build_object('kind', 'quiz', 'course_id', 'e0000000-0000-4000-8000-0000000000e1', 'lesson_id', 'e2000000-0000-4000-8000-0000000000e2',
                       'questions', (select q from qs)) || pg_temp.brief('Quiz questions'))));
select pg_temp.reset_user();
select id as exam_save from ops.tasks where type = 'assessment.save' and input ->> 'kind' = 'exam' \gset
select id as quiz_save from ops.tasks where type = 'assessment.save' and input ->> 'kind' = 'quiz' \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect(public.ops_owner_decide(:exam_save, 'approve') = 'approved', 'the superadmin approves the exam draft');
select pg_temp.expect(public.ops_owner_decide(:quiz_save, 'approve') = 'approved', 'the superadmin approves the quiz questions');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 and min(status::text) = 'draft' and min(title) = 'Published prompting: final exam'
                          and bool_and(created_by = '00000000-0000-0000-0000-0000000000a1') and min(duration_minutes) = 10 and min(pass_pct) = 60
                         from public.exams where course_id = 'e0000000-0000-4000-8000-0000000000e1'), 'the exam is saved as a draft, never published');
select pg_temp.expect((select count(*) = 2 and bool_or(multi) and bool_or(correct_option_ids = '{a,b}')
                         from public.exam_questions q join public.exams e on e.id = q.exam_id
                        where e.course_id = 'e0000000-0000-4000-8000-0000000000e1'), 'with its questions');
select pg_temp.expect((select count(*) = 2 from public.quiz_questions where lesson_id = 'e2000000-0000-4000-8000-0000000000e2'),
  'the empty quiz gets its questions');
-- A second set for the same quiz is refused now that it has questions.
select ops.task_create('assessment.save', jsonb_build_object('kind', 'quiz', 'course_id', 'e0000000-0000-4000-8000-0000000000e1',
  'lesson_id', 'e2000000-0000-4000-8000-0000000000e2', 'questions', (select q from qs)) || pg_temp.brief('Quiz again'), null, 'test:quiz-again') as quiz_again \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error(format($q$select public.ops_owner_decide(%s, 'approve')$q$, :quiz_again),
  'questions are only added to a quiz that still has none');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 from public.quiz_questions where lesson_id = 'e2000000-0000-4000-8000-0000000000e2'),
  'the quiz keeps its questions');
select pg_temp.expect(ops.scan_assessment() = 0, 'a course with an exam and a quiz with questions get no new tasks');

-- 3. Curriculum reviewer --------------------------------------------------------------------------------------------
select id as review_task, input ->> 'course_updated_at' as review_stamp from ops.tasks
 where type = 'curriculum.review' and input ->> 'course_id' = 'd0000000-0000-4000-8000-0000000000d1' \gset
select pg_temp.as_worker();
create temp table r1 as select * from ops.task_claim('curriculum-reviewer', 50);
select pg_temp.expect_error(format($q$select ops.task_finish(%s, '{}', '[]', '[{"scope":"course:e0000000-0000-4000-8000-0000000000e1","key":"review","value":{}}]')$q$, :review_task),
  'the reviewer may write only the reviewed course''s memory');
select ops.task_finish(:review_task, '{"passed":false}',
  jsonb_build_array(jsonb_build_object('type', 'owner.report', 'input', pg_temp.brief('Curriculum review: Draft RAG basics'))),
  jsonb_build_array(jsonb_build_object('scope', 'course:d0000000-0000-4000-8000-0000000000d1', 'key', 'review',
    'value', jsonb_build_object('course_updated_at', :'review_stamp', 'passed', false, 'findings', '["Write 3 to 8 learning outcomes"]'::jsonb))));
select pg_temp.reset_user();
select pg_temp.expect((select value ->> 'course_updated_at' = :'review_stamp' and source_task = :review_task
                         from ops.memory where scope = 'course:d0000000-0000-4000-8000-0000000000d1' and key = 'review'), 'the review is kept in the course''s memory');
select pg_temp.expect(exists (select 1 from ops.tasks where type = 'owner.report' and parent_id = :review_task and state = 'awaiting_owner'),
  'the review reaches the superadmin as a report');
select pg_temp.expect(ops.scan_curriculum() = 0, 'an unchanged course is not reviewed again');
insert into public.lessons (id, course_id, module_id, position, slug, title, kind, created_at) values
  ('d2000000-0000-4000-8000-0000000000d4', 'd0000000-0000-4000-8000-0000000000d1', 'd1000000-0000-4000-8000-0000000000d2', 2, 'rank', 'Ranking', 'article',
   now() + interval '5 minutes');
select pg_temp.expect(ops.scan_curriculum() = 1, 'a changed course is reviewed again');

-- 4. Instructor success ---------------------------------------------------------------------------------------------
select pg_temp.as_worker();
select ops.task_finish(id, '{}', jsonb_build_array(jsonb_build_object('type', 'instructor.send', 'input',
    input || pg_temp.brief('Checklist') || jsonb_build_object(
      'items', case when input ->> 'kind' = 'course' then '["Done: Add content to every lesson","To do: Write 3 to 8 learning outcomes"]'::jsonb
                    else '["To do: Create your first course"]'::jsonb end,
      'draft', 'Thanks for building with us.'))))
  from ops.task_claim('instructor-success', 50);
select pg_temp.reset_user();
select id as course_send from ops.tasks where type = 'instructor.send' and input ->> 'kind' = 'course' \gset
select id as onboard_send from ops.tasks where type = 'instructor.send' and input ->> 'kind' = 'onboarding' \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect(public.ops_owner_decide(:course_send, 'approve', null, '{"draft":"Your RAG course is coming along well."}') = 'approved',
  'the superadmin approves the course checklist');
select pg_temp.expect(public.ops_owner_decide(:onboard_send, 'send_back', 'Make it warmer.') = 'sent_back', 'and sends the onboarding one back');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'instructor_checklist' and recipient = 'w2-teacher@test.in'
                          and payload ->> 'note' = 'Your RAG course is coming along well.' and payload ->> 'courseTitle' = 'Draft RAG basics'
                          and payload ->> 'fullName' = 'Tara Teacher' and jsonb_array_length(payload -> 'items') = 2),
  'one email with the checklist goes to the instructor');
select pg_temp.expect((select input ->> 'kind' = 'onboarding' and input ->> 'owner_note' = 'Make it warmer.' and state = 'queued'
                         from ops.tasks where type = 'instructor.check' and parent_id = :onboard_send), 'the sent-back checklist is redrafted');
select pg_temp.expect(not exists (select 1 from notify.outbox where template = 'instructor_checklist' and recipient = 'w2-newteacher@test.in'),
  'nothing is emailed for a checklist that was sent back');

-- 5. Admissions advisor ---------------------------------------------------------------------------------------------
select pg_temp.as_worker();
select ops.task_finish(id, '{}', jsonb_build_array(jsonb_build_object('type', 'admissions.send', 'input',
    jsonb_build_object('user_id', input ->> 'user_id', 'draft', 'You work with Python and SQL, so this course is a quick start.',
      'courses', case when input ->> 'user_id' = '00000000-0000-0000-0000-0000000000a5'
                      then '[{"id":"e0000000-0000-4000-8000-0000000000e1","title":"Old title","slug":"evil-slug"}]'::jsonb
                      else '[{"id":"d0000000-0000-4000-8000-0000000000d1","title":"Draft","slug":"w2-draft"}]'::jsonb end)
      || pg_temp.brief('Course suggestion'))))
  from ops.task_claim('admissions-advisor', 50);
select pg_temp.reset_user();
select id as adm_bio from ops.tasks where type = 'admissions.send' and input ->> 'user_id' = '00000000-0000-0000-0000-0000000000a5' \gset
select id as adm_plain from ops.tasks where type = 'admissions.send' and input ->> 'user_id' = '00000000-0000-0000-0000-0000000000a6' \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect(public.ops_owner_decide(:adm_bio, 'approve') = 'approved', 'the superadmin approves a suggestion');
select pg_temp.expect_error(format($q$select public.ops_owner_decide(%s, 'approve')$q$, :adm_plain),
  'a suggestion of courses that are not published cannot be sent');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'admissions_suggestion' and recipient = 'w2-signup-bio@test.in'
                          and payload #>> '{courses,0,slug}' = 'w2-published' and payload #>> '{courses,0,title}' = 'Published prompting'
                          and payload ->> 'note' like 'You work with Python%' and not (payload ? 'price')),
  'the email names the course as the catalog has it (title and slug from the database), with no price');
select pg_temp.expect((select state = 'awaiting_owner' from ops.tasks where id = :adm_plain), 'a refused approval changes nothing');

-- Access -------------------------------------------------------------------------------------------------------------
select pg_temp.expect(not has_function_privilege('authenticated', 'ops.scan_grading()', 'execute')
                      and not has_function_privilege('authenticated', 'ops.effect_admissions_send(bigint, jsonb)', 'execute')
                      and not has_function_privilege('content_service', 'ops.effect_grading_share(bigint, jsonb)', 'execute'),
  'people and the worker cannot run scanners or effects');
select pg_temp.expect(has_function_privilege('authenticated', 'public.grading_suggestion(uuid)', 'execute')
                      and not has_function_privilege('anon', 'public.grading_suggestion(uuid)', 'execute'),
  'signed-in people (checked inside) can ask for a suggestion; visitors cannot');
select pg_temp.expect(ops.audit_run() = 0, 'the Auditor finds nothing wrong');

\echo R4 ACADEMICS TESTS PASSED
rollback;
