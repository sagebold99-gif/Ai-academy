-- Agent team version 2: departments, the task state machine, hand-off contracts, memory, superadmin, the approval
-- desk, help tickets, the Auditor, access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'rt-owner@test.in', '{"full_name":"Owner One"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'rt-admin2@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000f3', 'rt-student@test.in', '{"full_name":"Asha Learner"}'),
  ('00000000-0000-0000-0000-0000000000f4', 'rt-student2@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'admin'),
  ('00000000-0000-0000-0000-0000000000f2', 'admin');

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

update ops.settings set superadmin_id = null, last_audit = null;
delete from ops.tickets;

-- Departments and agents ------------------------------------------------------
select pg_temp.expect((select count(*) = 7 from ops.departments), 'seven departments');
select pg_temp.expect(not exists (select 1 from ops.agents where department is null), 'every agent belongs to a department');
select pg_temp.expect((select count(*) = 4 from ops.agents where key in ('dispatcher', 'quality-gate', 'auditor', 'support-desk')
                        and built and not enabled), 'the new runtime agents are built and start paused');
select pg_temp.expect((select department = 'student-success' and route = 'hub-private' from ops.agents where key = 'tutor'),
  'existing agents moved into departments with their model route');
select pg_temp.expect(not exists (select 1 from ops.task_types y join ops.agents a on a.key = y.agent where y.department is null),
  'every task type has a department');
update ops.agents set enabled = true where key in ('dispatcher', 'quality-gate', 'auditor', 'support-desk');

-- Superadmin ------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect_error($q$select public.ops_admin_claim_superadmin()$q$, 'a student cannot become the superadmin');
select pg_temp.expect(public.is_superadmin() is false, 'a student is not the superadmin');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.ops_admin_claim_superadmin();
select pg_temp.expect(public.is_superadmin(), 'the first admin who asks becomes the superadmin');
select pg_temp.expect((select is_me from public.ops_superadmin()), 'the superadmin sees it is them');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect_error($q$select public.ops_admin_claim_superadmin()$q$, 'a second admin cannot take it while there is one');
select pg_temp.expect(public.is_superadmin() is false, 'another admin is not the superadmin');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect_error($q$select public.ops_owner_hand_superadmin('00000000-0000-0000-0000-0000000000f3')$q$,
  'the superadmin can only hand it to an admin');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'ops.superadmin_set'), 'taking the role is audited');

-- Help tickets ----------------------------------------------------------------
select pg_temp.expect_error($q$select public.help_submit('Hello', 'I need some help please')$q$, 'help needs a signed-in person');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect_error($q$select public.help_submit('Hi', 'short')$q$, 'subject and message lengths are checked');
create temp table tk as select public.help_submit('  Can''t open   lesson 3 ', 'The video in lesson 3 of the RAG course does not load for me.') as id;
grant select on tk to authenticated, content_service;
select pg_temp.expect((select count(*) = 1 from public.help_my_tickets() where status = 'open' and answer is null
                        and subject = 'Can''t open lesson 3'), 'the person sees their open ticket, subject tidied');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f4');
select pg_temp.expect((select count(*) = 0 from public.help_my_tickets()), 'nobody else sees it');
select pg_temp.expect_error($q$select * from ops.tickets$q$, 'tickets cannot be read directly');
select pg_temp.expect_error($q$select * from ops.tasks$q$, 'tasks cannot be read directly');
select pg_temp.expect_error($q$select * from ops.task_claim('dispatcher', 5)$q$, 'people cannot claim agent work');
select pg_temp.reset_user();
select pg_temp.expect((select state = 'queued' and root_id = id and input ->> 'ticket_id' = (select id::text from tk)
                         from ops.tasks where type = 'intake.help'), 'a ticket makes one queued intake task for the Dispatcher');
select pg_temp.expect((select count(*) = 1 from ops.task_events e join ops.tasks t on t.id = e.task_id
                        where t.type = 'intake.help' and e.kind = 'created' and e.actor = 'user'), 'the creation is in the history');

-- The state machine guards itself -----------------------------------------------
select pg_temp.expect_error($q$update ops.tasks set state = 'done' where type = 'intake.help'$q$,
  'a task cannot jump from queued to done');
