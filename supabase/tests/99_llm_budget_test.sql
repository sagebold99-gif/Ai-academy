-- The day's model budget (migration 20261226600000, docs/automation/llm-budget.md): calls counted per team and UTC day,
-- live work never held back, the owner's view and change, and the learning-content filler.
\set ON_ERROR_STOP on
begin;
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
create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- Seed
select pg_temp.expect((select sum(daily_calls) = 500 from ops.llm_budgets), 'the four teams share the hub''s 500 calls');
select pg_temp.expect((select daily_calls = 150 and live from ops.llm_budgets where team = 'live'), 'live work keeps 150 back');
select pg_temp.expect((select count(*) = 4 from ops.llm_budgets), 'four teams');
select pg_temp.expect((select team = 'live' from ops.llm_jobs where tag = 'tutor-answer')
                  and (select team = 'marketing' from ops.llm_jobs where tag = 'summarise')
                  and (select team = 'learning' from ops.llm_jobs where tag = 'course-draft')
                  and (select team = 'other' from ops.llm_jobs where tag = 'admissions-suggest'), 'jobs map to their teams');

-- Counting and what is left
delete from ops.llm_spend where day = ops.llm_today();
select pg_temp.expect(ops.llm_left('summarise') = 180, 'marketing starts the day with 180');
select ops.llm_used('summarise', 25);
select ops.llm_used('brand-draft');
select pg_temp.expect(ops.llm_left('summarise') = 154 and ops.llm_left('email-draft') = 154, 'calls count to the whole team');
select pg_temp.expect(ops.llm_left('course-draft') = 140, 'other teams are untouched');
select ops.llm_used('no-such-job', 3);
select pg_temp.expect(ops.llm_left('admissions-suggest') = 27, 'an unknown tag counts to everything else');
select pg_temp.expect(ops.llm_left('reliability-check') = 100000, 'a job with no model is never held back');
select ops.llm_used('tutor-answer', 500);
select pg_temp.expect(ops.llm_left('tutor-answer') = 100000 and ops.llm_left('support-reply') = 100000,
  'live work is counted but never held back');
select ops.llm_used('course-draft', 200);
select pg_temp.expect(ops.llm_left('course-draft') = 0, 'a spent team has none left, never a negative number');
select ops.llm_used('course-draft', 0);
select ops.llm_used('course-draft', -5);
select pg_temp.expect((select calls = 200 from ops.llm_spend where day = ops.llm_today() and team = 'learning'),
  'zero or negative counts change nothing');
insert into ops.llm_spend (day, team, calls) values (ops.llm_today() - 1, 'marketing', 999)
on conflict (day, team) do update set calls = excluded.calls;
select pg_temp.expect(ops.llm_left('summarise') = 154, 'yesterday''s calls don''t count today');

-- Grants
select pg_temp.expect(has_function_privilege('content_service', 'ops.llm_used(text, integer)', 'execute')
                  and has_function_privilege('content_service', 'ops.llm_left(text)', 'execute')
                  and has_function_privilege('content_service', 'learn.draft_fill(integer)', 'execute'), 'the worker can count, ask and fill');
select pg_temp.expect(not has_function_privilege('authenticated', 'ops.llm_used(text, integer)', 'execute')
                  and not has_function_privilege('anon', 'public.ops_llm_budget()', 'execute')
                  and not has_function_privilege('anon', 'public.ops_llm_budget_set(text, integer)', 'execute'),
  'signed-in users can''t count calls, and visitors can''t see or change the budget');

-- The owner's view and change
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1', 'lb-owner@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000b2', 'lb-admin2@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'admin'), ('00000000-0000-0000-0000-0000000000b2', 'admin');
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000b1' where id;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect_error('select * from public.ops_llm_budget()', 'another admin cannot see the budget');
select pg_temp.expect_error($q$select public.ops_llm_budget_set('marketing', 10)$q$, 'another admin cannot change it');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
create temp table b as select * from public.ops_llm_budget();
select pg_temp.expect((select count(*) = 4 from b), 'the superadmin sees every team');
select pg_temp.expect((select used_today = 26 and daily_calls = 180 from b where team = 'marketing'), 'with today''s calls');
select pg_temp.expect((select team from b limit 1) = 'live', 'live work first');
select public.ops_llm_budget_set('marketing', 250);
select pg_temp.expect_error($q$select public.ops_llm_budget_set('marketing', 6000)$q$, 'no more than 5000');
select pg_temp.expect_error($q$select public.ops_llm_budget_set('marketing', -1)$q$, 'no less than 0');
select pg_temp.expect_error($q$select public.ops_llm_budget_set('nobody', 10)$q$, 'only a known team');
reset role;
select pg_temp.expect((select daily_calls = 250 and updated_by = '00000000-0000-0000-0000-0000000000b1' from ops.llm_budgets where team = 'marketing'),
  'the superadmin changed marketing''s calls');
