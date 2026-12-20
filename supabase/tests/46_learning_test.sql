-- Agent team stage S4 (learning team): drafts and accepting them, tutor questions and answers, reminders, inbox, access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a4a1', 'learn-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-00000000a4a2', 'learn-student@test.in', '{"full_name": "Asha Rao"}'),
  ('00000000-0000-0000-0000-00000000a4a3', 'learn-other@test.in', '{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000a4a1', 'admin');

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

-- A small published course: one article lesson with text, one empty article, one quiz.
insert into public.courses (id, slug, title, status, outcomes) values
  ('a4000000-0000-4000-8000-000000000001', 'learn-test-course', 'RAG basics', 'published', '{Build a retriever}');
insert into public.course_modules (id, course_id, position, title) values
  ('a4100000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 1, 'Retrieval');
insert into public.lessons (id, course_id, module_id, position, slug, title, kind) values
  ('a4200000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'a4100000-0000-4000-8000-000000000001', 1, 'chunking', 'Chunking documents', 'article'),
  ('a4200000-0000-4000-8000-000000000002', 'a4000000-0000-4000-8000-000000000001', 'a4100000-0000-4000-8000-000000000001', 2, 'embeddings', 'Embeddings', 'article'),
  ('a4200000-0000-4000-8000-000000000003', 'a4000000-0000-4000-8000-000000000001', 'a4100000-0000-4000-8000-000000000001', 3, 'check', 'Check yourself', 'quiz');
insert into public.lesson_content (lesson_id, body_md) values
  ('a4200000-0000-4000-8000-000000000001', 'Split documents into chunks of about 500 tokens with some overlap so retrieval keeps context.');
insert into public.enrollments (user_id, course_id, source) values
  ('00000000-0000-0000-0000-00000000a4a2', 'a4000000-0000-4000-8000-000000000001', 'free');

select pg_temp.expect((select not tutor_enabled and not tutor_auto_answer and not nudge_inactive and not nudge_certificate
                         from learn.settings), 'the learning team starts switched off');

-- Course assistant: request, write, accept.
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
select pg_temp.expect((select count(*) = 3 from public.learn_admin_lessons() where course_id = 'a4000000-0000-4000-8000-000000000001'),
  'admin sees the course lessons');
create temp table d as select
  public.learn_admin_request_draft('a4200000-0000-4000-8000-000000000002', 'notes', 'Explain cosine similarity simply') as notes_id,
  public.learn_admin_request_draft('a4200000-0000-4000-8000-000000000003', 'quiz', null) as quiz_id;
grant select on d to content_service, authenticated;
select pg_temp.expect_error($q$select public.learn_admin_request_draft('a4200000-0000-4000-8000-000000000002', 'notes', null)$q$,
  'only one open draft per lesson');
select pg_temp.expect_error($q$select public.learn_admin_request_draft('a4200000-0000-4000-8000-000000000001', 'quiz', null)$q$,
  'quiz questions only for quiz lessons');
select pg_temp.expect_error($q$select public.learn_admin_request_draft('a4200000-0000-4000-8000-000000000003', 'notes', null)$q$,
  'no notes for a quiz lesson');
select pg_temp.reset_user();

select pg_temp.as_worker();
select pg_temp.expect(learn.pending_work() = 2, 'two drafts wait for the assistant');
create temp table c as select * from learn.draft_claim(5);
select pg_temp.expect((select count(*) = 2 from c), 'worker claims both drafts');
select pg_temp.expect((select module_text like 'Split documents%' and course_title = 'RAG basics' and 'Embeddings' = any (module_lessons)
                         from c where kind = 'notes'), 'the assistant gets the module''s other lesson text and titles');
select learn.draft_save((select notes_id from d), '## Embeddings' || chr(10) || 'Vectors that capture meaning.', null, 'llama3.2:3b');
select learn.draft_save((select quiz_id from d), null,
  '[{"prompt": "Why overlap chunks?", "options": [{"id": "a", "text": "Keep context"}, {"id": "b", "text": "Save space"}], "correct": ["a"], "explanation": "Overlap keeps context."}]'::jsonb,
  'llama3.2:3b');
select pg_temp.expect_error($q$select * from learn.drafts$q$, 'worker cannot read drafts directly');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
select pg_temp.expect((select count(*) = 2 from public.learn_admin_drafts('review')), 'both drafts wait for review');
select pg_temp.expect((select count = 2 and href = '/admin/learning' from public.ops_admin_inbox() where key = 'course-drafts'),
  'drafts show in the inbox');
select public.learn_admin_draft_decide((select notes_id from d), 'accept', null);
select public.learn_admin_draft_decide((select quiz_id from d), 'accept', null);
select pg_temp.expect_error(format('select public.learn_admin_draft_decide(%L, %L, null)', (select notes_id from d), 'accept'),
  'an accepted draft cannot be decided again');
select pg_temp.reset_user();
select pg_temp.expect((select body_md like '## Embeddings%' from public.lesson_content where lesson_id = 'a4200000-0000-4000-8000-000000000002'),
  'accepted notes become the lesson text');
select pg_temp.expect((select count(*) = 1 and bool_and(correct_option_ids = '{a}' and not multi) from public.quiz_questions
                        where lesson_id = 'a4200000-0000-4000-8000-000000000003'), 'accepted quiz questions are added to the quiz');

-- Notes that replace existing text keep the old text with the draft.
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
create temp table d3 as select public.learn_admin_request_draft('a4200000-0000-4000-8000-000000000002', 'notes', null) as id;
grant select on d3 to content_service;
select pg_temp.reset_user();
select pg_temp.as_worker();
select count(*) from learn.draft_claim(1);
select learn.draft_save((select id from d3), '## Embeddings, take two', null, 'llama3.2:3b');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
select public.learn_admin_draft_decide((select id from d3), 'redo', 'Add an example');
select pg_temp.expect_error(format('select public.learn_admin_draft_decide(%L, %L, null)', (select id from d3), 'accept'),
  'a draft sent back cannot be accepted until rewritten');
select pg_temp.reset_user();
select pg_temp.as_worker();
select pg_temp.expect((select redo_note = 'Add an example' and previous_body = '## Embeddings, take two' from learn.draft_claim(1)),
  'the redo carries the note and the earlier draft');
select learn.draft_save((select id from d3), '## Embeddings, take three', null, 'llama3.2:3b');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
select public.learn_admin_draft_decide((select id from d3), 'accept', null);
select pg_temp.reset_user();
select pg_temp.expect((select replaced_md like '## Embeddings%Vectors%' from learn.drafts where id = (select id from d3)),
  'the replaced lesson text is kept with the draft');

-- A failing draft goes back to the queue, then stops after 3 tries.
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
create temp table d2 as select public.learn_admin_request_draft('a4200000-0000-4000-8000-000000000001', 'notes', null) as id;
grant select on d2 to content_service;
select pg_temp.reset_user();
select pg_temp.as_worker();
select learn.draft_claim(1);
select pg_temp.expect(learn.draft_failed((select id from d2), 'model timed out') = 'queued', 'first failure tries again');
select learn.draft_claim(1);
select learn.draft_failed((select id from d2), 'model timed out');
select learn.draft_claim(1);
select pg_temp.expect(learn.draft_failed((select id from d2), 'model timed out') = 'failed', 'third failure stops the draft');
select pg_temp.reset_user();

-- Tutor: off by default.
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a2');
select pg_temp.expect(not public.learn_tutor_enabled(), 'learners see the tutor is off');
select pg_temp.expect_error($q$select public.learn_ask('a4200000-0000-4000-8000-000000000001', 'How big should a chunk be?')$q$,
  'nobody can ask while the tutor is off');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
select public.learn_admin_save_settings(true, false, false, false);
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a3');
select pg_temp.expect_error($q$select public.learn_ask('a4200000-0000-4000-8000-000000000001', 'How big should a chunk be?')$q$,
  'a learner who is not enrolled cannot ask');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a2');
create temp table q as select public.learn_ask('a4200000-0000-4000-8000-000000000001', '  How big should a chunk be?  ') as id;
grant select on q to content_service, authenticated;
select pg_temp.expect_error($q$select public.learn_ask('a4200000-0000-4000-8000-000000000001', 'Hi')$q$, 'too short a question is refused');
select pg_temp.expect((select status = 'waiting' and answer is null from public.learn_my_questions('a4200000-0000-4000-8000-000000000001')),
  'the learner sees the question waiting');
select pg_temp.reset_user();

select pg_temp.as_worker();
create temp table qc as select * from learn.question_claim(5);
select pg_temp.expect((select question = 'How big should a chunk be?' and jsonb_array_length(context) >= 1
                          and context -> 0 ->> 'title' = 'Chunking documents' from qc), 'the tutor gets the asked lesson''s text first');
select pg_temp.expect(learn.question_save((select id from q), 'About 500 tokens with some overlap.', true,
  array['a4200000-0000-4000-8000-000000000001'::uuid]) = 'review', 'with auto-answer off, even a confident answer waits');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a2');
select pg_temp.expect((select status = 'waiting' and answer is null from public.learn_my_questions('a4200000-0000-4000-8000-000000000001')),
  'the learner does not see an answer that waits for review');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
select pg_temp.expect((select count = 1 from public.ops_admin_inbox() where key = 'tutor-review'), 'tutor answers show in the inbox');
select pg_temp.expect((select source_titles = '{Chunking documents}' and confident from public.learn_admin_questions('review')),
  'admin sees the answer with the lessons it came from');
select pg_temp.reset_user();
delete from notify.outbox where template = 'tutor_answered';
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
select public.learn_admin_question_answer((select id from q), 'About 500 tokens, with 10 to 20 percent overlap.');
select pg_temp.expect_error(format('select public.learn_admin_question_answer(%L, %L)', (select id from q), 'Again'),
  'an answered question cannot be answered twice');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'tutor_answered' and recipient = 'learn-student@test.in'),
  'the learner gets an email when the answer is sent');

