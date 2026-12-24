-- Instant tutor: the website's server claims a learner's new question, answers it and saves it like the worker.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000b4a1', 'instant-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-00000000b4a2', 'instant-student@test.in', '{"full_name": "Ravi Iyer"}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000b4a1', 'admin');

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role service_role';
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

insert into public.courses (id, slug, title, status, outcomes) values
  ('b4000000-0000-4000-8000-000000000001', 'instant-test-course', 'Agents basics', 'published', '{Build an agent}');
insert into public.course_modules (id, course_id, position, title) values
  ('b4100000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 1, 'Tools');
insert into public.lessons (id, course_id, module_id, position, slug, title, kind) values
  ('b4200000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 'b4100000-0000-4000-8000-000000000001', 1, 'tool-calls', 'Tool calls', 'article');
insert into public.lesson_content (lesson_id, body_md) values
  ('b4200000-0000-4000-8000-000000000001', 'A tool call is a JSON request the model makes; your code runs the tool and returns the result.');
insert into public.enrollments (user_id, course_id, source) values
  ('00000000-0000-0000-0000-00000000b4a2', 'b4000000-0000-4000-8000-000000000001', 'free');

-- Tutor on, auto-answer on.
select pg_temp.as_user('00000000-0000-0000-0000-00000000b4a1');
select public.learn_admin_save_settings(true, true, false, false);
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-00000000b4a2');
create temp table iq as select public.learn_ask('b4200000-0000-4000-8000-000000000001', 'Who runs the tool in a tool call?') as id;
grant select on iq to service_role, authenticated, content_service;
select pg_temp.expect_error(format('select * from public.learn_instant_claim(%L)', (select id from iq)),
  'a learner cannot claim questions');
select pg_temp.expect_error(format('select public.learn_instant_save(%L, %L, true, %L)', (select id from iq), 'Fake answer', '{}'),
  'a learner cannot save an answer');
select pg_temp.reset_user();

select pg_temp.as_service();
create temp table ic as select * from public.learn_instant_claim((select id from iq));
select pg_temp.expect((select question = 'Who runs the tool in a tool call?' and lesson_title = 'Tool calls'
                          and context -> 0 ->> 'lesson_id' = 'b4200000-0000-4000-8000-000000000001' from ic),
  'the website gets the question with the asked lesson first');
select pg_temp.expect((select count(*) = 0 from public.learn_instant_claim((select id from iq))), 'a claimed question is not claimed twice');
select pg_temp.reset_user();

select pg_temp.as_worker();
select pg_temp.expect((select count(*) = 0 from learn.question_claim(5)), 'the worker leaves a question the website is answering');
select pg_temp.reset_user();

select pg_temp.as_service();
select pg_temp.expect(public.learn_instant_save((select id from iq), 'Your code runs the tool and returns the result.', true,
  array['b4200000-0000-4000-8000-000000000001'::uuid]) = 'answered', 'a confident grounded answer goes straight out with auto-answer on');
select pg_temp.expect(public.learn_instant_save((select id from iq), 'Again', true, '{}') is null, 'an answered question is not saved twice');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 0 from notify.outbox where template = 'tutor_answered' and recipient = 'instant-student@test.in'),
  'no "answer ready" email: the instant answer was on screen (B33)');

select pg_temp.as_user('00000000-0000-0000-0000-00000000b4a2');
select pg_temp.expect((select status = 'answered' and answered_by = 'tutor'
                         from public.learn_my_questions('b4200000-0000-4000-8000-000000000001')), 'the learner sees the answer');
-- Three instant answers a day; the fourth question waits for the worker.
create temp table iq2 as select public.learn_ask('b4200000-0000-4000-8000-000000000001', 'Question number ' || g) as id
  from generate_series(1, 3) g;
grant select on iq2 to service_role, content_service;
select pg_temp.reset_user();

select pg_temp.as_service();
create temp table claimed as select q.id, (select count(*) from public.learn_instant_claim(q.id)) as n from iq2 q;
select pg_temp.expect((select sum(n) = 2 from claimed), 'only two more instant answers after the first (3 a day)');
-- A failure goes back to the worker's queue.
select pg_temp.expect(public.learn_instant_failed((select id from claimed where n = 1 limit 1), 'model timed out') = 'queued',
  'a failed instant answer goes back to the queue');
select pg_temp.reset_user();
select pg_temp.as_worker();
select pg_temp.expect((select count(*) = 2 from learn.question_claim(5)), 'the worker picks up the failed one and the one over the limit');
select pg_temp.reset_user();

-- Tutor off: nothing is claimed.
select pg_temp.as_user('00000000-0000-0000-0000-00000000b4a1');
select public.learn_admin_save_settings(false, false, false, false);
select pg_temp.reset_user();
update learn.questions set status = 'queued', attempts = 0, instant_at = null where id in (select id from iq2);
select pg_temp.as_service();
select pg_temp.expect((select count(*) = 0 from public.learn_instant_claim((select id from iq2 limit 1))), 'nothing is claimed while the tutor is off');
select pg_temp.reset_user();

rollback;
\echo 'ALL INSTANT TUTOR TESTS PASSED'
