-- Bug B28: a holding reply (the Help desk wasn't confident) keeps the ticket open; a confident one answers it.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b8', 'hold-student@test.in', '{"full_name":"Meera Learner"}');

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

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b8');
select public.help_submit('Refund for the RAG course', 'I paid twice by mistake, can you refund one payment?') as t1 \gset
select public.help_submit('Where is lesson 3 notes', 'I cannot find the notes for lesson 3 of the free course.') as t2 \gset
select pg_temp.reset_user();

-- A holding reply ---------------------------------------------------------------
select ops.task_create('support.send', jsonb_build_object('ticket_id', :'t1', 'subject', 'Refund for the RAG course',
  'reply', 'Hi Meera, our team is looking into your request and will reply soon. The AI Academy team', 'confident', false, 'owner_brief', jsonb_build_object('title', 'Reply to Meera', 'summary', 'Holding reply', 'risk', 'low')),
  null, 'hold-test-1') as h1 \gset
select pg_temp.expect((ops.apply_outward(:h1, null) ->> 'holding')::boolean, 'a not-confident reply is a holding reply');
select pg_temp.expect((select status = 'open' and answered_at is null and answer like '%looking into%' from ops.tickets where id = :'t1'),
  'the ticket stays open, with the holding reply saved');
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'help_holding' and recipient = 'hold-student@test.in'),
  'the person gets a "we are looking into it" email');
select pg_temp.expect((select count(*) = 0 from notify.outbox where template = 'help_answered' and recipient = 'hold-student@test.in'),
  'and no "we have answered" email');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b8');
select pg_temp.expect((select status = 'open' and answer like '%looking into%' from public.help_my_tickets() where id = :'t1'),
  'the person sees the holding reply on an open ticket');
select pg_temp.reset_user();

-- A confident reply still answers -------------------------------------------------
select ops.task_create('support.send', jsonb_build_object('ticket_id', :'t2', 'subject', 'Where is lesson 3 notes',
  'reply', 'Hi Meera, the notes are under the video, in the Resources tab. The AI Academy team', 'confident', true, 'owner_brief', jsonb_build_object('title', 'Reply to Meera', 'summary', 'Notes answer', 'risk', 'low')),
  null, 'hold-test-2') as h2 \gset
select pg_temp.expect(not (ops.apply_outward(:h2, null) ->> 'holding')::boolean, 'a confident reply is not a holding reply');
select pg_temp.expect((select status = 'answered' and answered_at is not null from ops.tickets where id = :'t2'), 'that ticket is answered');
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'help_answered' and recipient = 'hold-student@test.in'),
  'with the usual "we have answered" email');

rollback;
