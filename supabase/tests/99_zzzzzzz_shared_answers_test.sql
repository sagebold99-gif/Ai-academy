-- Share links for tutor answers (20270101000000_shared_tutor_answers.sql).
\set ON_ERROR_STOP on
begin;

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

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000006a1', 'share-owner@test.in'),
  ('00000000-0000-0000-0000-0000000006b2', 'share-other@test.in')
on conflict do nothing;
insert into public.courses (id, slug, title, status) values
  ('20000000-0000-4000-8000-0000000006c1', 'share-course', 'Share course', 'published'),
  ('20000000-0000-4000-8000-0000000006c2', 'share-draft', 'Share draft', 'draft');
insert into learn.questions (id, user_id, course_id, question, status, answer, answered_by, answered_at) values
  ('50000000-0000-4000-8000-0000000006d1', '00000000-0000-0000-0000-0000000006a1', '20000000-0000-4000-8000-0000000006c1',
   'What is a vector index?', 'answered', 'A structure for fast nearest-neighbour search.', 'tutor', now()),
  ('50000000-0000-4000-8000-0000000006d2', '00000000-0000-0000-0000-0000000006a1', '20000000-0000-4000-8000-0000000006c1',
   'Still waiting here?', 'queued', null, null, null),
  ('50000000-0000-4000-8000-0000000006d3', '00000000-0000-0000-0000-0000000006a1', '20000000-0000-4000-8000-0000000006c2',
   'Draft course question', 'answered', 'Draft answer.', 'tutor', now());

create temp table tok (k text primary key, v text);
grant all on tok to authenticated, anon;

select pg_temp.as_user('00000000-0000-0000-0000-0000000006a1');
insert into tok select 'a', public.learn_share_answer('50000000-0000-4000-8000-0000000006d1');
insert into tok select 'draft', public.learn_share_answer('50000000-0000-4000-8000-0000000006d3');
select pg_temp.expect((select v from tok where k = 'a') ~ '^[0-9a-f]{64}$', 'sharing gives a 64-character token');
select pg_temp.expect(public.learn_share_answer('50000000-0000-4000-8000-0000000006d1') = (select v from tok where k = 'a'),
  'sharing the same answer twice gives the same link');
select pg_temp.expect_error($$select public.learn_share_answer('50000000-0000-4000-8000-0000000006d2')$$, 'an unanswered question cannot be shared');
select pg_temp.expect_error($$insert into public.shared_answers (token, owner_id, course_id, question, answer, answered_by)
  values (repeat('a', 64), '00000000-0000-0000-0000-0000000006a1', '20000000-0000-4000-8000-0000000006c1', 'Forged question', 'Forged', 'tutor')$$,
  'a learner cannot write a shared answer directly');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000006b2');
select pg_temp.expect_error($$select public.learn_share_answer('50000000-0000-4000-8000-0000000006d1')$$, 'nobody can share someone else''s answer');
select pg_temp.expect(not public.learn_revoke_shared_answer((select v from tok where k = 'a')), 'nobody can turn off someone else''s link');
select pg_temp.expect((select count(*) from public.shared_answers) = 0, 'other learners cannot see the shared rows');
select pg_temp.reset_user();

set local role anon;
select pg_temp.expect((select answer from public.shared_answer_by_token((select v from tok where k = 'a'))) like 'A structure%',
  'anyone with the link can read the shared answer');
select pg_temp.expect(not exists (select 1 from public.shared_answer_by_token((select v from tok where k = 'draft'))),
  'an answer from a draft course is not shown');
select pg_temp.expect(not exists (select 1 from public.shared_answer_by_token('nope')), 'a badly formed token returns nothing');
select pg_temp.expect_error($$select * from public.shared_answers$$, 'anonymous visitors cannot read the table');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000006a1');
select pg_temp.expect(public.learn_revoke_shared_answer((select v from tok where k = 'a')), 'the owner can stop sharing');
select pg_temp.reset_user();
select pg_temp.expect(not exists (select 1 from public.shared_answer_by_token((select v from tok where k = 'a'))), 'a stopped link shows nothing');

rollback;
