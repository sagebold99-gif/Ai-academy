-- Coding practice (20270102000000): each learner sees only their own profile, totals come from the server alone, a
-- changed username drops old totals, links and problem names are checked, and deleting clears everything.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000cd001', 'code1@test.in', '{}'), ('00000000-0000-0000-0000-0000000cd002', 'code2@test.in', '{}');

create or replace function pg_temp.as_user(_n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000cd00' || _n, 'role', 'authenticated')::text, true);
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

set local role anon;
select pg_temp.expect_error('select public.coding_profile_mine()', '%permission denied%', 'visitors have no profile');
reset role; select pg_temp.as_user(1);
select pg_temp.expect(public.coding_profile_mine()->'done' = '[]' and public.coding_profile_mine()->>'codeforces' is null, 'an empty profile before anything is saved');
select public.coding_profile_save('tourist', 'some user', 'rishi_1', 'lee-t', array['https://www.hackerrank.com/certificates/abc123def456', 'https://www.hackerrank.com/certificates/abc123def456']);
select pg_temp.expect(public.coding_profile_mine()->>'codeforces' = 'tourist' and jsonb_array_length(public.coding_profile_mine()->'certificates') = 1, 'saved, and a repeated link is kept once');
select pg_temp.expect_error($q$select public.coding_profile_save('a b', null, null, null, null)$q$, '%violates%', 'a bad username is refused');
select pg_temp.expect_error($q$select public.coding_profile_save(null, null, null, null, array['https://evil.example/certificates/abc123def456'])$q$, '%HackerRank certificate%', 'only HackerRank certificate links');
select pg_temp.expect_error($q$select public.coding_profile_save(null, null, null, null, array['javascript:alert(1)//www.hackerrank.com/certificates/abc123def456'])$q$, '%HackerRank certificate%', 'no script links');
select public.practice_set_done('leetcode:two-sum', true); select public.practice_set_done('leetcode:two-sum', true);
select pg_temp.expect(public.coding_profile_mine()->'done' = '["leetcode:two-sum"]', 'ticking twice counts once');
select pg_temp.expect_error($q$select public.practice_set_done('<b>', true)$q$, '%unknown problem%', 'problem names are checked');
select pg_temp.expect_error($q$select public.coding_profile_set_stats('00000000-0000-0000-0000-0000000cd001', 'codeforces', 'tourist', '{}', null)$q$, '%permission denied%', 'learners cannot write their own totals');
select pg_temp.expect_error('select * from public.coding_profiles', '%permission denied%', 'the table is closed');
select pg_temp.expect_error('select * from public.practice_done', '%permission denied%', 'the ticks table is closed');

reset role; select pg_temp.as_service();
select pg_temp.expect(public.coding_profile_set_stats('00000000-0000-0000-0000-0000000cd001', 'codeforces', 'tourist', '{"solved": 3}', array['codeforces:4/A', 'leetcode:x']), 'the server writes totals');
select pg_temp.expect(not public.coding_profile_set_stats('00000000-0000-0000-0000-0000000cd001', 'codeforces', 'other', '{"solved": 9}', null), 'totals for an old username are ignored');
select public.coding_profile_set_stats('00000000-0000-0000-0000-0000000cd001', 'codewars', 'some user', '{"honor": 5}', null);
reset role; select pg_temp.as_user(1);
select pg_temp.expect(public.coding_profile_mine()->'stats'->'codeforces'->>'solved' = '3' and public.coding_profile_mine()->'done' ? 'codeforces:4/A' and not public.coding_profile_mine()->'done' ? 'leetcode:x', 'a site ticks only its own problems');
select public.coding_profile_save('someone_else', 'some user', null, null, null);
select pg_temp.expect(not (public.coding_profile_mine()->'stats' ? 'codeforces') and public.coding_profile_mine()->'stats' ? 'codewars', 'a changed username drops that site''s totals only');
reset role; select pg_temp.as_user(2);
select pg_temp.expect(public.coding_profile_mine()->'done' = '[]' and public.coding_profile_mine()->>'codewars' is null, 'nobody sees another learner''s profile');
select public.coding_profile_delete();
reset role; select pg_temp.as_user(1);
select pg_temp.expect(public.coding_profile_mine()->>'codewars' = 'some user', 'deleting clears only the caller');
select public.practice_set_done('leetcode:two-sum', false);
select pg_temp.expect(not public.coding_profile_mine()->'done' ? 'leetcode:two-sum', 'unticking works');
select public.coding_profile_delete();
select pg_temp.expect(public.coding_profile_mine()->'done' = '[]' and public.coding_profile_mine()->'stats' = '{}', 'everything is gone');
reset role; update public.profiles set is_suspended = true where id = '00000000-0000-0000-0000-0000000cd002';
select pg_temp.as_user(2);
select pg_temp.expect_error('select public.coding_profile_mine()', '%forbidden%', 'suspended accounts are refused');
rollback;