select pg_temp.expect_error($q$update ops.tasks set input = '{}' where type = 'intake.help'$q$, 'a task''s input never changes');
select pg_temp.expect_error($q$insert into ops.tasks (type, state, input, idem_key) values ('support.reply', 'done', '{}', 'x:1')$q$,
  'a task must start queued');
select pg_temp.expect_error($q$insert into ops.tasks (type, state, input, idem_key) values ('support.send', 'awaiting_owner', '{}', 'x:2')$q$,
  'an outward task needs a brief for the owner');
select pg_temp.expect_error($q$update ops.task_events set actor = 'owner'$q$, 'the history is append-only');
select pg_temp.expect_error($q$delete from ops.task_events$q$, 'the history cannot be deleted');

-- Worker: Dispatcher ----------------------------------------------------------
select pg_temp.as_worker();
select pg_temp.expect((select queued = 1 from ops.tasks_pending() where agent = 'dispatcher'), 'one task waits for the Dispatcher');
create temp table c1 as select * from ops.task_claim('dispatcher', 5);
select pg_temp.expect((select count(*) = 1 and min(attempts) = 1 from c1), 'the Dispatcher claims it');
select pg_temp.expect((select count(*) = 0 from ops.task_claim('dispatcher', 5)), 'a second runner gets nothing');
select pg_temp.expect((select count(*) = 0 from ops.task_claim('support-desk', 5)), 'other agents never see it');
select pg_temp.expect_error(format($q$select ops.task_finish(%s, '{}', '[{"type":"support.send","input":{}}]')$q$, (select id from c1)),
  'the Dispatcher may not hand off straight to an outward type');
select pg_temp.expect_error(format($q$select ops.task_finish(%s, '{}', '[]', '[{"scope":"team","key":"x","value":1}]')$q$, (select id from c1)),
  'the Dispatcher may not write team memory');
select pg_temp.expect((select cardinality(ops.task_finish(id,
    '{"category":"course","urgent":false,"_meta":{"prompt":"dispatch@1"}}',
    jsonb_build_array(jsonb_build_object('type', 'support.reply', 'input',
      (input || '{"category":"course","urgent":false}'))))) = 1 from c1), 'the Dispatcher hands the ticket to the Help desk');
select pg_temp.reset_user();
select pg_temp.expect((select state = 'done' from ops.tasks where type = 'intake.help'), 'the intake task is done');
-- The same hand-off again returns the same task (idempotent).
select pg_temp.expect((select ops.task_create('support.reply', '{}', (select id from c1), (select id from c1) || ':support.reply:')
                        = (select id from ops.tasks where type = 'support.reply')), 'a repeated hand-off returns the first task');

-- Memory for the Help desk ----------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect_error($q$select public.ops_owner_save_memory('dept:student-success', 'help.video', 'Clear the cache')$q$,
  'an admin who is not the superadmin cannot change memory');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect(public.ops_owner_save_memory('dept:student-success', 'help.video-not-loading',
  'If a lesson video does not load, refresh the page, then try another browser. Videos need a stable connection.') = 1,
  'the superadmin writes a help note (version 1)');
select pg_temp.expect(public.ops_owner_save_memory('dept:student-success', 'help.video-not-loading',
  'If a lesson video does not load, refresh the page and try another browser; tell us the lesson if it still fails.') = 2,
  'changing it makes version 2');
select pg_temp.expect_error($q$select public.ops_owner_save_memory('learner:00000000-0000-0000-0000-0000000000f3', 'x', 'nope')$q$,
  'per-learner memory is written by agents only');
select pg_temp.expect((select count(*) = 1 from public.ops_admin_memory() where written_by = 'owner'), 'the note is listed');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 from ops.task_events where kind = 'memory' and detail ->> 'key' = 'help.video-not-loading'),
  'every memory version is in the history');

-- Worker: Help desk -----------------------------------------------------------
select pg_temp.as_worker();
create temp table c2 as select * from ops.task_claim('support-desk', 5);
select pg_temp.expect((select count(*) = 1 from c2), 'the Help desk claims the reply task');
select pg_temp.expect((select jsonb_array_length(ctx -> 'chain') = 1 and ctx #>> '{chain,0,type}' = 'intake.help'
                          and ctx #>> '{memory,0,key}' = 'help.video-not-loading' and (ctx #>> '{memory,0,version}')::int = 2
                         from (select ops.task_context(id) as ctx from c2) x),
  'its context holds the chain and the help notes its type may read');
