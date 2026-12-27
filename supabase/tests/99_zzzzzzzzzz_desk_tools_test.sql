-- The specialists' tools, routine answers and web resources (20270108000000, docs/automation/desk-tools.md).
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'dt-owner@test.in', '{"full_name":"Olive Owner"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'dt-learner@test.in', '{"full_name":"Leela Learner"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'dt-outsider@test.in', '{"full_name":"Omar Outsider"}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000d1', 'admin') on conflict do nothing;
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000d1', stopped_at = null;
update learn.settings set tutor_enabled = true;
update ops.agents set enabled = true, stopped_at = null, consecutive_failures = 0 where key in ('tutor', 'support-desk', 'quality-gate');

insert into public.courses (id, slug, title, status, price_paise, published_at) values
  ('d7000000-0000-4000-8000-000000000001', 'dt-vision', 'Vision Basics', 'published', 100000, now());
insert into public.course_modules (id, course_id, title, position) values
  ('d7000000-0000-4000-8000-000000000002', 'd7000000-0000-4000-8000-000000000001', 'Week 1', 1);
insert into public.lessons (id, course_id, module_id, slug, title, kind, position) values
  ('d7000000-0000-4000-8000-000000000003', 'd7000000-0000-4000-8000-000000000001', 'd7000000-0000-4000-8000-000000000002', 'map-of-tasks', 'The map of vision tasks', 'article', 1);
insert into public.lesson_content (lesson_id, body_md) values
  ('d7000000-0000-4000-8000-000000000003', 'Classification gives one label. Detection gives a box for each object.');
insert into public.enrollments (user_id, course_id, source) values ('00000000-0000-0000-0000-0000000000d2', 'd7000000-0000-4000-8000-000000000001', 'free');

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

-- Runs a ticket's chain up to support.answer, as the agents do. Returns the support.answer task.
create or replace function pg_temp.run_chain(_ticket uuid, _category text, _reply text, _passed boolean default true) returns bigint language plpgsql as $$
declare
  _k ops.tickets; _root bigint; _r bigint; _q bigint; _a bigint; _in jsonb;
begin
  select * into _k from ops.tickets where id = _ticket;
  select id into _root from ops.tasks where idem_key = 'ticket:' || _ticket;
  _in := jsonb_build_object('ticket_id', _ticket, 'user_id', _k.user_id, 'subject', _k.subject, 'body', _k.body, 'category', _category, 'urgent', false);
  update ops.tasks set state = 'running', attempts = 1 where id = _root;
  _r := (ops.task_finish(_root, '{}', jsonb_build_array(jsonb_build_object('type', 'support.reply', 'input', _in))))[1];
  update ops.tasks set state = 'running', attempts = 1 where id = _r;
  _in := _in || jsonb_build_object('reply', _reply, 'used_notes', '["lesson"]'::jsonb, 'confident', true);
  _q := (ops.task_finish(_r, '{}', jsonb_build_array(jsonb_build_object('type', 'quality.check', 'input', _in))))[1];
  update ops.tasks set state = 'running', attempts = 1 where id = _q;
  _a := (ops.task_finish(_q, jsonb_build_object('passed', _passed, 'model_review', true), jsonb_build_array(jsonb_build_object('type', 'support.answer', 'input', _in))))[1];
  update ops.tasks set state = 'running', attempts = 1 where id = _a;
  perform ops.task_finish(_a, '{}');
  return _a;
end $$;

-- What is critical --------------------------------------------------------------
select pg_temp.expect(ops.help_critical('course', false, 'i dont undersatnd topic on thsis page , explainm me simply') is null, 'a lesson question is routine');
select pg_temp.expect(ops.help_critical('course', false, 'How is the F1 score of a detector computed?') is null, 'a score in a lesson is not a mark');
select pg_temp.expect(ops.help_critical('course', false, 'How do certificates work and which course is next?') is null, 'how certificates work is routine');
select pg_temp.expect(ops.help_critical('other', false, E'Which course is next?\n\n(Sent from the AI assistant on /dashboard/payments)') is null, 'the page they were on does not count');
select pg_temp.expect(ops.help_critical('course', false, 'Please refund me') like 'Money%', 'money is critical');
select pg_temp.expect(ops.help_critical('billing', false, 'A question') like 'Money%', 'the billing label is critical');
select pg_temp.expect(ops.help_critical('course', false, 'There is a wrong name on my certificate') like 'A mark or a certificate%', 'a certificate to change is critical');
select pg_temp.expect(ops.help_critical('course', false, 'My grade is wrong, please re-evaluate') like 'A mark%', 'a mark to change is critical');
select pg_temp.expect(ops.help_critical('other', false, 'Please delete my account') like 'Their account%', 'an account is critical');
select pg_temp.expect(ops.help_critical('other', false, 'I want to complain about the instructor') like 'A complaint%', 'a complaint is critical');
select pg_temp.expect(ops.help_critical('course', true, 'The class starts now') is not null, 'urgent is critical');

