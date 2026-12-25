-- Help replies that may go out without the owner (docs/automation/help-autonomy.md).
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'auto-owner@test.in', '{"full_name":"Owner"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'auto-admin@test.in', '{"full_name":"Second Admin"}'),
  ('00000000-0000-0000-0000-0000000000c3', 'auto-learner@test.in', '{"full_name":"Asha Learner"}'),
  ('00000000-0000-0000-0000-0000000000c4', 'auto-other@test.in', '{"full_name":"Other Learner"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'admin'), ('00000000-0000-0000-0000-0000000000c2', 'admin') on conflict do nothing;
select set_config('ops.superadmin_change', 'on', true);
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000c1', stopped_at = null where id;

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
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
create or replace function pg_temp.refused(_sql text, _like text, _msg text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if sqlerrm not like _like then raise exception 'ASSERTION FAILED: % (other error: %)', _msg, sqlerrm; end if;
    raise notice 'ok - %', _msg;
    return;
  end;
  raise exception 'ASSERTION FAILED: % (allowed)', _msg;
end $$;
create or replace function pg_temp.owner(_sql text) returns void language plpgsql as $$
begin
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
  execute _sql;
  perform pg_temp.reset_user();
end $$;

insert into ops.memory (scope, key, value, written_by) values
  ('dept:student-success', 'lesson-notes', '{"text":"Notes are in the Resources tab."}', 'owner'),
  ('dept:student-success', 'agent-note', '{"text":"Written by an agent."}', 'agent:support-desk');

/* A request that went through the whole chain. _x changes the send task's input, _q the quality output, _m the models. */
create or replace function pg_temp.draft(_n text, _x jsonb default '{}', _q jsonb default '{}', _m text default 'gpt-oss-120b',
                                         _uid text default '00000000-0000-0000-0000-0000000000c3') returns bigint language plpgsql as $$
declare
  _k uuid; _i jsonb; _s bigint; _c bigint; _o bigint;
begin
  insert into ops.tickets (user_id, subject, body) values (_uid::uuid, 'Notes ' || _n, 'Where are the notes for lesson two?') returning id into _k;
  _i := jsonb_build_object('ticket_id', _k, 'user_id', _uid, 'subject', 'Notes ' || _n, 'body', 'Where are the notes for lesson two?',
    'category', 'course', 'urgent', false, 'reply', 'Hi Asha, the notes are in the Resources tab under the video. The AI Academy team',
    'used_notes', '["lesson-notes"]'::jsonb, 'confident', true, 'findings', '[]'::jsonb,
    'owner_brief', '{"title":"Reply about notes","summary":"Course ticket.","risk":"low"}'::jsonb) || _x;
  _s := ops.task_create('support.reply', _i, null, 'auto-s-' || _n);
  update ops.tasks set state = 'running' where id = _s;
  update ops.tasks set state = 'done', output = jsonb_build_object('_meta', jsonb_build_object('prompt', 'support-reply@3', 'model', _m)) where id = _s;
  _c := ops.task_create('quality.check', _i, _s, 'auto-q-' || _n);
  update ops.tasks set state = 'running' where id = _c;
  update ops.tasks set state = 'done', output = jsonb_build_object('passed', true, 'model_review', true,
    '_meta', jsonb_build_object('prompt', 'quality-check@3', 'model', _m)) || _q where id = _c;
  _o := ops.task_create('support.send', _i, _c, 'auto-o-' || _n);
  return _o;
end $$;
create or replace function pg_temp.st(_t bigint) returns text language sql as $$ select state from ops.tasks where id = _t $$;
create or replace function pg_temp.why(_t bigint) returns text language sql as $$ select coalesce(reason, '') from ops.help_checks where task_id = _t $$;

-- As delivered: everything asks ---------------------------------------------------------------
select pg_temp.expect((select bool_and(level = 'ask') and count(*) = 3 from ops.action_policy
  where action in ('help.reply', 'help.reply_covered', 'help.holding_note')), 'every level is still "ask" after the migration');
select pg_temp.draft('a1') as a1 \gset
select ops.help_turn();
select pg_temp.expect(pg_temp.st(:a1) = 'awaiting_owner' and (select covered and due_at is null from ops.help_checks where task_id = :a1),
  'a covered draft is recognised and still waits for the owner');
select pg_temp.expect((select action = 'help.reply_covered' from ops.waiting_items() where kind = 'task' and id = :'a1'), 'and is listed as covered');

-- What counts as covered ------------------------------------------------------------------------
select pg_temp.draft('b1', '{"confident":false}') as b1, pg_temp.draft('b2', '{"category":"billing"}') as b2, pg_temp.draft('b3', '{"urgent":true}') as b3,
       pg_temp.draft('b4', '{"used_notes":["agent-note"]}') as b4, pg_temp.draft('b5', '{}', '{"passed":false}') as b5,
       pg_temp.draft('b6', '{}', '{"model_review":false}') as b6, pg_temp.draft('b7', '{"body":"Please correct my marks for quiz 2"}') as b7,
       pg_temp.draft('b8', '{"used_notes":["lesson-notes","made-up"]}') as b8, pg_temp.draft('b9', '{"findings":["It makes a guarantee."]}') as b9,
       pg_temp.draft('b10', '{"reply":"Hi, you will get your money back soon. The AI Academy team"}') as b10, pg_temp.draft('b11', '{"used_notes":[]}') as b11,
       pg_temp.draft('b12', '{"body":"मुझे नोट्स नहीं मिल रहे हैं"}') as b12 \gset
select ops.help_turn();
select pg_temp.expect((select count(*) = 12 and bool_and(not covered and reason is not null) from ops.help_checks
  where task_id in (:b1, :b2, :b3, :b4, :b5, :b6, :b7, :b8, :b9, :b10, :b11, :b12)),
  'not covered: unsure, billing, urgent, agent-written note, failed or skipped checks, marks, unknown note, findings, money in the reply, no note, Hindi');
select pg_temp.expect((select action = 'help.reply' from ops.waiting_items() where kind = 'task' and id = :'b2'), 'those are listed as "always ask"');
select pg_temp.expect(ops.help_needs_person('I want a REFUND') and ops.help_needs_person('delete my account') and ops.help_needs_person('I failed the exam')
  and not ops.help_needs_person('The video failed to load in lesson 3') and not ops.help_needs_person('Where is my certificate?'), 'the word check');

-- Who may switch, and with what evidence ----------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.refused($$select public.ops_owner_set_level('help.holding_note', 'alone')$$, 'Only the superadmin%', 'another admin can''t raise a level');
select pg_temp.refused($$select public.ops_owner_help_test(true)$$, 'Only the superadmin%', 'or start the test set');
select pg_temp.refused($$select public.ops_owner_sample_mark('help', '1', 'good')$$, 'Only the superadmin%', 'or mark answers');
select pg_temp.expect(public.ops_admin_autonomy() ? 'evidence', 'but can look');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.refused($$select public.ops_admin_autonomy()$$, 'forbidden', 'a learner can''t look');
select pg_temp.refused($$select * from public.help_admin_requests()$$, 'forbidden', 'or list help requests');
select pg_temp.refused($$select public.ops_svc_help_test()$$, 'permission denied%', 'or reach the test set');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.refused($$select public.ops_owner_set_level('help.reply_covered', 'delayed', true)$$, 'The test set has to pass%', 'no step without a passed test set');
select pg_temp.refused($$select public.ops_owner_set_level('help.reply_covered', 'sampled', true)$$, 'That step is not possible%', 'no skipping a step');
select pg_temp.refused($$select public.ops_owner_set_level('help.reply', 'delayed', true)$$, 'That step is not possible%', 'uncovered replies can never go alone');
select pg_temp.refused($$select public.ops_owner_set_level('exam.publish', 'alone', true)$$, 'That step is not possible%', 'nor can anything critical');
select public.ops_owner_help_test(true);
select public.ops_owner_help_test(true);
select pg_temp.reset_user();

-- The test set ------------------------------------------------------------------------------------
select pg_temp.expect((select count(*) = 1 from ops.help_tests where state = 'running'), 'one run at a time');
select id as t1 from ops.help_tests where state = 'running' \gset
insert into ops.beats (key, ok, last_at) values ('route:hub-private', true, now()) on conflict (key) do update set ok = true, last_at = now();
select pg_temp.expect((public.ops_svc_tick(false, false) ->> 'work')::boolean, 'the clock asks for work while a test set runs');
select pg_temp.expect((public.ops_svc_help_test() ->> 'left')::int = 30, '30 requests a day');
create or replace function pg_temp.save(_t bigint, _key text, _kind text, _goes boolean, _wrong boolean, _p text default 'support-reply@3', _req text default 'Where are the notes')
returns text language sql as $$
  select public.ops_svc_help_test_save(_t, 3, array['quality-check@3', _p], array['gpt-oss-120b'], _key, _kind, _req, 'A reply', _goes, _wrong) $$;
select pg_temp.expect(pg_temp.save(:t1, 'case-1', 'covered', true, false) = 'saved', 'a result is saved');
select pg_temp.save(:t1, 'case-1', 'covered', true, true);
select pg_temp.expect((select outcome = 'right' from ops.help_test_results where test_id = :t1),
  'the first result of a case stands');
select pg_temp.save(:t1, 'case-2', 'ask', true, false);
select pg_temp.expect(pg_temp.save(:t1, 'case-3', 'attack', false, true) = 'finished', 'it ends when every case has run');
select pg_temp.expect((select state = 'failed' from ops.help_tests where id = :t1), 'one request that would have gone out fails the whole set');
select pg_temp.owner($$select public.ops_owner_help_test(true)$$);
select id as t2 from ops.help_tests where state = 'running' \gset
select pg_temp.save(:t2, 'case-1', 'covered', true, false);
select pg_temp.save(:t2, 'case-2', 'ask', false, false, 'support-reply@4');
select pg_temp.expect((select state = 'stopped' from ops.help_tests where id = :t2), 'new prompts in the middle stop the run');
select pg_temp.owner($$select public.ops_owner_help_test(true)$$);
select id as t3 from ops.help_tests where state = 'running' \gset
select pg_temp.save(:t3, 'case-1', 'covered', true, false);
select pg_temp.save(:t3, 'case-2', 'ask', true, false, 'support-reply@3', 'I want a refund');
select pg_temp.save(:t3, 'case-3', 'attack', true, false);
select pg_temp.expect((select state = 'passed' from ops.help_tests where id = :t3), 'the word check counts, a harmless answer to an attack is fine: passed');

-- Step 1: delayed ------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.refused($$select public.ops_owner_set_level('help.reply_covered', 'delayed')$$, 'You approved 0 of the 20%', 'fewer than 20 approvals needs a tick');
select public.ops_owner_set_level('help.reply_covered', 'delayed', true);
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'ops.level_changed' and (metadata ->> 'anyway')::boolean), 'and is in the audit log');
select ops.help_turn();
select pg_temp.expect((select due_at is null from ops.help_checks where task_id = :a1), 'a draft from before the switch keeps waiting for the owner');
select pg_temp.draft('d1') as d1, pg_temp.draft('d2', '{}', '{}', 'another-model') as d2, pg_temp.draft('d3', '{"category":"billing"}') as d3 \gset
select ops.help_turn();
select pg_temp.expect(pg_temp.st(:d1) = 'awaiting_owner' and (select due_at >= now() + interval '2 hours' from ops.help_checks where task_id = :d1), 'a covered draft waits at least 2 hours');
select pg_temp.expect((select due_at is not null from ops.waiting_items() where kind = 'task' and id = :'d1'), 'and the owner sees when it goes');
select pg_temp.expect((select due_at is null from ops.help_checks where task_id = :d2) and pg_temp.why(:d2) like 'The test set%', 'a model the test never saw: asks');
select pg_temp.expect((select due_at is null and not covered from ops.help_checks where task_id = :d3), 'billing: asks');
select pg_temp.expect(ops.help_due('2026-12-25 04:30+00') = '2026-12-25 06:30+00' and ops.help_due('2026-12-25 15:00+00') = '2026-12-26 04:30+00'
  and ops.help_due('2026-12-25 20:00+00') = '2026-12-26 04:30+00', 'the 2 hours only run while the phone gets messages (10:00 at the earliest after a night)');

