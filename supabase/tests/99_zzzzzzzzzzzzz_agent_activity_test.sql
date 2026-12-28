-- Admin > Agent activity, the exam writer's view of course reviews, and no exam work for empty courses
-- (20270112000000, docs/automation/agent-activity.md).
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'aa-owner@test.in', '{"full_name":"Olive Owner"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'aa-learner@test.in', '{"full_name":"Leela Learner"}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000f1', 'admin') on conflict do nothing;
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000f1', stopped_at = null;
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
-- One agent takes its next task and finishes it with one hand-off.
create or replace function pg_temp.work(_agent text, _output jsonb, _to text, _more jsonb default '{}') returns bigint language plpgsql as $$
declare _t record; _ids bigint[];
begin
  select * into _t from ops.task_claim(_agent, 1);
  _ids := ops.task_finish(_t.id, _output, case when _to is null then '[]' else jsonb_build_array(jsonb_build_object('type', _to, 'input', _t.input || _more)) end);
  return coalesce(_ids[1], _t.id);
end $$;

-- A help request, all the way: one draft fails the check, the redo passes, the superadmin edits it. ----------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select public.help_submit('Where is my SECRETWORD', 'Hi, my SECRETWORD lesson list looks empty to me today.') as k \gset
select pg_temp.reset_user();
select pg_temp.work('dispatcher', '{"category":"course","method":"rule","_meta":{"prompt":"dispatch@2","model":null}}', 'safety.screen', '{"category":"course","urgent":false}');
select pg_temp.work('trust-safety', '{"label":"ok"}', 'support.reply');
select pg_temp.work('support-desk', '{"confident":true,"tools":["learning"],"_meta":{"prompt":"support-desk@2","model":"m-120b","persona":"2026-12-28.1"}}', 'quality.check',
  '{"reply":"Hi there, a SECRETWORD first draft.","used_notes":[],"confident":true}');
select pg_temp.work('quality-gate', '{"passed":false,"findings":["It misses the page."]}', 'support.reply');
select pg_temp.work('support-desk', '{"confident":true}', 'quality.check', '{"reply":"Hi there, a second draft for you.","used_notes":[],"confident":true}');
select pg_temp.work('quality-gate', '{"passed":true}', 'support.send',
  '{"findings":[],"owner_brief":{"title":"Reply about it","summary":"The draft passed every check.","risk":"low"}}') as send \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.ops_owner_decide(:send, 'approve', null, '{"reply":"Hi there, an edited reply for you."}');
