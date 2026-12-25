-- Career skill check (migration 20261231000000): the key stays hidden until a check is submitted, results are the
-- learner's alone, consent is required, submitting twice is harmless, deletion works and totals need 10 people.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, raw_user_meta_data)
  select ('00000000-0000-0000-0000-0000000ca0' || lpad(n::text, 2, '0'))::uuid, 'skill' || n || '@test.in', '{}' from generate_series(1, 12) n;
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000ca012', 'admin');
delete from public.career_skills;
insert into public.courses (id, slug, title, status, price_paise) values ('ca000000-0000-4000-8000-000000000001', 'skill-course', 'Skill course', 'draft', 0);
insert into public.course_modules (id, course_id, position, title) values ('ca100000-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000001', 1, 'M');
insert into public.lessons (id, course_id, module_id, position, slug, title, kind, duration_minutes) values
  ('ca200000-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000001', 'ca100000-0000-4000-8000-000000000001', 1, 'scene-one', 'Scene one', 'article', 5);
insert into public.career_skills (slug, title, summary, position, course_id, lesson_id) values
  ('alpha', 'Alpha', 'The first test skill', 1, 'ca000000-0000-4000-8000-000000000001', 'ca200000-0000-4000-8000-000000000001'),
  ('beta', 'Beta', 'The second test skill', 2, 'ca000000-0000-4000-8000-000000000001', 'ca200000-0000-4000-8000-000000000001');
insert into public.career_situations (id, skill_slug, position, body, options, best_id, worst_id, best_why, worst_why)
  select ('ca30000' || k || '-0000-4000-8000-00000000000' || n)::uuid, case k when 1 then 'alpha' else 'beta' end, n, 'A situation long enough to pass ' || n,
         '[{"id":"a","text":"A"},{"id":"b","text":"B"},{"id":"c","text":"C"},{"id":"d","text":"D"}]', 'a', 'd', 'SECRET best reason', 'SECRET worst reason'
    from generate_series(1, 2) k, generate_series(1, 4) n;

create or replace function pg_temp.as_user(_n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000ca0' || lpad(_n::text, 2, '0'), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if; raise notice 'ok - %', _msg; end $$;
create or replace function pg_temp.expect_error(_sql text, _like text, _msg text) returns void language plpgsql as $$
begin
  begin execute _sql; exception when others then
    if sqlerrm not like _like then raise exception 'ASSERTION FAILED (wrong error "%"): %', sqlerrm, _msg; end if;
    raise notice 'ok - %', _msg; return; end;
  raise exception 'ASSERTION FAILED (no error): %', _msg;
end $$;
-- answers for every open question; the first _right of them fully right, the rest fully wrong
create or replace function pg_temp.answers(_o jsonb, _right int) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('id', s->>'id', 'best', case when n <= _right then 'a' else 'b' end, 'worst', case when n <= _right then 'd' else 'c' end))
    from jsonb_array_elements(_o->'situations') with ordinality t(s, n) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- signed out, and while the course is a draft
set local role anon;
select pg_temp.expect((public.career_skills_public()->>'open')::boolean = false and public.career_skills_public()->'skills' = '[]', 'draft course: closed and empty for visitors');
select pg_temp.expect_error('select public.skill_check_open()', '%permission denied%', 'visitors cannot open a check');
select pg_temp.expect_error('select * from public.career_situations', '%permission denied%', 'visitors cannot read the questions');
reset role;
select pg_temp.as_user(1);
select pg_temp.expect_error('select public.skill_check_start(true, true)', '%isn''t open%', 'a learner cannot start while the course is a draft');
reset role; select pg_temp.as_user(12);
select pg_temp.expect((public.career_skills_public()->>'open')::boolean, 'staff can try it while the course is a draft');
reset role; select set_config('request.jwt.claims', '{}', true);
update public.courses set status = 'published' where id = 'ca000000-0000-4000-8000-000000000001';