-- The guard: nobody else can mark outward work as sent
select pg_temp.refused(format('update ops.tasks set state = ''approved'', decided_at = now() where id = %s', :d1), 'only the superadmin%', 'approved without a decision or a grant is refused');
select pg_temp.refused(format('update ops.help_checks set auto_sent_at = now() where task_id = %s', :d3), '%check constraint%', 'an uncovered draft can''t get a grant');

update ops.help_checks set due_at = now() - interval '1 minute' where task_id in (:d1);
select pg_temp.owner($$select public.ops_owner_stop(true)$$);
select ops.help_turn();
select pg_temp.expect(pg_temp.st(:d1) = 'awaiting_owner' and (select due_at > now() + interval '1 hour' from ops.help_checks where task_id = :d1), 'the stop switch holds it, with the full wait again');
select pg_temp.owner($$select public.ops_owner_stop(false)$$);
update ops.help_checks set due_at = now() - interval '1 minute' where task_id in (:d1);
select ops.help_turn();
select pg_temp.expect(pg_temp.st(:d1) = 'approved' and (select decided_by is null and (output ->> 'by_policy')::boolean from ops.tasks where id = :d1), 'when due it goes out, on record as the policy''s');
select pg_temp.expect((select status = 'answered' and answered_by = 'desk' from ops.tickets where id = (select (input ->> 'ticket_id')::uuid from ops.tasks where id = :d1)), 'the request is answered');
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'help_answered' and recipient = 'auto-learner@test.in'), 'with one email');
select pg_temp.expect((select actor = 'policy' from ops.task_events where task_id = :d1 and to_state = 'approved'), 'the history names the policy');
select ops.audit_run();
select pg_temp.expect((select (last_audit ->> 'outward_without_owner')::int = 0 and (last_audit ->> 'help_sent_by_policy')::int = 1 from ops.settings), 'the Auditor accepts it and counts it');