-- The tools ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select public.learn_set_style('watch');
select pg_temp.expect(public.learn_my_style() = 'watch', 'a learner chooses how they like to learn');
select pg_temp.expect_error($$select public.learn_set_style('sleep')$$, 'only read, watch or try');
select public.help_submit('explain me simply', E'I do not understand this page\n\n(Sent from the AI assistant on /learn/dt-vision/map-of-tasks)') as k1 \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select public.help_submit('explain me simply', E'I do not understand this page\n\n(Sent from the AI assistant on /learn/dt-vision/map-of-tasks)') as k2 \gset
select pg_temp.reset_user();

select ops.task_create('support.reply', jsonb_build_object('ticket_id', :'k1', 'user_id', '00000000-0000-0000-0000-0000000000d2', 'category', 'course', 'urgent', false), null, 'dt-1') as d1 \gset
select ops.task_create('support.reply', jsonb_build_object('ticket_id', :'k2', 'user_id', '00000000-0000-0000-0000-0000000000d2', 'category', 'course', 'urgent', false), null, 'dt-2') as d2 \gset
select ops.task_context(:d1) -> 'desk' as desk1 \gset
select ops.task_context(:d2) -> 'desk' as desk2 \gset
select pg_temp.expect((:'desk1'::jsonb #>> '{lesson,text}') like 'Classification gives%', 'the help desk can read the lesson the learner was on');
select pg_temp.expect(:'desk1'::jsonb ->> 'style' = 'watch' and jsonb_array_length(:'desk1'::jsonb -> 'learning') = 1, 'with their style and courses');
select pg_temp.expect((:'desk1'::jsonb ->> 'auto') = 'false' and :'desk1'::jsonb -> 'critical' = 'null'::jsonb, 'replies wait until the switch is on');
select pg_temp.expect(:'desk2'::jsonb -> 'lesson' = 'null'::jsonb and jsonb_array_length(:'desk2'::jsonb -> 'learning') = 0,
  'someone who is not enrolled gets no lesson text, and only the ticket''s own person is looked up');
select pg_temp.expect(:'desk2'::jsonb -> 'catalogue' @> '[{"page": "/courses/dt-vision"}]', 'the course list is there for everyone');
select pg_temp.expect(ops.task_context((select id from ops.tasks where idem_key = 'ticket:' || :'k1')) -> 'desk' = 'null'::jsonb, 'other tasks get none of it');

-- The switch and the door -------------------------------------------------------
select pg_temp.run_chain(:'k1', 'course', 'Hi Leela, detection draws a box round each object. Your AI team') as a1 \gset
select pg_temp.expect((select status = 'open' and answer is null from ops.tickets where id = :'k1')
  and exists (select 1 from ops.tasks where parent_id = :a1 and type = 'support.send' and state = 'awaiting_owner'), 'switch off: the reply waits for the superadmin');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_error($$select public.ops_owner_routine_answers(true)$$, 'a learner cannot turn it on');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.ops_owner_routine_answers(true);
select pg_temp.expect((select is_on from public.ops_admin_routine_answers()), 'the superadmin turns it on');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select public.help_submit('explain boxes', 'I do not understand what a box is on /learn/dt-vision/map-of-tasks') as k3 \gset
select public.help_submit('about my order', 'I want a refund for this course please, it is not for me') as k4 \gset
select public.help_submit('explain labels', 'I do not understand labels on /learn/dt-vision/map-of-tasks') as k5 \gset
select pg_temp.reset_user();

select pg_temp.run_chain(:'k3', 'course', 'Hi Leela, a box is a rectangle round one object. Your AI team') as a3 \gset
select pg_temp.expect((select status = 'answered' and answer like '%rectangle%' and answered_at is not null from ops.tickets where id = :'k3')
  and (select output ->> 'sent' = 'true' from ops.tasks where id = :a3), 'switch on: a routine reply that passed goes straight to the learner');
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'help_answered' and recipient = 'dt-learner@test.in'), 'with one email');
select pg_temp.run_chain(:'k4', 'course', 'Hi Leela, you can find this on your orders page. Your AI team') as a4 \gset
select pg_temp.expect((select status = 'open' and answer is null from ops.tickets where id = :'k4')
  and (select input #>> '{owner_brief,summary}' like '%Money%' from ops.tasks where parent_id = :a4 and type = 'support.send'),
  'money goes to the superadmin whatever label the agents gave it');
select pg_temp.run_chain(:'k5', 'course', 'Hi Leela, a label is one word for a picture. Your AI team', false) as a5 \gset
select pg_temp.expect((select status = 'open' from ops.tickets where id = :'k5'), 'a reply the Quality gate failed never goes out by itself');

update ops.settings set stopped_at = now();
select pg_temp.expect((select ops.policy_level('help.answer_routine') = 'ask'), 'the stop switch holds everything');
update ops.settings set stopped_at = null;

-- A request the agents can't answer ----------------------------------------------
select ops.task_create('support.open', jsonb_build_object('ticket_id', :'k5', 'user_id', '00000000-0000-0000-0000-0000000000d2', 'subject', 'explain labels', 'body', 'I do not understand labels', 'category', 'course', 'urgent', false,
  'draft', '', 'owner_brief', jsonb_build_object('title', 'Needs your answer', 'summary', 'No answer found', 'risk', 'medium')), null, 'dt-open') as o1 \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error(format('select public.ops_owner_decide(%s, ''approve'')', :o1), 'an empty answer is refused');
select public.ops_owner_decide(:o1, 'approve', null, '{"draft": "A label is one word that names the whole picture."}');
select pg_temp.reset_user();
select pg_temp.expect((select status = 'answered' and answer like 'A label is%' from ops.tickets where id = :'k5'), 'the superadmin''s own answer reaches the learner');

-- Resources ----------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select pg_temp.expect_error($$select public.learn_find_resources('d7000000-0000-4000-8000-000000000003', 'read')$$, 'only for a lesson they can open');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect(public.learn_find_resources('d7000000-0000-4000-8000-000000000003', 'read') = 'looking', 'asking starts one search');
select pg_temp.expect(public.learn_find_resources('d7000000-0000-4000-8000-000000000003', 'read') = 'looking', 'asking again starts no second one');
select pg_temp.reset_user();
select id as f1 from ops.tasks where type = 'resources.find' \gset
select pg_temp.expect((select not (input ? 'user_id') and input ->> 'kind' = 'read' from ops.tasks where id = :f1), 'the search does not say who asked');
select pg_temp.expect((ops.task_context(:f1) #>> '{desk,lesson,title}') = 'The map of vision tasks', 'and knows the lesson');
update ops.tasks set state = 'running', attempts = 1 where id = :f1;
select ops.task_finish(:f1, '{"resources": [
  {"kind": "read", "url": "https://en.wikipedia.org/wiki/Object_detection", "title": "Object detection", "source": "Wikipedia", "why": "Short overview."},
  {"kind": "read", "url": "javascript:alert(1)", "title": "Bad", "source": "Nowhere", "why": ""}]}');
select pg_temp.expect((select count(*) = 1 and bool_and(status = 'live') from learn.lesson_resources), 'good links are saved and shown; a bad address is dropped');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect((select count(*) = 1 from public.learn_lesson_resources('d7000000-0000-4000-8000-000000000003'))
  and public.learn_find_resources('d7000000-0000-4000-8000-000000000003', 'read') = 'ready', 'the learner sees them');
select pg_temp.expect_error($$select public.learn_hide_resource((select id from public.learn_lesson_resources('d7000000-0000-4000-8000-000000000003') limit 1))$$, 'a learner cannot take one off');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select pg_temp.expect((select count(*) = 0 from public.learn_lesson_resources('d7000000-0000-4000-8000-000000000003')), 'nobody without the lesson does');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.ops_owner_routine_answers(false);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select public.learn_find_resources('d7000000-0000-4000-8000-000000000003', 'try');
select pg_temp.reset_user();
select id as f2 from ops.tasks where type = 'resources.find' and id <> :f1 \gset
update ops.tasks set state = 'running', attempts = 1 where id = :f2;
select ops.task_finish(:f2, '{"resources": [{"kind": "try", "url": "https://github.com/roboflow/notebooks", "title": "Notebooks", "source": "GitHub", "why": "Hands on."}]}');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect(public.learn_find_resources('d7000000-0000-4000-8000-000000000003', 'try') = 'waiting'
  and (select count(*) = 1 from public.learn_lesson_resources('d7000000-0000-4000-8000-000000000003')), 'switch off: new links wait for the superadmin');
select pg_temp.reset_user();
select id as s2 from ops.tasks where type = 'resources.share' \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.ops_owner_decide(:s2, 'approve');
select public.learn_hide_resource((select id from public.learn_lesson_resources('d7000000-0000-4000-8000-000000000003') where kind = 'read'));
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect((select count(*) = 1 and bool_and(kind = 'try') from public.learn_lesson_resources('d7000000-0000-4000-8000-000000000003')), 'approving shows them, hiding takes one off');
select pg_temp.reset_user();

-- Access --------------------------------------------------------------------------
select pg_temp.expect(not has_function_privilege('authenticated', 'ops.desk_facts(bigint)', 'execute')
  and not has_function_privilege('authenticated', 'ops.help_answer_send(bigint)', 'execute')
  and not has_function_privilege('anon', 'public.learn_find_resources(uuid, text)', 'execute')
  and not has_table_privilege('authenticated', 'learn.lesson_resources', 'select'), 'nobody signed in can call the inside parts');

rollback;
