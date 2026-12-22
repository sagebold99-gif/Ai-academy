-- Help desk for people (B11): admins list, answer and close help tickets; the inbox shows open ones; agent work on
-- a handled ticket stops; an agent reply can't overwrite a person's answer.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'hd-admin@test.in', '{"full_name":"Desk Admin"}'),
  ('00000000-0000-0000-0000-0000000000a2', 'hd-student@test.in', '{"full_name":"Ravi Learner"}'),
  ('00000000-0000-0000-0000-0000000000a3', 'hd-instructor@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin'),
  ('00000000-0000-0000-0000-0000000000a3', 'instructor');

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

delete from ops.tickets;

-- A student asks twice --------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select public.help_submit('Lesson video will not play', 'The video in lesson 2 does not load on my phone.') as t1 \gset
select public.help_submit('Invoice question', 'Can I get the invoice in my company name please?') as t2 \gset
select pg_temp.expect_error($q$select * from public.help_admin_tickets()$q$, 'a student cannot list tickets');
select pg_temp.expect_error(format($q$select public.help_admin_answer(%L, 'Hello there')$q$, :'t1'), 'a student cannot answer');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.expect_error($q$select * from public.help_admin_tickets()$q$, 'an instructor cannot list tickets');
select pg_temp.reset_user();

select pg_temp.expect((select count(*) = 2 from ops.tasks where type = 'intake.help' and state = 'queued'),
  'each ticket queued work for the Dispatcher');

-- The admin sees them ---------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select count(*) = 2 from public.help_admin_tickets() where status = 'open'), 'the admin lists open tickets');
select pg_temp.expect((select email = 'hd-student@test.in' and full_name = 'Ravi Learner' from public.help_admin_tickets()
                        where id = :'t1'), 'with who asked');
select pg_temp.expect((select count = 2 and href = '/admin/help' from public.ops_admin_inbox() where key = 'help-open'),
  'open help requests show in the inbox');
select pg_temp.expect_error($q$select * from public.help_admin_tickets('bogus')$q$, 'unknown status is refused');

-- Answer one ------------------------------------------------------------------
select pg_temp.expect_error(format($q$select public.help_admin_answer(%L, ' ')$q$, :'t1'), 'an empty answer is refused');
select public.help_admin_answer(:'t1', 'Try the lesson again on Wi-Fi; we also fixed the player today.');
select pg_temp.expect((select status = 'answered' and answer like 'Try the lesson%' from public.help_admin_tickets('answered')
                        where id = :'t1'), 'the ticket is answered');
select pg_temp.expect_error(format($q$select public.help_admin_answer(%L, 'Second answer')$q$, :'t1'),
  'a ticket is answered once');
select pg_temp.expect((select count = 1 from public.ops_admin_inbox() where key = 'help-open'), 'the inbox count drops');
select pg_temp.reset_user();

select pg_temp.expect((select state = 'cancelled' from ops.tasks where idem_key = 'ticket:' || :'t1'),
  'agent work on the answered ticket is cancelled');
select pg_temp.expect((select state = 'queued' from ops.tasks where idem_key = 'ticket:' || :'t2'),
  'agent work on the other ticket goes on');
select pg_temp.expect(exists (select 1 from public.audit_log where action = 'help.answered' and entity_id = :'t1'),
  'the answer is audited');
select pg_temp.expect(exists (select 1 from notify.outbox where idempotency_key = 'help-answered:' || :'t1'
                              and recipient = 'hd-student@test.in' and template = 'help_answered'),
  'an email is queued for the student');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.expect((select status = 'answered' and answer like 'Try the lesson%' from public.help_my_tickets() where id = :'t1'),
  'the student sees the answer');
select pg_temp.reset_user();

-- Close the other -------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.help_admin_close(:'t2');
select public.help_admin_close(:'t2');
select pg_temp.expect((select status = 'closed' from public.help_admin_tickets('all') where id = :'t2'), 'closing is idempotent');
select pg_temp.expect(not exists (select 1 from public.ops_admin_inbox() where key = 'help-open'), 'nothing open is left');
select public.help_admin_close(:'t1');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.expect((select status = 'closed' and answer is not null from public.help_my_tickets() where id = :'t1'),
  'an answer stays visible after the ticket is closed');
select pg_temp.reset_user();

-- An agent reply can't overwrite a person's answer -------------------------
set local session_replication_role = replica;
insert into ops.tasks (type, state, input, idem_key)
values ('support.send', 'approved', jsonb_build_object('ticket_id', :'t1', 'reply', 'Agent reply'), 'hd:send') returning id as send_id \gset
set local session_replication_role = origin;
select pg_temp.expect_error(format($q$select ops.apply_outward(%s, null)$q$, :send_id),
  'an approved agent reply is refused once a person handled the ticket');
select pg_temp.expect((select answer like 'Try the lesson%' from ops.tickets where id = :'t1'), 'the person''s answer stays');

-- Access ----------------------------------------------------------------------
select pg_temp.expect(not has_function_privilege('anon', 'public.help_admin_tickets(text, integer)', 'execute'),
  'anonymous visitors cannot list tickets');
select pg_temp.expect(not has_function_privilege('authenticated', 'ops.help_cancel_agent_work(uuid)', 'execute'),
  'the cancel helper is internal');

\echo HELP DESK TESTS PASSED
rollback;