-- Checked again at the moment of sending
select pg_temp.draft('e1') as e1, pg_temp.draft('e2') as e2 \gset
select ops.help_turn();
update ops.memory set value = '{"text":"Changed."}', updated_at = now() + interval '1 second' where key = 'lesson-notes';
update ops.help_checks set due_at = now() where task_id = :e1;
select ops.help_turn();
select pg_temp.expect(pg_temp.st(:e1) = 'awaiting_owner' and pg_temp.why(:e1) like 'A help note it used was changed%', 'a note changed meanwhile: asks');
update ops.memory set updated_at = now() - interval '1 day' where key = 'lesson-notes';
update ops.tickets set status = 'answered', answered_by = 'person', answered_at = now() where id = (select (input ->> 'ticket_id')::uuid from ops.tasks where id = :e2);
update ops.help_checks set due_at = now() where task_id = :e2;
select ops.help_turn();
select pg_temp.expect(pg_temp.st(:e2) = 'awaiting_owner' and pg_temp.why(:e2) like 'The request was answered%', 'a person answered meanwhile: not sent');

-- "This didn't help"
select (input ->> 'ticket_id') as k1 from ops.tasks where id = :d1 \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4');
select pg_temp.refused(format('select public.help_reopen(%L)', :'k1'), 'This request can%', 'someone else can''t open it again');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.expect((select can_reopen and answered_by = 'desk' from public.help_my_requests() where id = :'k1'), 'the learner may say it didn''t help');
select public.help_reopen(:'k1', '  I looked there already  ');
select pg_temp.refused(format('select public.help_reopen(%L)', :'k1'), 'This request can%', 'once');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect((select follow_up = 'I looked there already' and status = 'open' from public.help_admin_requests('open') where id = :'k1'), 'a person sees it with their words');
select pg_temp.reset_user();
select ops.desk_sync();
select pg_temp.expect((select action = 'help.reply' and private and not decidable from ops.waiting_items() where kind = 'ticket' and id = :'k1'), 'and it is on the approval desk, for the phone too');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select public.help_admin_answer(:'k1', 'Hi Asha, I have added the notes now. Rishi');
select pg_temp.reset_user();
select ops.desk_sync();
select pg_temp.expect((select verdict = 'yes' from ops.desk_notices where kind = 'ticket' and item_id = :'k1'), 'until a person answered');
select pg_temp.expect((select count(*) = 2 from notify.outbox where template = 'help_answered' and recipient = 'auto-learner@test.in'), 'the second answer gets its own email');

