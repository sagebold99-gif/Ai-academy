-- Coding tests (20270103000000): hidden tests never reach a learner, limits and the clock hold, only the server marks, a
-- pause keeps answers waiting, and only admins switch things.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000ce001', 'ct1@test.in', '{}'), ('00000000-0000-0000-0000-0000000ce002', 'ct2@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000ce003', 'ct3@test.in', '{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000ce003', 'admin') on conflict do nothing;
delete from public.coding_submissions; update public.coding_marking set enabled = true, runs = 0, paused_until = null, monthly_cap = 4500;
insert into public.coding_questions (id, slug, title, language, prompt_md, samples, hidden, points) values
  ('00000000-0000-0000-0000-00000000c001', 'zz-double', 'Double it', 'python', 'Return twice n.', '[{"name": "two", "after": "print(f(2))", "expect": "4"}]', '[{"name": "SECRETNAME", "after": "print(f(9))", "expect": "SECRET18"}, {"name": "h2", "after": "print(f(0))", "expect": "0"}]', 10),
  ('00000000-0000-0000-0000-00000000c002', 'zz-rows', 'Rows', 'sql', 'Select all.', '[{"name": "one", "expect": "x"}]', '[{"name": "h", "expect": "y"}]', 30);
insert into public.coding_tests (id, slug, title, minutes, max_attempts, pass_pct) values
  ('00000000-0000-0000-0000-00000000d001', 'zz-test', 'ZZ test', 30, 2, 60), ('00000000-0000-0000-0000-00000000d002', 'zz-empty', 'ZZ empty', 30, 1, 60);
insert into public.coding_test_questions (test_id, question_id, position) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c001', 1), ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c002', 2);
create temp table t_ids (k text primary key, v uuid); grant all on t_ids to authenticated, service_role;
create temp table t_json (k text primary key, v jsonb); grant all on t_json to authenticated, service_role;

create or replace function pg_temp.as_user(_n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000ce00' || _n, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{"role":"service_role"}', true); execute 'set local role service_role'; end $$;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if; raise notice 'ok - %', _msg; end $$;
create or replace function pg_temp.expect_error(_sql text, _like text, _msg text) returns void language plpgsql as $$
begin
  begin execute _sql; exception when others then
    if sqlerrm not like _like then raise exception 'ASSERTION FAILED (wrong error "%"): %', sqlerrm, _msg; end if;
    raise notice 'ok - %', _msg; return; end;
  raise exception 'ASSERTION FAILED (no error): %', _msg;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;


create or replace function pg_temp.mine() returns jsonb language sql as $$
  select coalesce((select t from jsonb_array_elements(public.coding_tests_mine()) t where t->>'title' = 'ZZ test'), 'null') $$;
create or replace function pg_temp.v(_k text) returns uuid language sql as $$ select v from t_ids where k = _k $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set local role anon;
select pg_temp.expect_error('select public.coding_tests_mine()', '%permission denied%', 'visitors see no tests');
reset role; select pg_temp.as_user(1);
select pg_temp.expect(pg_temp.mine() = 'null', 'a draft is hidden');
select pg_temp.expect_error($q$select public.coding_test_start('00000000-0000-0000-0000-00000000d001')$q$, '%not found%', 'a draft cannot be started');
select pg_temp.expect_error($q$select public.coding_admin_set_status('00000000-0000-0000-0000-00000000d001', 'open')$q$, '%forbidden%', 'learners cannot open a test');
select pg_temp.expect_error('select public.coding_admin_overview()', '%forbidden%', 'learners have no admin page');
select pg_temp.expect_error('select public.coding_admin_set_marking(false)', '%forbidden%', 'learners cannot switch marking off');

reset role; select pg_temp.as_user(3);
select public.coding_admin_set_status('00000000-0000-0000-0000-00000000d001', 'trial');
select pg_temp.expect(pg_temp.mine()->>'status' = 'trial', 'staff see a trial test');
select pg_temp.expect_error($q$select public.coding_admin_set_status('00000000-0000-0000-0000-00000000d002', 'open')$q$, '%add questions%', 'an empty test cannot be opened');
reset role; select pg_temp.as_user(1);
select pg_temp.expect(pg_temp.mine() = 'null', 'learners do not see a trial test');
select pg_temp.expect_error($q$select public.coding_test_start('00000000-0000-0000-0000-00000000d001')$q$, '%not found%', 'learners cannot start a trial test');
reset role; select pg_temp.as_user(3); select public.coding_admin_set_status('00000000-0000-0000-0000-00000000d001', 'open');