-- First attempt fails and goes back to the queue.
select pg_temp.expect((select ops.task_fail(id, 'model endpoint answered HTTP 429') = 'queued' from c2), 'a failed attempt is retried');
drop table c2;
create temp table c2 as select * from ops.task_claim('support-desk', 5);
select pg_temp.expect((select attempts = 2 from c2), 'the second attempt is counted');
select ops.task_finish(id, '{"confident":true,"_meta":{"prompt":"support-reply@1"}}',
  jsonb_build_array(jsonb_build_object('type', 'quality.check', 'input',
    input || '{"reply":"Hi Asha, please refresh the page and try another browser. If it still fails, tell us the lesson.","confident":true,"used_notes":["help.video-not-loading"]}')))
  from c2;

-- Worker: Quality gate --------------------------------------------------------
create temp table c3 as select * from ops.task_claim('quality-gate', 5);
select pg_temp.expect_error(format($q$select ops.task_finish(%s, '{"passed":true}', jsonb_build_array(jsonb_build_object('type','support.send','input','{"reply":"x"}'::jsonb)))$q$,
  (select id from c3)), 'an outward hand-off without a brief is refused');
select ops.task_finish(id, '{"passed":true,"findings":[]}', jsonb_build_array(jsonb_build_object('type', 'support.send', 'input',
    (input - 'used_notes') || '{"findings":[],"owner_brief":{"title":"Reply to Asha about lesson 3","summary":"Video does not load; reply suggests refresh and another browser.","risk":"low"}}')))
  from c3;
select pg_temp.reset_user();
select pg_temp.expect((select state = 'awaiting_owner' from ops.tasks where type = 'support.send'), 'the reply waits for the superadmin');
select pg_temp.expect((select count(*) = 0 from ops.tasks_pending() where queued > 0), 'no agent has anything queued');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect((select count = 1 and href = '/admin/approvals' from public.ops_admin_inbox() where key = 'agent-approvals'),
  'the inbox shows agent work to approve');
select pg_temp.reset_user();
select pg_temp.expect((select count(distinct root_id) = 1 from ops.tasks), 'the whole chain shares one root');

-- Deciding -------------------------------------------------------------------
select id as send_id, root_id from ops.tasks where type = 'support.send' \gset
select pg_temp.expect_error($q$update ops.tasks set state = 'approved', decided_by = '00000000-0000-0000-0000-0000000000f2' where type = 'support.send'$q$,
  'nobody but the superadmin can approve, even writing the table');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect((select count(*) = 1 from public.ops_admin_tasks('waiting', 50)), 'another admin can see the waiting work');
select pg_temp.expect_error(format($q$select public.ops_owner_decide(%s, 'approve')$q$, :send_id), 'another admin cannot approve it');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect_error($q$select * from public.ops_admin_tasks('waiting', 50)$q$, 'a student cannot see agent work');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect_error(format($q$select public.ops_owner_decide(%s, 'send_back')$q$, :send_id), 'sending back needs a note');
select pg_temp.expect(public.ops_owner_decide(:send_id, 'send_back',
  'Mention that they can reply with a screenshot.') = 'sent_back', 'the superadmin sends it back with a note');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 and count(*) filter (where state = 'queued' and input ->> 'owner_note' like 'Mention%'
                          and input ->> 'previous_reply' like 'Hi Asha%' and input ? 'ticket_id') = 1
                        from ops.tasks where type = 'support.reply'), 'a new reply task carries the note, the old reply and the ticket');

-- Round two through the same agents.
select pg_temp.as_worker();
select ops.task_finish(id, '{"confident":true}', jsonb_build_array(jsonb_build_object('type', 'quality.check', 'input',
    (input - 'owner_note' - 'previous_reply' - 'round') || '{"reply":"Hi Asha, please refresh the page and try another browser. You can also reply with a screenshot."}')))
  from ops.task_claim('support-desk', 5);