select pg_temp.as_user(1);
select pg_temp.expect_error('select public.skill_check_start(false, true)', '%agree%', 'consent is required');
select pg_temp.expect_error('select public.skill_check_start(true, false)', '%18%', 'adults only');
select pg_temp.expect_error('select public.skill_check_start(null, null)', '%18%', 'nulls are not consent');
select pg_temp.expect(public.skill_check_start(true, true) = public.skill_check_start(true, true), 'starting twice keeps one open check');
select pg_temp.expect(jsonb_array_length(public.skill_check_open()->'situations') = 8, 'eight questions');
select pg_temp.expect(public.skill_check_open()::text not like '%SECRET%' and public.skill_check_open()::text !~ 'best|worst', 'the open check carries no key');
select pg_temp.expect(public.skill_check_result() is null, 'no result before submitting');
select pg_temp.expect_error('select * from public.career_situations', '%permission denied%', 'learners cannot read the key');
select pg_temp.expect_error('select * from public.skill_checks', '%permission denied%', 'the check tables are closed');
select pg_temp.expect_error('select * from public.skill_check_answers', '%permission denied%', 'the answers table is closed');
select pg_temp.expect_error('select public.skill_check_purge()', '%permission denied%', 'learners cannot run the purge');
select pg_temp.expect_error('select public.skill_check_totals()', '%forbidden%', 'learners cannot read totals');
select pg_temp.expect_error($q$select public.skill_check_submit((public.skill_check_open()->>'id')::uuid, '[]')$q$, '%every question%', 'an empty submit is refused');
select pg_temp.expect_error($q$select public.skill_check_submit((public.skill_check_open()->>'id')::uuid, null)$q$, '%every question%', 'a null submit is refused');
select pg_temp.expect_error($q$select public.skill_check_submit((public.skill_check_open()->>'id')::uuid, replace(pg_temp.answers(public.skill_check_open(), 8)::text, '"worst": "d"', '"worst": "a"')::jsonb)$q$, '%every question%', 'best and worst must differ');
select pg_temp.expect_error($q$select public.skill_check_submit((public.skill_check_open()->>'id')::uuid, replace(pg_temp.answers(public.skill_check_open(), 8)::text, '"worst": "d"', '"worst": "z"')::jsonb)$q$, '%every question%', 'unknown options are refused');
select set_config('t.id', public.skill_check_open()->>'id', true), set_config('t.a', pg_temp.answers(public.skill_check_open(), 4)::text, true);

reset role; select pg_temp.as_user(2);
select pg_temp.expect_error($q$select public.skill_check_submit(current_setting('t.id')::uuid, current_setting('t.a')::jsonb)$q$, '%not found%', 'nobody can submit another learner''s check');
reset role; select pg_temp.as_user(1);
select public.skill_check_submit(current_setting('t.id')::uuid, current_setting('t.a')::jsonb);
select public.skill_check_submit(current_setting('t.id')::uuid, '[]');
select pg_temp.expect(public.skill_check_result()->'skills'->0->>'slug' = 'beta' and (public.skill_check_result()->'skills'->0->>'points')::int = 0
  and (public.skill_check_result()->'skills'->1->>'points')::int = 8 and (public.skill_check_result()->'skills'->1->>'max')::int = 8, 'scored out of 8, fewest points first, unchanged by a second submit');
select pg_temp.expect(public.skill_check_result()::text like '%SECRET best%', 'the reasons appear after submitting');
select pg_temp.expect(public.skill_check_open() is null, 'nothing open after submitting');
reset role; select pg_temp.as_user(2);
select pg_temp.expect(public.skill_check_result() is null, 'another learner sees no result');
reset role; select pg_temp.as_user(12);
select pg_temp.expect(public.skill_check_result() is null, 'an admin sees no learner''s result');
select pg_temp.expect(public.skill_check_totals() = '{"enough": false, "skills": []}', 'no totals under 10 people');
reset role;

do $$ begin for i in 2..10 loop
  perform pg_temp.as_user(i); perform public.skill_check_start(true, true);
  perform public.skill_check_submit((public.skill_check_open()->>'id')::uuid, pg_temp.answers(public.skill_check_open(), 8)); execute 'reset role';
end loop; end $$;
select pg_temp.as_user(12);
select pg_temp.expect((public.skill_check_totals()->>'enough')::boolean and (public.skill_check_totals()->'skills'->1->>'average')::numeric = 7.2, 'totals from 10 people');
reset role;

-- deletion: by the learner, after 12 months, and with the account
select pg_temp.as_user(1); select public.skill_check_delete_mine(); select pg_temp.expect(public.skill_check_result() is null, 'the learner deleted the result'); reset role;
select pg_temp.expect(not exists (select 1 from public.skill_checks where user_id = '00000000-0000-0000-0000-0000000ca001') and (select count(*) from public.skill_check_answers) = 72, 'the answers went with it, others stay');
update public.skill_checks set started_at = now() - interval '13 months', submitted_at = now() - interval '13 months' where user_id = '00000000-0000-0000-0000-0000000ca002';
select pg_temp.as_user(2); select pg_temp.expect(public.skill_check_result() is null, 'an expired result is hidden at once'); reset role;
set local role service_role; select pg_temp.expect(public.skill_check_purge() = 1, 'the purge removes only the expired check'); reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000ca003';
select pg_temp.expect(not exists (select 1 from public.skill_checks where user_id = '00000000-0000-0000-0000-0000000ca003'), 'results go with the account');
rollback;