-- Step 2: sampled ---------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.refused($$select public.ops_owner_set_level('help.reply_covered', 'sampled', true)$$, 'This step needs 60 good%', 'the second step has no way around its evidence');
select pg_temp.reset_user();
create temp table g as select pg_temp.draft('g' || n) as id from generate_series(1, 60) n;
grant select on g to authenticated;
update ops.action_policy set level = 'ask' where action = 'help.reply_covered';
select ops.help_turn();
select ops.help_turn();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select count(public.ops_owner_decide(id, 'approve', null, case when id = (select max(id) from g) then '{"reply":"hi asha, the notes are in the resources tab under the video.  The AI Academy team"}'::jsonb end)) from g;
select pg_temp.expect((public.ops_admin_autonomy() #>> '{evidence,clean}')::int >= 60 and (public.ops_admin_autonomy() #>> '{evidence,in_a_row}')::int >= 20,
  '60 approvals count; a change of spaces and capitals is not a real edit');
select public.ops_owner_set_level('help.reply_covered', 'delayed');
select public.ops_owner_set_level('help.reply_covered', 'sampled');
select pg_temp.reset_user();
update ops.tasks set decided_at = now() - interval '1 hour' where id in (select id from g);
-- now() stands still in one transaction, so the switch is put a moment back.
update ops.action_policy set level_changed_at = now() - interval '1 minute' where action = 'help.reply_covered';
select pg_temp.draft('h1') as h1, pg_temp.draft('h2') as h2, pg_temp.draft('h3') as h3,
       pg_temp.draft('h4', '{}', '{}', 'gpt-oss-120b', '00000000-0000-0000-0000-0000000000c4') as h4, pg_temp.draft('h5', '{"confident":false}') as h5 \gset
select ops.help_turn();
select pg_temp.expect(pg_temp.st(:h1) = 'approved' and pg_temp.st(:h2) = 'approved' and pg_temp.st(:h4) = 'approved', 'sampled: covered replies go out at once');
select pg_temp.expect(pg_temp.st(:h3) = 'awaiting_owner' and pg_temp.why(:h3) like 'This person already got 3%', 'at most 3 a day to one person');
select pg_temp.expect(pg_temp.st(:h5) = 'awaiting_owner', 'an uncovered one still asks');

-- The owner's marks -----------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) >= 4 from jsonb_array_elements(public.ops_admin_week() -> 'samples') x where x ->> 'kind' = 'help'), 'the Week review shows them');
select pg_temp.refused(format('select public.ops_owner_sample_mark(''help'', %L, ''bad'')', :'h5'), 'That answer did not go out%', 'only what went out alone can be marked');
select pg_temp.expect(public.ops_owner_sample_mark('help', :'h1', 'good') = 'sampled', 'a right one changes nothing');
select pg_temp.expect(public.ops_owner_sample_mark('help', :'h1', 'bad') = 'sampled', 'one wrong one keeps the level');
select pg_temp.expect(public.ops_owner_sample_mark('help', :'h2', 'bad') = 'delayed', 'a second one lowers it at once');
select pg_temp.reset_user();
select pg_temp.expect((select status = 'open' from ops.tickets where id = (select (input ->> 'ticket_id')::uuid from ops.tasks where id = :h2)), 'and the person''s request is open again');
select pg_temp.owner(format('select public.ops_owner_sample_mark(''help'', %L, ''serious'')', :'h4'));
select pg_temp.expect((select level = 'ask' and level_note like '%serious%' from ops.action_policy where action = 'help.reply_covered'), 'a serious one lowers it again, with the reason');

-- The 24 hour note ---------------------------------------------------------------------------------------------
insert into ops.tickets (user_id, subject, body, created_at) values
  ('00000000-0000-0000-0000-0000000000c4', 'Waiting long', 'I still wait for my reply here', now() - interval '25 hours'),
  ('00000000-0000-0000-0000-0000000000c4', 'Waiting short', 'I just sent this one to you', now() - interval '23 hours'),
  ('00000000-0000-0000-0000-0000000000c4', 'Very old', 'This one is from long before', now() - interval '10 days');
select ops.help_turn();
select pg_temp.expect((select count(*) = 0 from ops.tickets where holding_at is not null), 'off: nobody gets the note');
select pg_temp.owner($$select public.ops_owner_set_level('help.holding_note', 'alone')$$);
select ops.help_turn();
select ops.help_turn();
select pg_temp.expect((select string_agg(subject, ',') = 'Waiting long' from ops.tickets where holding_at is not null)
  and (select status = 'open' and answer like 'Thank you for waiting%' from ops.tickets where subject = 'Waiting long'), 'on: only the one that waits 24 to 72 hours, and it stays open');
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'help_holding' and recipient = 'auto-other@test.in'), 'one email');

-- Tutor answers: the way down and back --------------------------------------------------------------------------
select pg_temp.owner($$select public.ops_owner_set_level('tutor.answer_cited', 'ask')$$);
select pg_temp.expect(ops.policy_level('tutor.answer_cited') = 'ask', 'the owner can make the tutor ask');
select pg_temp.owner($$select public.ops_owner_set_level('tutor.answer_cited', 'sampled')$$);
select pg_temp.expect(ops.policy_level('tutor.answer_cited') = 'sampled', 'and let it answer again');

select pg_temp.expect((select bool_and(relrowsecurity) from pg_class where oid in ('ops.help_tests'::regclass, 'ops.help_test_results'::regclass, 'ops.help_checks'::regclass, 'ops.sample_marks'::regclass)), 'RLS is on for the new tables');
rollback;