select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a2');
select pg_temp.expect((select status = 'answered' and answered_by = 'staff' and answer like 'About 500 tokens%'
                         from public.learn_my_questions('a4200000-0000-4000-8000-000000000001')), 'the learner sees the answer');
select pg_temp.expect_error($q$select * from learn.questions$q$, 'learners cannot read the questions table');
select pg_temp.reset_user();

-- With auto-answer on: confident answers go out, unsure ones wait.
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
select public.learn_admin_save_settings(true, true, false, false);
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a2');
create temp table q2 as select public.learn_ask('a4200000-0000-4000-8000-000000000002', 'What is an embedding?') as a,
                               public.learn_ask('a4200000-0000-4000-8000-000000000002', 'Will this be on the exam?') as b;
grant select on q2 to content_service;
select pg_temp.reset_user();
select pg_temp.as_worker();
select count(*) from learn.question_claim(5);
select pg_temp.expect(learn.question_save((select a from q2), 'A vector that captures meaning.', true, '{}') = 'answered',
  'a confident answer goes straight to the learner');
select pg_temp.expect(learn.question_save((select b from q2), 'I am not sure.', false, '{}') = 'review', 'an unsure answer waits');
select pg_temp.reset_user();

-- Rate limit: 10 questions a day.
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a2');
select public.learn_ask('a4200000-0000-4000-8000-000000000001', 'Question number ' || g) from generate_series(1, 7) g;
select pg_temp.expect_error($q$select public.learn_ask('a4200000-0000-4000-8000-000000000001', 'One question too many')$q$,
  'the eleventh question in a day is refused');
