-- Work the superadmin hands over (20270113000000, docs/automation/hand-overs.md): every kind with its switch off and on.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'ho-owner@test.in', '{"full_name":"Olive Owner"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'ho-learner@test.in', '{"full_name":"Leela Learner"}'),
  ('00000000-0000-0000-0000-0000000000c3', 'ho-teacher@test.in', '{"full_name":"Tara Teacher"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'admin'), ('00000000-0000-0000-0000-0000000000c3', 'instructor') on conflict do nothing;
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000c1', stopped_at = null;
update ops.agents set enabled = true, stopped_at = null, consecutive_failures = 0, waiting_on = null, last_error = null where built;
delete from ops.auto_sent;
alter table ops.task_events disable trigger user;
delete from ops.task_events;
alter table ops.task_events enable trigger user;
delete from ops.tasks;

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
-- The superadmin's switch, as on the page.
create or replace function pg_temp.switch(_action text, _on boolean) returns void language plpgsql as $$
begin
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
  perform public.ops_owner_hand_over(_action, _on);
  perform pg_temp.reset_user();
end $$;
-- One finished task of _from that hands one waiting task on; the waiting task's id.
create sequence pg_temp.keys;
create or replace function pg_temp.hand(_from text, _from_input jsonb, _output jsonb, _to text, _input jsonb, _risk text default 'low') returns bigint language plpgsql as $$
declare _id bigint;
begin
  _id := ops.task_create(_from, _from_input, null, 'ho-test:' || nextval('pg_temp.keys'));
  update ops.tasks set state = 'running', attempts = 1 where id = _id;
  return (ops.task_finish(_id, _output, jsonb_build_array(jsonb_build_object('type', _to, 'input',
    _input || jsonb_build_object('owner_brief', jsonb_build_object('title', 'A piece of work', 'summary', 'What it is about.', 'risk', _risk))))))[1];
end $$;
create or replace function pg_temp.state(_task bigint) returns text language sql as $$ select state from ops.tasks where id = _task $$;
create or replace function pg_temp.waits(_task bigint) returns text language sql as $$ select output ->> 'waits' from ops.tasks where id = _task and state = 'awaiting_owner' $$;
create or replace function pg_temp.lines(_label text, variadic _l text[]) returns jsonb language sql as $$
  select jsonb_build_object('sections', jsonb_build_array(jsonb_build_object('label', _label, 'text', array_to_string(_l, E'\n')))) $$;

-- The switches ------------------------------------------------------------------------
select pg_temp.expect(not exists (select 1 from ops.action_policy where action = any (ops.hand_over_actions()) and (level <> 'ask' or ceiling <> 'sampled'))
  and cardinality(ops.hand_over_actions()) = 7, 'seven kinds can be handed over, and every one starts off');
select pg_temp.expect(ops.handed_over() = '[]', 'so nothing is handed over');
select pg_temp.expect((select critical and ceiling = 'ask' from ops.action_policy where action = 'assessment.save'), 'questions learners see at once stay critical');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect_error($$select public.ops_owner_hand_over('owner.report', true)$$, 'a learner cannot hand anything over');
select pg_temp.expect_error($$select public.ops_admin_hand_overs()$$, 'or read what was');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect_error($$select public.ops_owner_hand_over('money.payout', true)$$, 'money cannot be handed over');
select pg_temp.expect_error($$select public.ops_owner_hand_over('site.publish', true)$$, 'nor the news');
select pg_temp.expect_error($$select public.ops_owner_hand_over('assessment.save', true)$$, 'nor quizzes');
select pg_temp.expect_error($$select public.ops_owner_hand_over('email.campaign', true)$$, 'nor the newsletter');
select pg_temp.reset_user();
select pg_temp.expect_error($$insert into ops.tasks (type, state, input, idem_key) values ('owner.report', 'handled', '{}', 'ho-test:direct')$$, 'no task starts as handled');
select pg_temp.hand('reliability.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 3 email(s) gave up in the last day.')) as r0 \gset
select pg_temp.expect(pg_temp.state(:r0) = 'awaiting_owner' and pg_temp.waits(:r0) is null, 'with the switch off a report waits as before');
select pg_temp.expect_error(format($$update ops.tasks set state = 'handled' where id = %s$$, :r0), 'and nothing but the door can mark it handled');