select public.ops_admin_activity(7) as a \gset
select public.ops_admin_traces(7, null, 20) as tr \gset
select pg_temp.expect((:'a'::jsonb #>> '{totals,from_people}')::int = 1 and (:'a'::jsonb #>> '{totals,started}')::int = 1
  and (:'a'::jsonb #>> '{totals,steps}')::int = 6 and (:'a'::jsonb #>> '{totals,handed_on}')::int = 5 and (:'a'::jsonb #>> '{totals,to_owner}')::int = 1,
  'one request, six steps, five hand-offs between agents, one for the superadmin');
select pg_temp.expect((select jsonb_object_agg((f ->> 'giver') || '>' || (f ->> 'taker'), f -> 'n') from jsonb_array_elements(:'a'::jsonb -> 'flow') f)
  = '{"person>dispatcher":1,"dispatcher>trust-safety":1,"trust-safety>support-desk":1,"support-desk>quality-gate":2,"quality-gate>support-desk":1,"quality-gate>owner":1}',
  'who handed work to whom');
select pg_temp.expect((select x -> 'checked' = '{"passed":1,"sent_back":1}' and x #>> '{work,done}' = '2' and x #>> '{work,first_try}' = '2' and (x ->> 'on')::boolean
  from jsonb_array_elements(:'a'::jsonb -> 'agents') x where x ->> 'key' = 'support-desk'), 'Sam: two drafts, one sent back by Vera');
select pg_temp.expect((select d ->> 'edited' = '1' and d ->> 'as_is' = '0' from jsonb_array_elements(:'a'::jsonb -> 'decided') d where d ->> 'type' = 'support.send'),
  'the superadmin changed the reply before approving');
select pg_temp.expect(jsonb_array_length(:'tr'::jsonb) = 1 and jsonb_array_length(:'tr'::jsonb #> '{0,steps}') = 7, 'the request is one piece of work with seven steps');
select pg_temp.expect(:'tr'::jsonb #>> '{0,steps,2,prompt}' = 'support-desk@2' and :'tr'::jsonb #>> '{0,steps,2,persona}' = '2026-12-28.1'
  and :'tr'::jsonb #> '{0,steps,2,result,tools}' = '["learning"]' and :'tr'::jsonb #> '{0,steps,3,result,findings}' = '["It misses the page."]',
  'each step says which prompt, persona and look-ups it used, and what the check found');
select pg_temp.expect(position('SECRETWORD' in :'tr') = 0 and position('SECRETWORD' in :'a') = 0 and position('draft for you' in :'tr') = 0
  and position('edited reply' in :'tr') = 0, 'never what the person wrote or what a reply says');
select pg_temp.expect(public.ops_admin_traces(7, 'finance-clerk', 20) = '[]' and jsonb_array_length(public.ops_admin_traces(7, 'quality-gate', 20)) = 1, 'the list can be kept to one agent');
select pg_temp.reset_user();
select pg_temp.expect(jsonb_array_length(:'a'::jsonb -> 'agents') = (select count(*) from ops.agents), 'every agent is listed, also with no work');

-- What is stuck, and why --------------------------------------------------------------------------------------------
select ops.task_create('assessment.exam', '{"course_title":"Stuck course"}', null, 'aa-1') as t1 \gset
select ops.task_create('support.notes', '{"standing":true}', null, 'aa-2') as t2 \gset
select pg_temp.expect(not exists (select 1 from ops.activity_stuck()), 'fresh work is not stuck');
update ops.agents set stopped_at = now(), last_error = 'all 1 task(s) failed' where key = 'assessment-designer';
select pg_temp.expect((select reason = 'agent_stopped' and detail = 'all 1 task(s) failed' and id = :t1 from ops.activity_stuck()), 'work for a stopped agent is stuck');
update ops.agents set stopped_at = null, enabled = false where key = 'assessment-designer';
select pg_temp.expect((select reason = 'agent_off' from ops.activity_stuck()), 'and for one that is switched off');
update ops.agents set enabled = true where key = 'assessment-designer';
update ops.tasks set state = 'running', attempts = 1, lease_until = now() - interval '1 minute' where id = :t1;
select pg_temp.expect((select reason = 'claim_over' from ops.activity_stuck()), 'a run that never came back');
update ops.tasks set state = 'failed', error = 'model reply failed checks twice' where id = :t1;
select pg_temp.expect((select reason = 'failed' and detail like 'model reply%' from ops.activity_stuck()), 'a task that used up its tries');

-- The exam writer reads the course reviewer's note -------------------------------------------------------------------
select ops.memory_put('course:f7000000-0000-4000-8000-000000000001', 'review', '{"passed":false,"findings":["Add content to every lesson."]}', null, 'agent:curriculum-reviewer');
select ops.memory_put('course:f7000000-0000-4000-8000-000000000002', 'review', '{"passed":true}', null, 'agent:curriculum-reviewer');
select ops.task_create('assessment.exam', '{"course_id":"f7000000-0000-4000-8000-000000000001"}', null, 'aa-3') as t3 \gset
select pg_temp.expect((select jsonb_array_length(m) = 1 and m #>> '{0,value,findings,0}' = 'Add content to every lesson.' from (select ops.task_context(:t3) -> 'memory' as m) x),
  'the exam writer sees the review of its own course, and no other');

-- No exam work before a lesson has text ------------------------------------------------------------------------------
insert into public.courses (id, slug, title, status, published_at) values ('f7000000-0000-4000-8000-000000000003', 'aa-empty', 'Empty course', 'published', now());
insert into public.course_modules (id, course_id, title, position) values ('f7000000-0000-4000-8000-000000000004', 'f7000000-0000-4000-8000-000000000003', 'Week 1', 1);
insert into public.lessons (id, course_id, module_id, slug, title, kind, position) values
  ('f7000000-0000-4000-8000-000000000005', 'f7000000-0000-4000-8000-000000000003', 'f7000000-0000-4000-8000-000000000004', 'one', 'Lesson one', 'article', 1),
  ('f7000000-0000-4000-8000-000000000006', 'f7000000-0000-4000-8000-000000000003', 'f7000000-0000-4000-8000-000000000004', 'quiz', 'Quiz one', 'quiz', 2);
select ops.scan_assessment();
select pg_temp.expect(not exists (select 1 from ops.tasks where idem_key like 'assess:%' and input ->> 'course_id' = 'f7000000-0000-4000-8000-000000000003'), 'an empty course is left alone');
insert into public.lesson_content (lesson_id, body_md) values ('f7000000-0000-4000-8000-000000000005', 'A model learns patterns from examples.');
select ops.scan_assessment();
select pg_temp.expect((select count(*) = 2 from ops.tasks where idem_key like 'assess:%' and input ->> 'course_id' = 'f7000000-0000-4000-8000-000000000003'),
  'once a lesson has text it gets its exam and its quiz questions');

-- Access -------------------------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect_error($$select public.ops_admin_activity(7)$$, 'a learner cannot see it');
select pg_temp.expect_error($$select public.ops_admin_traces(7, null, 5)$$, 'nor the pieces of work');
select pg_temp.reset_user();
select pg_temp.expect(not has_function_privilege('anon', 'public.ops_admin_activity(integer)', 'execute')
  and not has_function_privilege('anon', 'public.ops_admin_traces(integer, text, integer)', 'execute')
  and not has_function_privilege('authenticated', 'ops.activity_tasks(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'ops.activity_stuck()', 'execute')
  and not has_function_privilege('authenticated', 'ops.scan_assessment()', 'execute'), 'nobody else can call it');

do $$ begin raise notice 'AGENT ACTIVITY TESTS PASSED'; end $$;
rollback;