select pg_temp.reset_user();

-- Reminders: off sends nothing; on sends once.
update public.enrollments set enrolled_at = now() - interval '10 days'
 where user_id = '00000000-0000-0000-0000-00000000a4a2' and course_id = 'a4000000-0000-4000-8000-000000000001';
select pg_temp.as_worker();
select pg_temp.expect(learn.nudge_run() = 0, 'no reminders while switched off');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a1');
select public.learn_admin_save_settings(true, true, true, true);
select pg_temp.reset_user();
insert into public.certificates (code, user_id, course_id, recipient_name, course_title, score_pct)
values ('AIA-ABCD-EFGH-JKLM', '00000000-0000-0000-0000-00000000a4a2', 'a4000000-0000-4000-8000-000000000001', 'Asha Rao', 'RAG basics', 90);
select pg_temp.as_worker();
select pg_temp.expect(learn.nudge_run() = 2, 'one quiet-learner reminder and one certificate note');
select pg_temp.expect(learn.nudge_run() = 0, 'nobody gets the same reminder twice');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'learner_inactive' and payload ->> 'courseSlug' = 'learn-test-course'),
  'the reminder links the course');
select pg_temp.expect((select payload ->> 'code' = 'AIA-ABCD-EFGH-JKLM' from notify.outbox where template = 'certificate_congrats'),
  'the certificate note carries the code');

-- Access.
select pg_temp.as_user('00000000-0000-0000-0000-00000000a4a2');
select pg_temp.expect_error($q$select * from public.learn_admin_drafts('review')$q$, 'a learner cannot see drafts');
select pg_temp.expect_error($q$select public.learn_admin_save_settings(false, false, false, false)$q$, 'a learner cannot change settings');
select pg_temp.expect_error($q$select learn.nudge_run()$q$, 'a learner cannot run reminders');
select pg_temp.reset_user();
set local role anon;
select pg_temp.expect_error($q$select public.learn_ask('a4200000-0000-4000-8000-000000000001', 'Anonymous question')$q$, 'anon cannot ask');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 3 from ops.agents where key in ('course-assistant', 'tutor', 'learner-success') and built),
  'the three learning agents are listed as built');
select pg_temp.expect((select count(*) >= 6 from public.audit_log where action like 'learn.%'), 'learning changes are audited');

rollback;
\echo 'ALL LEARNING TESTS PASSED'