reset role; select pg_temp.as_user(1);
insert into t_ids select 'a1', public.coding_test_start('00000000-0000-0000-0000-00000000d001');
select pg_temp.expect(public.coding_test_start('00000000-0000-0000-0000-00000000d001') = pg_temp.v('a1'), 'starting again resumes');
select pg_temp.expect(public.coding_attempt_view(pg_temp.v('a1'))->'questions'->0->'samples'->0->>'expect' = '4', 'the samples are shown');
select pg_temp.expect(public.coding_attempt_view(pg_temp.v('a1'))::text not like '%SECRET%' and public.coding_tests_mine()::text not like '%SECRET%', 'hidden tests never reach a learner');
select pg_temp.expect_error('select hidden from public.coding_questions', '%permission denied%', 'the questions table is closed');
select pg_temp.expect_error('select * from public.coding_submissions', '%permission denied%', 'the answers table is closed');
select pg_temp.expect_error('select public.coding_svc_claim()', '%permission denied%', 'learners cannot claim an answer, which would show hidden tests');
select pg_temp.expect_error($q$select public.coding_svc_result(gen_random_uuid(), 1, 3, 3, 'ok')$q$, '%permission denied%', 'learners cannot mark themselves');
select pg_temp.expect_error($q$select public.coding_submit(pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c001', '  ')$q$, '%write some code%', 'an empty answer is refused');
select pg_temp.expect_error($q$select public.coding_submit(pg_temp.v('a1'), gen_random_uuid(), 'x')$q$, '%not part of%', 'only this test''s questions');
insert into t_ids select 's1', public.coding_submit(pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c001', 'def f(n): return 2*n');
select pg_temp.expect_error($q$select public.coding_submit(pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c001', 'x')$q$, '%still being marked%', 'one answer at a time for a question');

reset role; select pg_temp.as_user(2);
select pg_temp.expect_error($q$select public.coding_attempt_view(pg_temp.v('a1'))$q$, '%not found%', 'nobody sees another learner''s attempt');
select pg_temp.expect_error($q$select public.coding_submit(pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c001', 'x')$q$, '%not found%', 'nobody answers for another learner');
select pg_temp.expect_error($q$select public.coding_attempt_finish(pg_temp.v('a1'))$q$, '%not found%', 'nobody hands in for another learner');

reset role; select pg_temp.as_service();
insert into t_json select 'c1', public.coding_svc_claim();
select pg_temp.expect((select v->>'id' = pg_temp.v('s1')::text and jsonb_array_length(v->'tests') = 3 and v->>'try' = '1' from t_json where k = 'c1'), 'the server gets the samples and hidden tests');
select pg_temp.expect(public.coding_svc_claim() is null, 'an answer is claimed once');
select pg_temp.expect(not public.coding_svc_result(pg_temp.v('s1'), 2, 3, 3, 'ok'), 'a result from another try is ignored');
select pg_temp.expect(public.coding_svc_result(pg_temp.v('s1'), 1, 2, 3, 'wrong'), 'the result is saved');
select pg_temp.expect(not public.coding_svc_result(pg_temp.v('s1'), 1, 3, 3, 'ok'), 'a marked answer cannot be marked again');
reset role; select pg_temp.as_user(1);
select pg_temp.expect((public.coding_attempt_view(pg_temp.v('a1'))->>'pct')::int = 16, 'score: 2 of 3 on 10 points out of 40 is 16%');

-- The allowance runs out: the answer waits and the try and the run are given back.
insert into t_ids select 's2', public.coding_submit(pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c002', 'select 1');
reset role; select pg_temp.as_service();
insert into t_json select 'c2', public.coding_svc_claim(pg_temp.v('s2'));
select pg_temp.expect(public.coding_svc_release(pg_temp.v('s2'), 1, 'allowance used', 60), 'released with a pause');
select pg_temp.expect(public.coding_svc_claim() is null, 'nothing is claimed while paused');
reset role;
select pg_temp.expect((select status = 'waiting' and tries = 0 from public.coding_submissions where id = pg_temp.v('s2')) and (select runs = 1 from public.coding_marking), 'the answer waits, with the try and the run given back');
select pg_temp.as_user(1);
select pg_temp.expect((public.coding_attempt_view(pg_temp.v('a1'))->>'marking_paused')::boolean, 'the learner is told marking is paused');
reset role; select pg_temp.as_user(3);
select pg_temp.expect(public.coding_admin_overview()->'marking'->>'paused_why' = 'allowance used', 'the admin sees why');
select public.coding_admin_set_marking(false);
reset role; select pg_temp.as_service(); select pg_temp.expect(public.coding_svc_claim() is null, 'nothing is claimed while switched off');
reset role; select pg_temp.as_user(3); select public.coding_admin_set_marking(true);
reset role; update public.coding_marking set monthly_cap = 1;
select pg_temp.as_service(); select pg_temp.expect(public.coding_svc_claim() is null, 'nothing is claimed past the monthly cap');
reset role; update public.coding_marking set month = month - interval '1 month', runs = 999;
select pg_temp.as_service();
select pg_temp.expect(public.coding_svc_claim()->>'id' = pg_temp.v('s2')::text, 'a new month starts a new count');

-- A server that never answers: taken again after 5 minutes, given up after 3 tries.
reset role; update public.coding_marking set monthly_cap = 4500; update public.coding_submissions set claimed_at = now() - interval '6 minutes' where id = pg_temp.v('s2');
select pg_temp.as_service();
select pg_temp.expect(public.coding_svc_claim()->>'try' = '2', 'a lost run is taken again');
select pg_temp.expect(public.coding_svc_release(pg_temp.v('s2'), 2, 'sandbox error'), 'released without a pause');
select pg_temp.expect(public.coding_svc_claim()->>'try' = '3', 'tried a third time');
reset role; update public.coding_submissions set claimed_at = now() - interval '6 minutes' where id = pg_temp.v('s2');
select pg_temp.as_service(); select pg_temp.expect(public.coding_svc_claim() is null, 'no fourth try');
reset role;
select pg_temp.expect((select status = 'failed' from public.coding_submissions where id = pg_temp.v('s2')), 'given up after three tries');

-- Limits.
insert into public.coding_submissions (attempt_id, question_id, user_id, code, status, passed, total, outcome)
  select pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000ce001', 'x', 'done', 0, 3, 'wrong' from generate_series(1, 9);
select pg_temp.as_user(1);
select pg_temp.expect_error($q$select public.coding_submit(pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c001', 'x')$q$, '%all 10 answers%', 'ten answers a question');
reset role;
insert into public.coding_submissions (attempt_id, question_id, user_id, code, status, passed, total, outcome)
  select pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000ce001', 'x', 'done', 0, 3, 'wrong' from generate_series(1, 20);
select pg_temp.as_user(1);
select pg_temp.expect_error($q$select public.coding_submit(pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c002', 'x')$q$, '%30 answers%', 'thirty answers a day');

-- The clock and the attempts.
reset role; update public.coding_attempts set started_at = now() - interval '2 hours', deadline_at = now() - interval '1 hour' where id = pg_temp.v('a1');
select pg_temp.as_user(1);
select pg_temp.expect_error($q$select public.coding_submit(pg_temp.v('a1'), '00000000-0000-0000-0000-00000000c001', 'x')$q$, '%time is up%', 'no answers after the deadline');
insert into t_ids select 'a2', public.coding_test_start('00000000-0000-0000-0000-00000000d001');
select pg_temp.expect(pg_temp.v('a2') <> pg_temp.v('a1'), 'a second attempt');
select public.coding_attempt_finish(pg_temp.v('a2')); select public.coding_attempt_finish(pg_temp.v('a2'));
select pg_temp.expect_error($q$select public.coding_submit(pg_temp.v('a2'), '00000000-0000-0000-0000-00000000c001', 'x')$q$, '%time is up%', 'no answers after handing in');
select pg_temp.expect_error($q$select public.coding_test_start('00000000-0000-0000-0000-00000000d001')$q$, '%no attempts left%', 'attempts run out');
reset role; select pg_temp.as_user(3); select public.coding_admin_set_status('00000000-0000-0000-0000-00000000d001', 'draft');
reset role; select pg_temp.as_user(1);
select pg_temp.expect(jsonb_array_length(pg_temp.mine()->'attempts') = 2, 'a learner keeps their results when a test closes');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000ce001';
select pg_temp.expect(not exists (select 1 from public.coding_submissions where user_id = '00000000-0000-0000-0000-0000000ce001') and not exists (select 1 from public.coding_attempts where user_id = '00000000-0000-0000-0000-0000000ce001'), 'answers go with the account');
rollback;