-- 1. Reports: only new or worse findings --------------------------------------------------
select pg_temp.expect(ops.line_known('- 2 email(s) of welcome', '{"- 3 email(s) of welcome"}', true) and not ops.line_known('- 4 email(s) of welcome', '{"- 3 email(s) of welcome"}', true)
  and not ops.line_known('- 2 email(s) of welcome', '{"- 3 email(s) of welcome"}', false), 'fewer of the same is known, more is not, and money is compared word for word');
select pg_temp.expect(not ops.line_known('- Order AB-12 is unpaid', '{"- Order AB-13 is unpaid"}', true), 'a number inside a name is part of the name');
select pg_temp.switch('owner.report', true);
select pg_temp.hand('reliability.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 3 email(s) gave up in the last day.')) as r1 \gset
select pg_temp.expect(pg_temp.waits(:r1) like '1 new or worse%', 'the first report of a finding comes to the superadmin, with the reason');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.ops_owner_decide(:r1, 'approve', null, null);
select pg_temp.reset_user();
select pg_temp.hand('reliability.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 2 email(s) gave up in the last day.')) as r2 \gset
select pg_temp.expect(pg_temp.state(:r2) = 'handled' and exists (select 1 from ops.auto_sent where task_id = :r2 and action = 'owner.report'), 'the same finding, no worse, is filed');
select pg_temp.hand('reliability.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 9 email(s) gave up in the last day.')) as r3 \gset
select pg_temp.expect(pg_temp.state(:r3) = 'awaiting_owner', 'a worse one is shown');
select pg_temp.hand('reliability.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 2 email(s) gave up in the last day.', '- [low] 1 grading.draft task(s) failed in the last day.')) as r4 \gset
select pg_temp.expect(pg_temp.state(:r4) = 'awaiting_owner', 'so is a report with one new line among old ones');
select pg_temp.hand('reliability.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 2 email(s) gave up in the last day.', '(4 more not shown)')) as r5 \gset
select pg_temp.expect(pg_temp.state(:r5) = 'awaiting_owner', 'and one that hides lines');
select pg_temp.hand('reliability.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 2 email(s) gave up in the last day.'), 'high') as r6 \gset
select pg_temp.expect(pg_temp.waits(:r6) like '%high risk%', 'high risk always comes to the superadmin');
select pg_temp.hand('compliance.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 2 email(s) gave up in the last day.')) as r7 \gset
select pg_temp.expect(pg_temp.state(:r7) = 'awaiting_owner', 'a line read in another kind of report does not count');
select pg_temp.hand('campaign.review', '{}', '{}', 'owner.report', pg_temp.lines('Numbers', '- Paid: 0')) as r8 \gset
select pg_temp.expect(pg_temp.waits(:r8) like 'This kind of report%', 'a campaign''s review always comes');
select pg_temp.expect(ops.report_lines(pg_temp.lines('Reviewer', 'Pass: Order is fine.', 'Fail: Outcomes are clear. The third one is vague.', 'To do: Add an exam (none yet)'), 'curriculum.review')
  = '{Fail: Outcomes are clear,To do: Add an exam (none yet)}', 'a course review counts its open points, not their wording');