select pg_temp.expect(ops.llm_left('summarise') = 224, 'and the new budget applies at once');
select pg_temp.expect(exists (select 1 from public.audit_log where action = 'ops.llm_budget_set' and entity_id = 'marketing'),
  'the change is in the audit log');

-- The learning-content filler (as the worker: no signed-in user)
select set_config('request.jwt.claims', '', true);
delete from learn.drafts;
insert into public.courses (id, slug, title, level, status, published_at) values
  ('00000000-0000-0000-0000-00000000f001', 'lb-pub', 'Budget test published', 'beginner', 'published', now() - interval '10 years'),
  ('00000000-0000-0000-0000-00000000f002', 'lb-draft', 'Budget test draft', 'beginner', 'draft', null);
insert into public.course_modules (id, course_id, position, title) values
  ('00000000-0000-0000-0000-00000000f101', '00000000-0000-0000-0000-00000000f001', 1, 'M1'),
  ('00000000-0000-0000-0000-00000000f102', '00000000-0000-0000-0000-00000000f002', 1, 'M1');
insert into public.lessons (id, course_id, module_id, position, slug, title, kind) values
  ('00000000-0000-0000-0000-00000000f201', '00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101', 1, 'a', 'Has notes', 'article'),
  ('00000000-0000-0000-0000-00000000f202', '00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101', 2, 'b', 'No notes', 'video'),
  ('00000000-0000-0000-0000-00000000f203', '00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101', 3, 'c', 'Empty quiz', 'quiz'),
  ('00000000-0000-0000-0000-00000000f204', '00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101', 4, 'd', 'Blank notes', 'lab'),
  ('00000000-0000-0000-0000-00000000f205', '00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-00000000f102', 1, 'e', 'Draft course', 'article');
insert into public.lesson_content (lesson_id, body_md) values
  ('00000000-0000-0000-0000-00000000f201', 'Some notes'), ('00000000-0000-0000-0000-00000000f204', '   ');

-- Keep the seed's published lessons out of the way: mark them as already handled.
insert into learn.drafts (course_id, lesson_id, kind, status)
select l.course_id, l.id, case when l.kind = 'quiz' then 'quiz' else 'notes' end, 'accepted'
  from public.lessons l join public.courses c on c.id = l.course_id
 where c.status = 'published' and l.course_id <> '00000000-0000-0000-0000-00000000f001';

update ops.agents set enabled = false where key = 'course-assistant';
select pg_temp.expect(learn.draft_fill(10) = 0, 'nothing while the Course builder assistant is paused');
update ops.agents set built = true, enabled = true, stopped_at = null where key = 'course-assistant';
select pg_temp.expect(learn.draft_fill(2) = 2, 'the filler queues up to the number asked');
select pg_temp.expect(learn.draft_fill(2) = 0, 'and counts drafts already waiting, so the queue stays at that number');
select pg_temp.expect(learn.draft_fill(10) = 1, 'a bigger number queues the rest');
select pg_temp.expect(learn.draft_fill(10) = 0, 'and nothing twice');
select pg_temp.expect((select array_agg(l.title || ':' || d.kind order by l.position) from learn.drafts d join public.lessons l on l.id = d.lesson_id
                        where d.course_id = '00000000-0000-0000-0000-00000000f001' and d.status = 'queued')
                      = '{No notes:notes,Empty quiz:quiz,Blank notes:notes}',
  'notes for lessons with no text, a quiz for the empty quiz lesson, nothing for the lesson with notes');
select pg_temp.expect(not exists (select 1 from learn.drafts where course_id = '00000000-0000-0000-0000-00000000f002'),
  'nothing for a course that isn''t published');
select pg_temp.expect((select bool_and(requested_by is null and brief is null) from learn.drafts where status = 'queued'),
  'filler drafts carry no brief and no requester');
-- An admin rejected one: it is not queued again.
update learn.drafts set status = 'rejected' where lesson_id = '00000000-0000-0000-0000-00000000f202';
update learn.drafts set status = 'review' where lesson_id <> '00000000-0000-0000-0000-00000000f202' and status = 'queued';
select pg_temp.expect(learn.draft_fill(10) = 0, 'a rejected or reviewed draft is not queued again');
select pg_temp.expect((select body_md is null from public.lesson_content where lesson_id = '00000000-0000-0000-0000-00000000f202') is not false,
  'the filler changed no lesson text');

\echo LLM BUDGET TESTS PASSED
rollback;