select ops.task_finish(id, '{"passed":true,"findings":[]}', jsonb_build_array(jsonb_build_object('type', 'support.send', 'input',
    input || '{"findings":[],"owner_brief":{"title":"Reply to Asha about lesson 3","summary":"Second draft with the screenshot line.","risk":"low"}}')))
  from ops.task_claim('quality-gate', 5);
select pg_temp.reset_user();
select id as send2_id from ops.tasks where type = 'support.send' and state = 'awaiting_owner' \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect(public.ops_owner_decide(:send2_id, 'approve',
  null, '{"reply":"Hi Asha, please refresh the page and try another browser. You can also reply with a screenshot of the error."}') = 'approved',
  'the superadmin approves an edited reply');
select pg_temp.expect_error(format($q$select public.ops_owner_decide(%s, 'approve')$q$, :send2_id), 'an approved task cannot be approved twice');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect((select status = 'answered' and answer like '%screenshot of the error.' from public.help_my_tickets()),
  'the person sees the approved answer');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'help_answered' and recipient = 'rt-student@test.in'),
  'one email tells them there is an answer');
select pg_temp.expect((select (output ->> 'edited')::boolean from ops.tasks where type = 'support.send' and state = 'approved'),
  'the task records that the owner edited the text');
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'ops.task_approved')
                      and (select count(*) = 1 from public.audit_log where action = 'ops.task_sent_back'), 'decisions are audited');

-- Failing for good, and retry ----------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f4');
select public.help_submit('Billing question', 'Was I charged twice for the RAG course this month?');
select pg_temp.as_worker();
select ops.task_fail(id, 'boom') from ops.task_claim('dispatcher', 5);
select ops.task_fail(id, 'boom') from ops.task_claim('dispatcher', 5);
select pg_temp.expect((select ops.task_fail(id, 'boom') = 'failed' from ops.task_claim('dispatcher', 5)),
  'after the last attempt the task fails');
select pg_temp.reset_user();
select id as failed_id from ops.tasks where state = 'failed' \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect((select count = 1 from public.ops_admin_inbox() where key = 'tasks-failed'), 'failed tasks show in the inbox');
select pg_temp.expect(public.ops_owner_decide(:failed_id, 'retry') = 'queued',
  'the superadmin can try a failed task again');
select pg_temp.reset_user();

-- A claim that runs out goes back to the queue.
select pg_temp.as_worker();
create temp table c4 as select * from ops.task_claim('dispatcher', 5);
select pg_temp.reset_user();
update ops.tasks set lease_until = now() - interval '1 minute' where id = (select id from c4);
select pg_temp.as_worker();
select pg_temp.expect((select count(*) = 1 and min(attempts) = 2 from ops.task_claim('dispatcher', 5)),
  'a task whose claim ran out is claimed again');

-- Auditor --------------------------------------------------------------------
select pg_temp.expect(ops.audit_run() = 0, 'the Auditor finds nothing wrong');
select pg_temp.reset_user();
select pg_temp.expect((select (last_audit ->> 'problems')::int = 0 and last_audit_at is not null from ops.settings),
  'the Auditor''s result is stored');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect(not exists (select 1 from public.ops_admin_inbox() where key = 'audit-problems'), 'a clean audit adds no inbox line');
select pg_temp.reset_user();

-- Admin lists -------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect((select count(*) = 7 from public.ops_admin_departments()), 'admins see the departments');
select pg_temp.expect((select count(*) = 26 from public.ops_admin_agents()), 'admins see all 26 agents');
select pg_temp.expect((select count(*) > 0 from public.ops_admin_task_events(:root_id)),
  'admins can read a chain''s history');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect_error($q$select * from public.ops_admin_agents()$q$, 'a student cannot list agents');
select pg_temp.expect_error($q$select * from public.ops_admin_memory()$q$, 'a student cannot read memory');
select pg_temp.reset_user();

select pg_temp.expect(not has_function_privilege('anon', 'public.help_submit(text, text)', 'execute'), 'signed-out visitors cannot file tickets');
select pg_temp.expect(not has_function_privilege('authenticated', 'ops.task_finish(bigint, jsonb, jsonb, jsonb)', 'execute'),
  'people cannot finish agent work');

\echo RUNTIME TESTS PASSED
rollback;
