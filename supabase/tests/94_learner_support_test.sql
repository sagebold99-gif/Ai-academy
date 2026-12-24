-- Learner support (market gap report): course discussion and 1:1 session requests.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'ls-admin@test.in', '{"full_name":"Support Admin"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'ls-paid@test.in', '{"full_name":"Asha Verma"}'),
  ('00000000-0000-0000-0000-0000000000c3', 'ls-free@test.in', '{"full_name":"Kiran Das"}'),
  ('00000000-0000-0000-0000-0000000000c4', 'ls-outsider@test.in', '{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000c1', 'admin');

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

select id as free_course from public.courses where slug = 'intro-to-llm-engineering' \gset
select id as paid_course from public.courses where slug = 'shipping-rag-to-production' \gset
select id as other_course from public.courses where slug = 'agentic-system-design' \gset
-- 1:1 sessions come with the live cohort (20261226300000_course_tiers.sql); before that, with any paid course.
insert into public.enrollments (user_id, course_id, source) values
  ('00000000-0000-0000-0000-0000000000c2', :'paid_course', 'purchase'),
  ('00000000-0000-0000-0000-0000000000c2', :'free_course', 'free'),
  ('00000000-0000-0000-0000-0000000000c3', :'free_course', 'free');
delete from notify.outbox where template in ('discussion_answered', 'session_request_updated');
update public.enrollments set tier = 'cohort'
 where user_id = '00000000-0000-0000-0000-0000000000c2' and course_id = :'paid_course';

-- Discussion: who can join --------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4');
select pg_temp.expect_error(format($q$select public.discussion_threads(%L)$q$, :'free_course'), 'a person not enrolled cannot read the discussion');
select pg_temp.expect_error(format($q$select public.discussion_post(%L, 'How do I chunk PDFs?', 'Tables break when I split by tokens.')$q$, :'free_course'),
  'or post in it');
select pg_temp.expect_error($q$select * from public.course_threads$q$, 'the tables are closed');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.expect_error(format($q$select public.discussion_post(%L, 'Hi', 'Too short title')$q$, :'free_course'), 'a too-short title is refused');
select public.discussion_post(:'free_course', 'How do I chunk PDFs with tables?', 'Tables break when I split by tokens. What works better?') as q1 \gset
select pg_temp.expect((select (x -> 'threads' -> 0 ->> 'author') = 'Kiran D.' and (x -> 'threads' -> 0 ->> 'mine')::boolean
                         and not (x ->> 'can_moderate')::boolean
                       from public.discussion_threads(:'free_course') x), 'the learner sees the question, with a short name');
select pg_temp.reset_user();

-- Another learner replies: still open
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select public.discussion_reply(:'q1', 'I keep tables whole and embed a summary of each.');
select pg_temp.expect((select x -> 'thread' ->> 'status' = 'open' and jsonb_array_length(x -> 'replies') = 1
                       from public.discussion_thread(:'q1') x), 'a learner reply keeps the question open');
select pg_temp.expect_error(format($q$select public.discussion_moderate(%L, null, 'pin')$q$, :'q1'), 'a learner cannot moderate');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) = 1 from public.discussion_admin_open()), 'the admin sees one open question');
select pg_temp.expect((select count = 1 and href = '/admin/discussions' from public.ops_admin_inbox() where key = 'discussion-open'),
  'open questions show in the inbox');
select public.discussion_reply(:'q1', 'Use a layout-aware parser and keep each table as one chunk.') as staff_reply \gset
select pg_temp.expect((select x -> 'thread' ->> 'status' = 'answered' and (x -> 'replies' -> 1 ->> 'by_staff')::boolean
                       from public.discussion_thread(:'q1') x), 'a staff reply marks it answered');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'discussion_answered' and recipient = 'ls-free@test.in'),
  'the person who asked gets one email');

-- Moderation
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.discussion_moderate(:'q1', null, 'pin');
select public.discussion_moderate(null, :'staff_reply', 'hide');
select pg_temp.expect_error(format($q$select public.discussion_moderate(%L, null, 'delete')$q$, :'q1'), 'unknown action refused');
select public.discussion_moderate(:'q1', null, 'hide');
select pg_temp.expect((select jsonb_array_length(x -> 'threads') = 1 from public.discussion_threads(:'free_course') x), 'moderators still see hidden questions');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.expect((select jsonb_array_length(x -> 'threads') = 0 from public.discussion_threads(:'free_course') x), 'learners do not');
select pg_temp.expect_error(format($q$select public.discussion_thread(%L)$q$, :'q1'), 'nor can they open it');
select pg_temp.expect_error(format($q$select public.discussion_reply(%L, 'Hello again')$q$, :'q1'), 'nor reply to it');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 3 from public.audit_log where action in ('discussion.pin', 'discussion.hide')), 'moderation is audited');

-- 1:1 sessions --------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.expect((select not (public.session_request_mine() ->> 'eligible')::boolean), 'a free-course learner is not eligible');
select pg_temp.expect_error($q$select public.session_request_submit('mock_interview', null, 'Prepare for ML engineer interviews', null)$q$,
  'and cannot request a session');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect((select (public.session_request_mine() ->> 'eligible')::boolean), 'a paid (cohort) learner is eligible');
select pg_temp.expect_error($q$select public.session_request_submit('massage', null, 'Prepare for ML engineer interviews', null)$q$, 'unknown type refused');
select pg_temp.expect_error(format($q$select public.session_request_submit('capstone_review', %L, 'Review my design doc please', null)$q$,
  :'other_course'), 'a course they are not enrolled in is refused');
select public.session_request_submit('capstone_review', :'paid_course', 'Please review my RAG capstone design doc.', 'Weekday evenings IST') as s1 \gset
select public.session_request_submit('mock_interview', null, 'Mock interview for an ML engineer role.', null) as s2 \gset
select pg_temp.expect_error($q$select public.session_request_submit('career_chat', null, 'One more open request here', null)$q$,
  'at most two open requests');
select pg_temp.expect_error($q$select * from public.session_admin_list()$q$, 'a learner cannot list all requests');
select public.session_request_cancel(:'s2');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) = 1 from public.session_admin_list('requested')), 'the admin sees the open request');
select pg_temp.expect((select count = 1 and href = '/admin/sessions' from public.ops_admin_inbox() where key = 'sessions-requested'),
  'requests show in the inbox');
select pg_temp.expect_error(format($q$select public.session_admin_update(%L, 'scheduled', null, null, null)$q$, :'s1'), 'scheduling needs a time');
select pg_temp.expect_error(format($q$select public.session_admin_update(%L, 'scheduled', now() + interval '2 days', null, null)$q$, :'s2'),
  'a cancelled request cannot be scheduled');
select public.session_admin_update(:'s1', 'scheduled', now() + interval '2 days', 'https://meet.google.com/abc-defg-hij', 'Bring the latest draft.');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'session_request_updated' and recipient = 'ls-paid@test.in'),
  'the learner gets an email when it is scheduled');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect((select r ->> 'status' = 'scheduled' and r ->> 'meeting_url' like 'https://meet.google.com/%'
                       from jsonb_array_elements(public.session_request_mine() -> 'requests') r where r ->> 'id' = :'s1'),
  'the learner sees the time and link');
select pg_temp.reset_user();

rollback;
\echo LEARNER SUPPORT TESTS PASSED