select ops.morning_report((now() at time zone 'Asia/Kolkata')::date, null) as m1 \gset
select pg_temp.expect((select state = case when input #>> '{owner_brief,risk}' = 'high' then 'awaiting_owner' else 'handled' end from ops.tasks where id = :m1), 'the team''s morning report is filed unless its risk is high');
select pg_temp.expect((select input::text like '%What the agents could not do%' from ops.tasks where id = :m1), 'and it lists what the agents lacked');

-- 2. Exam questions -----------------------------------------------------------------------
insert into public.courses (id, slug, title, status, instructor_id, published_at) values
  ('c1000000-0000-4000-8000-000000000001', 'ho-rag', 'Retrieval basics', 'published', '00000000-0000-0000-0000-0000000000c3', now()),
  ('c1000000-0000-4000-8000-000000000009', 'ho-draft', '[TEST] A draft', 'draft', '00000000-0000-0000-0000-0000000000c3', null),
  ('c1000000-0000-4000-8000-000000000008', 'ho-draft-2', 'Agents in practice', 'draft', '00000000-0000-0000-0000-0000000000c3', null);
insert into public.course_modules (id, course_id, title, position) values ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'Week 1', 1);
insert into public.lessons (id, course_id, module_id, slug, title, kind, position) values
  ('c3000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'chunking', 'Chunking documents', 'article', 1),
  ('c3000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'vectors', 'Vector search', 'video', 2);
insert into public.lesson_content (lesson_id, body_md, video_provider, video_ref) values
  ('c3000000-0000-4000-8000-000000000001', 'A chunk is a short piece of a document. Overlap keeps a sentence that crosses a border in both chunks.', null, null),
  ('c3000000-0000-4000-8000-000000000002', 'Vector search finds the nearest pieces.', 'youtube', 'aaaaaaaaaaa');
insert into public.enrollments (user_id, course_id, source) values ('00000000-0000-0000-0000-0000000000c2', 'c1000000-0000-4000-8000-000000000001', 'free');
select jsonb_build_object('kind', 'exam', 'course_id', 'c1000000-0000-4000-8000-000000000001', 'course_title', 'Retrieval basics', 'questions', jsonb_build_array(
  jsonb_build_object('prompt', 'What is a chunk?', 'multi', false, 'options', '[{"id":"a","text":"A piece of a document"},{"id":"b","text":"A model"}]'::jsonb, 'correct_option_ids', '["a"]'::jsonb, 'explanation', 'It is a short piece.'),
  jsonb_build_object('prompt', 'What does overlap keep?', 'multi', false, 'options', '[{"id":"a","text":"Nothing"},{"id":"b","text":"A sentence at the border"}]'::jsonb, 'correct_option_ids', '["b"]'::jsonb, 'explanation', 'It is in both chunks.'))) as exam \gset
select pg_temp.hand('assessment.check', '{}', '{"passed":true,"model_review":true,"questions":2}', 'assessment.save', :'exam') as e0 \gset
select pg_temp.expect(pg_temp.state(:e0) = 'awaiting_owner' and not exists (select 1 from public.exams where course_id = 'c1000000-0000-4000-8000-000000000001'), 'exam questions wait while their switch is off');
select pg_temp.switch('assessment.draft', true);
select pg_temp.hand('assessment.exam', '{}', '{}', 'assessment.save', :'exam') as e1 \gset
select pg_temp.expect(pg_temp.waits(:e1) like 'Vera%', 'questions Vera never checked wait');
select pg_temp.hand('assessment.check', '{}', '{"passed":true,"model_review":true,"questions":3}', 'assessment.save', :'exam') as e2 \gset
select pg_temp.expect(pg_temp.waits(:e2) like 'Vera%', 'so does a list that is not the one she checked');
select pg_temp.hand('assessment.check', '{}', '{"passed":true,"model_review":true,"questions":2}', 'assessment.save', :'exam') as e3 \gset
select pg_temp.expect(pg_temp.state(:e3) = 'handled' and (select e.status = 'draft' and (select count(*) from public.exam_questions q where q.exam_id = e.id) = 2
  from public.exams e where e.course_id = 'c1000000-0000-4000-8000-000000000001'), 'checked questions are saved, as a draft exam no learner sees');
select pg_temp.hand('assessment.check', '{}', '{"passed":true,"model_review":true,"questions":2}', 'assessment.save', :'exam'::jsonb || '{"course_id":"not-a-course"}') as e5 \gset
select pg_temp.expect(pg_temp.waits(:e5) like 'It could not be finished%' and (select state = 'done' from ops.tasks where id = (select parent_id from ops.tasks where id = :e5)), 'a broken one waits, and the agent''s own work stays done');
select pg_temp.expect((select state = 'awaiting_owner' and input #>> '{owner_brief,title}' like 'New draft exam%' from ops.tasks where parent_id = :e3 and type = 'owner.report'), 'and the superadmin is told, since publishing is theirs');
select pg_temp.hand('assessment.quiz', '{}', '{}', 'assessment.save', :'exam'::jsonb || '{"kind":"quiz","lesson_id":"c3000000-0000-4000-8000-000000000001"}') as e4 \gset
select pg_temp.expect(pg_temp.state(:e4) = 'awaiting_owner' and pg_temp.waits(:e4) is null, 'quiz questions, which learners see at once, always wait');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect_error($$select public.staff_save_exam((select id from public.exams limit 1), '[]')$$, 'a learner still cannot save exam questions');
select pg_temp.reset_user();

-- 3. Help notes ---------------------------------------------------------------------------
select '{"notes":[{"key":"what-is-chunking","question":"Is chunking taught?","answer":"Yes, Retrieval basics has a lesson on chunking documents."}]}' as notes \gset
select pg_temp.hand('notes.check', '{}', '{"passed":true,"model_review":true}', 'help.notes', :'notes') as n0 \gset
select pg_temp.expect(pg_temp.state(:n0) = 'awaiting_owner', 'help notes wait while their switch is off');
select pg_temp.switch('help.notes', true);
select pg_temp.hand('support.notes', '{}', '{}', 'help.notes', :'notes') as n1 \gset
select pg_temp.expect(pg_temp.waits(:n1) like 'Vera%', 'an unchecked note waits');
select pg_temp.hand('notes.check', '{}', '{"passed":true,"model_review":true}', 'help.notes', :'notes') as n2 \gset
select pg_temp.expect(pg_temp.state(:n2) = 'handled' and (select written_by = 'agent:support-desk' from ops.memory where key = 'faq.what-is-chunking'), 'a checked note is saved under Sam''s name, not the superadmin''s');
select ops.memory_put('dept:student-success', 'faq.kept', '{"text":"Written by the superadmin."}', null, 'owner');
select pg_temp.hand('notes.check', '{}', '{"passed":true,"model_review":true}', 'help.notes', '{"notes":[{"key":"kept","question":"Another take?","answer":"This must never replace the note that is there."}]}');
select pg_temp.expect((select value ->> 'text' from ops.memory where key = 'faq.kept') = 'Written by the superadmin.', 'and never replaces a note that is there');

-- 4. Instructor checklists ------------------------------------------------------------------
select '{"kind":"course","course_id":"c1000000-0000-4000-8000-000000000008","instructor_id":"00000000-0000-0000-0000-0000000000c3","items":["To do: add an exam"],"draft":"Your course is nearly there."}' as list \gset
select pg_temp.hand('instructor.check', '{}', '{}', 'instructor.send', :'list') as i0 \gset
select pg_temp.expect(pg_temp.state(:i0) = 'awaiting_owner' and not exists (select 1 from notify.outbox where template = 'instructor_checklist' and recipient = 'ho-teacher@test.in'), 'no checklist goes out while the switch is off');
select pg_temp.switch('instructor.send', true);
select pg_temp.hand('instructor.check', '{}', '{}', 'instructor.send', :'list'::jsonb || '{"course_id":"c1000000-0000-4000-8000-000000000009"}') as i1 \gset
select pg_temp.expect(pg_temp.waits(:i1) like '%test course%', 'one about a test course waits');
select pg_temp.hand('instructor.check', '{}', '{}', 'instructor.send', :'list') as i2 \gset
select pg_temp.expect(pg_temp.state(:i2) = 'handled' and (select count(*) = 1 from notify.outbox where template = 'instructor_checklist' and recipient = 'ho-teacher@test.in'), 'a checklist is emailed');
select pg_temp.hand('instructor.check', '{}', '{}', 'instructor.send', :'list') as i3 \gset
select pg_temp.expect(pg_temp.waits(:i3) like '%this week%', 'a second one in the same week waits');
delete from ops.auto_sent where action = 'instructor.send';
alter table ops.task_events disable trigger user;
delete from ops.tasks where type in ('instructor.send', 'instructor.check');
alter table ops.task_events enable trigger user;
select ops.scan_instructors();
select pg_temp.expect((select count(*) = 1 and min(input ->> 'course_id') = 'c1000000-0000-4000-8000-000000000008' from ops.tasks
  where type = 'instructor.check' and input ->> 'instructor_id' = '00000000-0000-0000-0000-0000000000c3'), 'the daily look skips test courses and takes one course per instructor');

-- 5. Grading suggestions --------------------------------------------------------------------
insert into public.assignments (id, course_id, title, instructions_md, max_points, status) values
  ('c4000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'Chunk a page', 'Chunk one page.', 20, 'published');
insert into public.assignment_submissions (id, assignment_id, course_id, user_id, body_text) values
  ('c5000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-0000000000c2', 'I split the page into five pieces.');
select '{"submission_id":"c5000000-0000-4000-8000-000000000001","revision":1,"points":15,"max_points":20,"draft":"Good split. Say why you chose five pieces."}' as grade \gset
select pg_temp.hand('grading.draft', '{}', '{}', 'grading.share', :'grade') as g0 \gset
select pg_temp.expect(pg_temp.state(:g0) = 'awaiting_owner' and not exists (select 1 from ops.grading_suggestions), 'a suggestion waits while its switch is off');
select pg_temp.switch('grading.share', true);
select pg_temp.hand('grading.draft', '{}', '{}', 'grading.share', :'grade') as g1 \gset
select pg_temp.expect(pg_temp.state(:g1) = 'handled' and (select points = 15 from ops.grading_suggestions where task_id = :g1)
  and (select status = 'submitted' and graded_at is null from public.assignment_submissions where id = 'c5000000-0000-4000-8000-000000000001'), 'the instructor sees the suggestion, and the grade is still theirs to give');
select pg_temp.hand('grading.draft', '{}', '{}', 'grading.share', :'grade'::jsonb || '{"revision":2}') as g2 \gset
select pg_temp.expect(pg_temp.waits(:g2) like 'It could not be finished%', 'one for another version of the work waits, and nothing half done is kept');

-- 6. Course questions ------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select public.discussion_post('c1000000-0000-4000-8000-000000000001', 'What is overlap for?', 'Why do chunks overlap? I don''t see the point of it.') as d1 \gset
select pg_temp.reset_user();
select pg_temp.expect(ops.scan_discussions() = 0, 'Ada takes no course question while the switch is off');
select pg_temp.switch('discussion.reply', true);
select pg_temp.expect(ops.scan_discussions() = 1 and ops.scan_discussions() = 0, 'once it is on she takes each question once');
select id as da from ops.task_claim('tutor', 1) \gset
select pg_temp.expect((select c #>> '{source,question,title}' = 'What is overlap for?' and c #>> '{source,lessons,0,title}' = 'Chunking documents' and (c #>> '{source,open}')::boolean
  and c -> 'handed' ? 'discussion.reply' from ops.task_context(:da) c), 'she reads the question and the lesson that fits it best');
select pg_temp.expect((select not (input::text like '%see the point%') from ops.tasks where id = :da), 'and the question is not copied into the task');
select (ops.task_finish(:da, '{"covered":true}', '[{"type":"discussion.check","input":{"thread_id":"00000000-0000-0000-0000-000000000000"}}]'))[1] as dc0 \gset
select '{"thread_id":"' || :'d1' || '","course_id":"c1000000-0000-4000-8000-000000000001","draft":"Overlap keeps a sentence that crosses a border in both chunks."}' as answer \gset
select pg_temp.hand('discussion.check', '{}', '{"passed":false,"model_review":true}', 'discussion.reply', :'answer') as d2 \gset
select pg_temp.expect(pg_temp.state(:d2) = 'awaiting_owner', 'an answer that failed the check is not posted');
select pg_temp.hand('discussion.check', '{}', '{"passed":true,"model_review":true}', 'discussion.reply', :'answer') as d3 \gset
select pg_temp.expect(pg_temp.state(:d3) = 'handled' and exists (select 1 from notify.outbox where template = 'discussion_answered' and recipient = 'ho-learner@test.in' and payload ->> 'by' = 'tutor'), 'a checked answer is posted and the person is emailed');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select public.discussion_thread(:'d1') as th \gset
select pg_temp.expect(:'th'::jsonb #>> '{thread,status}' = 'answered' and :'th'::jsonb #>> '{replies,0,by_agent}' = 'tutor' and (:'th'::jsonb #>> '{replies,0,by_staff}') = 'false'
  and :'th'::jsonb #>> '{replies,0,author}' is null, 'it is shown as Ada''s, never as the instructor''s');
select public.discussion_reply(:'d1', 'That does not help me.');
select pg_temp.reset_user();
select pg_temp.expect((select status = 'open' from public.course_threads where id = :'d1') and ops.scan_discussions() = 0, 'a reply from the person opens it again, for the instructor');

-- 7. Site faults --------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select public.help_submit('Video is blank', 'The video on /learn/ho-rag/vectors shows a blank box.') as k1 \gset
select pg_temp.reset_user();
select jsonb_build_object('ticket_id', id, 'user_id', user_id, 'subject', subject, 'body', body, 'category', 'technical', 'urgent', false) as fault from ops.tickets where id = :'k1' \gset
select ops.task_create('fault.check', :'fault', null, 'ho-test:fault') as f0 \gset
select pg_temp.expect((select c #>> '{source,video_ref}' = 'aaaaaaaaaaa' and c #>> '{source,path}' = '/learn/ho-rag/vectors' and c #> '{desk,lesson}' is not null from ops.task_context(:f0) c), 'Ojas gets the lesson''s page and video to test');
select :'fault'::jsonb || '{"draft":"I tested the lesson and its video. Please reload the page and try another browser."}' as fixed \gset
select pg_temp.hand('fault.check', '{}', '{"tested":"works"}', 'fault.reply', :'fixed') as f1 \gset
select pg_temp.expect(pg_temp.state(:f1) = 'awaiting_owner' and (select status = 'open' from ops.tickets where id = :'k1'), 'the reply waits while the switch is off');
select pg_temp.switch('fault.reply', true);
select pg_temp.hand('fault.check', '{}', '{"tested":"broken"}', 'fault.reply', :'fixed') as f2 \gset
select pg_temp.expect(pg_temp.waits(:f2) like 'The lesson was not tested%', 'nobody is told a lesson works when it does not');
select pg_temp.hand('fault.check', '{}', '{"tested":"works"}', 'fault.reply', :'fixed'::jsonb || '{"urgent":true}') as f3 \gset
select pg_temp.expect(pg_temp.waits(:f3) like '%urgent%', 'an urgent one waits for the superadmin');
select pg_temp.hand('fault.check', '{}', '{"tested":"works"}', 'fault.reply', :'fixed') as f4 \gset
select pg_temp.expect(pg_temp.state(:f4) = 'handled' and (select status = 'answered' from ops.tickets where id = :'k1'), 'the rest are answered');

-- The record, the marks and the page ----------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.ops_admin_hand_overs() as h \gset
select pg_temp.expect(jsonb_array_length(:'h'::jsonb -> 'on') = 7 and (select count(distinct r ->> 'action') = 6 from jsonb_array_elements(:'h'::jsonb -> 'recent') r), 'the page lists the switches and what was done');
select pg_temp.expect((select r ->> 'href' like '/instructor/courses/c1000000-0000-4000-8000-000000000001/exams/%' from jsonb_array_elements(:'h'::jsonb -> 'recent') r where r ->> 'action' = 'assessment.draft'), 'with a link to the draft exam');
select pg_temp.expect((select jsonb_array_length(r -> 'sections') = 1 from jsonb_array_elements(:'h'::jsonb -> 'recent') r where r ->> 'action' = 'owner.report' and r ->> 'title' = 'A piece of work'), 'and a filed report can still be read');
select public.ops_owner_auto_mark((r ->> 'id')::bigint, 'wrong') from jsonb_array_elements(:'h'::jsonb -> 'recent') r where r ->> 'action' in ('help.notes', 'grading.share', 'discussion.reply', 'fault.reply') order by r ->> 'done_at' desc;
select pg_temp.reset_user();
select pg_temp.expect(ops.handed_over() = '["assessment.draft", "instructor.send", "owner.report"]', 'one mark of wrong turns that kind off again, and only that kind');
select pg_temp.expect(not exists (select 1 from ops.memory where key = 'faq.what-is-chunking') and exists (select 1 from ops.memory where key = 'faq.kept'), 'the wrong help note is gone, the superadmin''s stays');
select pg_temp.expect(not exists (select 1 from ops.grading_suggestions), 'so is the wrong suggestion');
select pg_temp.expect((select bool_and(hidden) from public.course_replies where by_agent = 'tutor'), 'the wrong answer is hidden');
select pg_temp.expect((select status = 'open' from ops.tickets where id = :'k1'), 'and the help request is open again');
select ops.audit_run();
select pg_temp.expect((select last_audit ->> 'outward_without_owner' = '0' and (last_audit ->> 'handed_over')::int >= 6 from ops.settings), 'the auditor sees them as handed over, not as work without a yes');
update ops.settings set stopped_at = now();
select pg_temp.hand('reliability.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 2 email(s) gave up in the last day.')) as s1 \gset
select pg_temp.expect(pg_temp.state(:s1) = 'awaiting_owner', 'the stop switch stops hand-overs too');
update ops.settings set stopped_at = null;
insert into ops.auto_sent (action, reply) select 'owner.report', 'Filed.' from generate_series(1, 120);
select pg_temp.expect(ops.auto_blocked('mail.send', null, null) = 'You approve every reply of this kind.', 'mail still asks');
update ops.action_policy set level = 'sampled' where action = 'mail.send';
select pg_temp.expect(ops.auto_blocked('mail.send', null, null) is null, 'and filed reports use up nobody''s replies');
update ops.action_policy set level = 'ask' where action = 'mail.send';
select pg_temp.hand('reliability.check', '{}', '{}', 'owner.report', pg_temp.lines('Email', '- [medium] 2 email(s) gave up in the last day.')) as s2 \gset
select pg_temp.expect(pg_temp.waits(:s2) like '%50 of these%', 'a kind stops for the day after 50');

-- Agent activity --------------------------------------------------------------------------------------
select pg_temp.hand('support.reply', :'fault', '{}', 'support.open', :'fault') as o1 \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.ops_owner_decide(:o1, 'send_back', 'Give the agents a tool for this.', null);
select public.ops_admin_activity(1) as a \gset
select pg_temp.expect((select (d ->> 'handled')::int >= 1 from jsonb_array_elements(:'a'::jsonb -> 'decided') d where d ->> 'type' = 'owner.report' and d ->> 'giver' = 'reliability'), 'Agent activity counts what the agents finished');
select pg_temp.expect(:'a'::jsonb #>> '{gaps,kinds,0,kind}' = 'technical' and :'a'::jsonb #>> '{gaps,notes,0,note}' = 'Give the agents a tool for this.', 'and what they could not answer, with the superadmin''s note');
select pg_temp.expect(public.ops_admin_traces(1, 'reliability', 50)::text like '%new or worse%', 'a waiting step says why it waits');
select pg_temp.reset_user();
select pg_temp.expect(ops.tool_gaps_text() like '%technical: 1 request(s)%Give the agents a tool%', 'Arjun''s morning report has the same list');

-- Taking a write-up off the site ---------------------------------------------------------------------------
insert into content.stories (id, external_id, title, summary, status, source_urls, summarised_at, site_published_at) values
  ('c6000000-0000-4000-8000-000000000001', 'ho-story', 'A wrong story', 'It says something that is not so.', 'picked', '{https://example.com/a}', now(), now());
select pg_temp.expect(exists (select 1 from public.site_feed('news') where headline = 'A wrong story'), 'a story is on the site');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect_error($$select public.content_admin_take_off_site('c6000000-0000-4000-8000-000000000001')$$, 'a learner cannot take it off');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) = 1 from public.content_admin_on_site() where title = 'A wrong story'), 'an admin sees it on the list');
select public.content_admin_take_off_site('c6000000-0000-4000-8000-000000000001');
select pg_temp.expect_error($$select public.content_admin_take_off_site('c6000000-0000-4000-8000-000000000001')$$, 'it comes off once');
select pg_temp.reset_user();
select pg_temp.expect(not exists (select 1 from public.site_feed('news') where headline = 'A wrong story')
  and (select status = 'dropped' from content.stories where id = 'c6000000-0000-4000-8000-000000000001'), 'it is off the site, and the next morning''s list will not offer it again');

select pg_temp.expect(not has_function_privilege('anon', 'public.ops_owner_hand_over(text, boolean)', 'execute') and not has_function_privilege('anon', 'public.ops_admin_hand_overs()', 'execute')
  and not has_function_privilege('anon', 'public.content_admin_take_off_site(uuid)', 'execute') and not has_function_privilege('authenticated', 'ops.hand_over(bigint)', 'execute')
  and not has_function_privilege('authenticated', 'ops.save_exam_questions(uuid, jsonb)', 'execute'), 'and none of it is open to the public');
rollback;
