-- The agent team around the clock, phase A (migration 20261226700000, docs/automation/agents-24x7.md): model routes
-- from the database, the day plan, the night top-up, the morning report and the daily reliability check.
-- Named 99_zz so it runs last (run.sh's glob would put a 100_ file before 10_).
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
create or replace function pg_temp.reset_user() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
-- Tasks and their history can't be deleted or rewritten (append-only); in this test they are, with triggers off.
create or replace function pg_temp.drop_tasks(_where text) returns void language plpgsql as $$
begin
  perform set_config('session_replication_role', 'replica', true);
  execute 'delete from ops.task_events where task_id in (select id from ops.tasks where ' || _where || ')';
  execute 'delete from ops.tasks where ' || _where;
  perform set_config('session_replication_role', 'origin', true);
end $$;
-- A time on today's IST date.
create or replace function pg_temp.ist(_t text) returns timestamptz language sql as $$
  select (((now() at time zone 'Asia/Kolkata')::date + _t::time) at time zone 'Asia/Kolkata');
$$;
-- Learning calls left today = _n (the hub's day).
create or replace function pg_temp.learning_left(_n integer) returns void language sql as $$
  insert into ops.llm_spend (day, team, calls)
  select ops.llm_today(), 'learning', greatest(0, b.daily_calls - _n) from ops.llm_budgets b where b.team = 'learning'
  on conflict (day, team) do update set calls = excluded.calls;
$$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000024a1', 'x24-owner@test.in', '{"full_name":"Owner"}'),
  ('00000000-0000-0000-0000-0000000024a2', 'x24-admin@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000024a1', 'admin'), ('00000000-0000-0000-0000-0000000024a2', 'admin');
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000024a1', stopped_at = null where id;

-- =============================================================================
-- A1. Routes
-- =============================================================================
select pg_temp.expect((select array_agg(route order by position) = '{hub-fast,hub-json,hub-long,hub-private}' from ops.llm_routes),
  'the four hub routes are listed');
select pg_temp.expect((select bool_and(private = (route = 'hub-private')) from ops.llm_routes), 'only hub-private is private');
select pg_temp.expect(not exists (select 1 from ops.agents a where a.route is not null
                                     and not exists (select 1 from ops.llm_routes r where r.route = a.route)),
  'every agent''s route is a route name from the list');
select pg_temp.expect((select array_agg(key order by key) from ops.agents where private_words)
                      = '{admissions-advisor,dispatcher,grading-assistant,quality-gate,support-desk,trust-safety,tutor}',
  'the seven agents that read people''s own words are marked');
select pg_temp.expect((select bool_and(route = 'hub-private') from ops.agents where private_words), 'and all use the private route');
select pg_temp.expect_error($q$update ops.agents set route = 'hub-vision' where key = 'writer'$q$, 'a route not in the list is refused');
select pg_temp.expect_error($q$insert into ops.llm_routes (route, label, private) values ('gpt-4', 'Not ours', false)$q$,
  'a route name the worker does not know is refused');
select pg_temp.expect_error($q$insert into ops.llm_routes (route, label, private) values ('slm-qwen', 'Own model', false)$q$,
  'a model of our own counts as private');
insert into ops.llm_routes (route, label, private, position) values ('slm-qwen-2b', 'Qwen 2B, our own (phase B)', true, 50);

-- The worker's and the website's reads
select pg_temp.expect(has_function_privilege('content_service', 'ops.agent_routes()', 'execute')
                  and has_function_privilege('content_service', 'ops.agent_waits(text, text)', 'execute')
                  and has_function_privilege('service_role', 'public.ops_svc_agent_routes()', 'execute'),
  'the worker and the website''s server can read the routes');
select pg_temp.expect(not has_function_privilege('authenticated', 'public.ops_svc_agent_routes()', 'execute')
                  and not has_function_privilege('anon', 'public.ops_agent_route_set(text, text)', 'execute')
                  and not has_function_privilege('authenticated', 'ops.day_runs_if_due(timestamptz)', 'execute')
                  and not has_function_privilege('content_service', 'ops.plan_day()', 'execute'),
  'nobody else can read them, visitors can''t set them, and nobody calls the planner directly');
select pg_temp.expect((select route = 'hub-long' from ops.agent_routes() where agent = 'curriculum-reviewer')
                  and not exists (select 1 from ops.agent_routes() where agent = 'reliability'),
  'agents with a model are listed with their route, agents with none are not');

-- The superadmin changes a route
select pg_temp.as_user('00000000-0000-0000-0000-0000000024a2');
select pg_temp.expect((select count(*) >= 5 from public.ops_admin_routes()), 'an admin sees the routes');
select pg_temp.expect((select private_words from public.ops_admin_agent_models() where key = 'tutor'), 'and which agents are private');
select pg_temp.expect_error($q$select public.ops_agent_route_set('curriculum-reviewer', 'hub-json')$q$, 'another admin cannot change a route');
select pg_temp.reset_user();
select pg_temp.expect_error($q$select * from public.ops_admin_routes()$q$, 'a visitor cannot list them');
select pg_temp.as_user('00000000-0000-0000-0000-0000000024a1');
select public.ops_agent_route_set('curriculum-reviewer', 'hub-json');
select pg_temp.expect_error($q$select public.ops_agent_route_set('tutor', 'hub-fast')$q$, 'a private agent cannot move to a shared route');
select pg_temp.expect_error($q$select public.ops_agent_route_set('writer', 'nope')$q$, 'only a listed route');
select pg_temp.expect_error($q$select public.ops_agent_route_set('reliability', 'hub-fast')$q$, 'an agent with no model has no route to change');
select pg_temp.expect_error($q$select public.ops_agent_route_set('nobody', 'hub-fast')$q$, 'only a known agent');
select public.ops_agent_route_set('tutor', 'slm-qwen-2b');
select public.ops_agent_route_set('writer', 'slm-qwen-2b');
select pg_temp.reset_user();
select pg_temp.expect((select route = 'hub-json' from ops.agents where key = 'curriculum-reviewer')
                  and (select route = 'slm-qwen-2b' from ops.agents where key = 'tutor')
                  and (select route = 'slm-qwen-2b' from ops.agents where key = 'writer'),
  'the superadmin moved the reviewer to hub-json and the tutor and the writer to our own model');
select pg_temp.expect((select count(*) = 3 from public.audit_log where action = 'ops.agent_route_set'), 'each change is in the audit log');

-- What an agent waits for
select ops.agent_waits('community', 'neither YouTube nor Instagram is connected');
select pg_temp.expect((select waiting_on like 'neither YouTube%' and waiting_since is not null from ops.agents where key = 'community'),
  'the worker records what an agent waits for');
select ops.agent_waits('community', null);
select pg_temp.expect((select waiting_on is null and waiting_since is null from ops.agents where key = 'community'), 'and clears it');

-- =============================================================================
-- Courses for the planner. The seed's published courses are taken out of the way.
-- =============================================================================
update public.courses set status = 'draft' where status = 'published';
insert into public.courses (id, slug, title, level, status, published_at, outcomes) values
  ('00000000-0000-0000-0000-0000000024c1', 'x24-one', 'Pool from twenty', 'beginner', 'published', now() - interval '300 days', '{Build a RAG app}'),
  ('00000000-0000-0000-0000-0000000024c2', 'x24-two', 'Published exam', 'intermediate', 'published', now() - interval '200 days', '{Ship agents}'),
  ('00000000-0000-0000-0000-0000000024c3', 'x24-three', 'Never reviewed', 'beginner', 'published', now() - interval '100 days', '{}'),
  ('00000000-0000-0000-0000-0000000024c4', 'x24-four', 'Full pool', 'advanced', 'published', now() - interval '50 days', '{}');
insert into public.course_modules (id, course_id, position, title)
select ('00000000-0000-0000-0000-0000000024d' || n)::uuid, ('00000000-0000-0000-0000-0000000024c' || n)::uuid, 1, 'Module'
  from generate_series(1, 4) n;
insert into public.lessons (id, course_id, module_id, position, slug, title, kind)
select ('00000000-0000-0000-0000-0000000024e' || n)::uuid, ('00000000-0000-0000-0000-0000000024c' || n)::uuid,
       ('00000000-0000-0000-0000-0000000024d' || n)::uuid, 1, 'l' || n, 'Lesson ' || n, 'article'
  from generate_series(1, 4) n;
insert into public.lesson_content (lesson_id, body_md)
select ('00000000-0000-0000-0000-0000000024e' || n)::uuid, 'Lesson text ' || n from generate_series(1, 4) n;
insert into public.exams (id, course_id, title, status) values
  ('00000000-0000-0000-0000-0000000024f1', '00000000-0000-0000-0000-0000000024c1', 'Pool from twenty: final exam', 'draft'),
  ('00000000-0000-0000-0000-0000000024f2', '00000000-0000-0000-0000-0000000024c2', 'Published exam: final exam', 'draft'),
  ('00000000-0000-0000-0000-0000000024f4', '00000000-0000-0000-0000-0000000024c4', 'Full pool: final exam', 'draft');
insert into public.exam_questions (exam_id, position, prompt, options, correct_option_ids)
select e.id, g, 'Question ' || g || ' of ' || e.title, '[{"id":"a","text":"Yes"},{"id":"b","text":"No"}]', '{a}'
  from (values ('00000000-0000-0000-0000-0000000024f1'::uuid, 20), ('00000000-0000-0000-0000-0000000024f2'::uuid, 58),
               ('00000000-0000-0000-0000-0000000024f4'::uuid, 60)) v (id0, n)
  join public.exams e on e.id = v.id0
  cross join lateral generate_series(1, v.n) g;
update public.exams set status = 'published' where id = '00000000-0000-0000-0000-0000000024f2';
-- Reviews: course 1 forty days ago, course 2 ten days ago, course 4 sixty days ago, course 3 never.
insert into ops.memory (scope, key, value, written_by, updated_at) values
  ('course:00000000-0000-0000-0000-0000000024c1', 'review', '{"passed":true}', 'owner', now() - interval '40 days'),
  ('course:00000000-0000-0000-0000-0000000024c2', 'review', '{"passed":true}', 'owner', now() - interval '10 days'),
  ('course:00000000-0000-0000-0000-0000000024c4', 'review', '{"passed":true}', 'owner', now() - interval '60 days')
on conflict (scope, key) do update set updated_at = excluded.updated_at;
delete from learn.drafts where status in ('queued', 'writing');
delete from ops.day_runs;
select pg_temp.drop_tasks($w$idem_key like 'morning-report:%'$w$);

select pg_temp.expect((select array_agg(title order by ord) from (select title, row_number() over () ord from ops.rota_due()) x)
                      = '{"Never reviewed","Full pool","Pool from twenty"}',
  'the rota: never reviewed first, then the oldest review; a course reviewed 10 days ago waits');
select pg_temp.expect((select array_agg(title || ':' || questions) from ops.pool_due()) = '{"Pool from twenty:20","Published exam:58"}',
  'the pools: final exams under 60 questions, fewest first; no exam or a full one is left out');
update public.courses set title = '[TEST] ' || title where id in ('00000000-0000-0000-0000-0000000024c1', '00000000-0000-0000-0000-0000000024c3');
select pg_temp.expect((select array_agg(title) from ops.rota_due()) = '{"Full pool"}' and (select array_agg(title) from ops.pool_due()) = '{"Published exam"}',
  '[TEST] courses get no review and no exam questions');
update public.courses set title = replace(title, '[TEST] ', '') where id in ('00000000-0000-0000-0000-0000000024c1', '00000000-0000-0000-0000-0000000024c3');

-- =============================================================================
-- A2. The day plan
-- =============================================================================
update ops.agents set built = true, enabled = true, stopped_at = null
 where key in ('orchestrator', 'curriculum-reviewer', 'assessment-designer');

-- Off or stopped: nothing.
update ops.agents set enabled = false where key = 'orchestrator';
select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('06:30')) = '{}', 'nothing runs while the Orchestrator is off');
update ops.agents set enabled = true, stopped_at = now() where key = 'orchestrator';
select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('06:30')) = '{}', 'or stopped after failing');
update ops.agents set stopped_at = null where key = 'orchestrator';
update ops.settings set stopped_at = now() where id;
select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('06:30')) = '{report}', 'with the stop switch on, only the report comes');
select pg_temp.expect(not exists (select 1 from ops.tasks where type in ('curriculum.review', 'assessment.pool')),
  'and no work is queued');
select pg_temp.expect((select input #>> '{owner_brief,summary}' like '%The stop switch is on.%'
                         from ops.tasks where idem_key = 'morning-report:' || (now() at time zone 'Asia/Kolkata')::date),
  'the report says the stop switch is on');
delete from ops.day_runs;
select pg_temp.drop_tasks($w$idem_key like 'morning-report:%'$w$);
update ops.settings set stopped_at = null where id;

select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('05:50')) = '{}', 'nothing before 06:00 IST (and no top-up after 05:15)');

-- Within budget: 3 calls left today, nothing waiting.
select pg_temp.learning_left(3);
select pg_temp.expect(ops.learning_room() = 3, 'the learning team has 3 calls of room');
select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('06:30')) = '{plan,report}', 'at 06:30 IST the plan and the report run');
select pg_temp.expect((select count(*) = 1 from ops.tasks where type = 'curriculum.review'
                          and input ->> 'course_title' = 'Never reviewed' and (input ->> 'published')::boolean and (input ->> 'rota')::boolean),
  'one review from the rota: the course never reviewed');
select pg_temp.expect((select count(*) = 1 from ops.tasks where type = 'assessment.pool'), 'one question batch, keeping a call back for lesson drafts');
select pg_temp.expect((select input ->> 'course_title' = 'Pool from twenty' and (input ->> 'count')::int = 10
                          and (input ->> 'existing_count')::int = 20 and jsonb_array_length(input -> 'existing_prompts') = 20
                          and input ->> 'exam_id' = '00000000-0000-0000-0000-0000000024f1' and jsonb_array_length(input -> 'lessons') = 1
                         from ops.tasks where type = 'assessment.pool'),
  'the batch is for the smallest pool, 10 questions, with the exam''s current prompts');
select pg_temp.expect((select count(*) <= 3 from ops.tasks where state = 'queued' and ops.task_team(type) = 'learning'),
  'never more learning tasks than calls left');
select pg_temp.expect(ops.learning_room() = 1, 'and the queued work counts against the room');
select pg_temp.expect((select (summary -> 'reviews') = '["Never reviewed"]' and (summary -> 'pool') = '["Pool from twenty"]'
                          and (summary #>> '{teams,learning,left}')::int = 3
                         from ops.day_runs where kind = 'plan'), 'the plan records what it queued');
select pg_temp.expect((select count(distinct job) = 2 and bool_and(ok) from ops.agent_runs
                        where agent_key = 'orchestrator' and job in ('plan-day', 'morning-report') and started_at = now()),
  'both are recorded as Orchestrator runs');

-- Idempotent per day
select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('09:00')) = '{}', 'a later tick the same day does nothing');
select pg_temp.expect((select count(*) = 2 from ops.tasks where type in ('curriculum.review', 'assessment.pool')), 'and queues nothing more');
select pg_temp.expect(ops.rota_queue(1, 'plan') = '["Full pool"]', 'the rota moves on to the next course');
select pg_temp.expect(ops.rota_queue(1, 'plan') = '["Pool from twenty"]', 'never queueing a course twice');
select pg_temp.expect(ops.pool_queue(5, 'plan') = '["Published exam"]', 'a course with a batch waiting gets no second one');
select pg_temp.expect(ops.pool_queue(5, 'plan') = '[]', 'and a repeat queues nothing');
select pg_temp.expect((select (input ->> 'count')::int = 2 from ops.tasks where type = 'assessment.pool' and input ->> 'course_title' = 'Published exam'),
  'a pool two short of 60 gets 2');

-- Agents off: their work is not queued
select pg_temp.drop_tasks($w$type in ('curriculum.review', 'assessment.pool')$w$);
update ops.agents set enabled = false where key in ('curriculum-reviewer', 'assessment-designer');
select pg_temp.expect(ops.rota_queue(5, 'x') = '[]' and ops.pool_queue(5, 'x') = '[]', 'nothing for an agent that is off');
update ops.agents set enabled = true where key in ('curriculum-reviewer', 'assessment-designer');

-- Pool cap: with plenty of room the plan still queues at most 5 batches; with none it queues nothing.
select pg_temp.learning_left(0);
select pg_temp.expect((ops.plan_day() -> 'pool') = '[]' and not exists (select 1 from ops.tasks where type = 'assessment.pool'),
  'no room, no batches and no reviews');

-- =============================================================================
-- A3. The night top-up
-- =============================================================================
select pg_temp.drop_tasks($w$type in ('curriculum.review', 'assessment.pool')$w$);
delete from ops.day_runs;
select pg_temp.learning_left(2);
select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('03:40')) = '{top-up}', 'at 03:40 IST the night top-up runs');
select pg_temp.expect((select count(*) = 2 from ops.tasks where type = 'assessment.pool')
                  and not exists (select 1 from ops.tasks where type = 'curriculum.review'),
  'it spends the 2 calls left on question batches first');
select pg_temp.expect(ops.learning_room() = 0, 'and leaves nothing unspent or overspent');
select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('04:30')) = '{}', 'once a night');
delete from ops.day_runs;
select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('05:20')) = '{}', 'and never after 05:15 IST, when the hub''s day is about to end');
select pg_temp.drop_tasks($w$type in ('curriculum.review', 'assessment.pool')$w$);
select pg_temp.learning_left(5);
select pg_temp.expect((select jsonb_array_length(x -> 'pool') = 2 and jsonb_array_length(x -> 'reviews') = 3
                         from ops.night_topup() x), 'with more room: every due batch, then the next courses on the rota');
select pg_temp.expect((select count(*) = 5 from ops.tasks where state = 'queued' and ops.task_team(type) = 'learning'),
  'five calls, five tasks');

-- Marketing's leftover brings the news job forward when stories wait for a summary.
update ops.clock_jobs set last_started_at = now() where key = 'news';
select pg_temp.expect(not (ops.night_topup() ->> 'news_brought_forward')::boolean, 'no stories waiting: the news job keeps its time');
insert into content.stories (external_id, title, status, score) values ('x24-story', 'A story to summarise', 'picked', 5);
select pg_temp.expect((ops.night_topup() ->> 'news_brought_forward')::boolean, 'a story waiting: the news job is due now');
select pg_temp.expect((select ops.clock_due(j) from ops.clock_jobs j where key = 'news'), 'and the clock will start it');
insert into ops.llm_spend (day, team, calls) values (ops.llm_today(), 'marketing', 180)
on conflict (day, team) do update set calls = excluded.calls;
update ops.clock_jobs set last_started_at = now() where key = 'news';
select pg_temp.expect(not (ops.night_topup() ->> 'news_brought_forward')::boolean, 'with marketing''s share used, it is not');

-- =============================================================================
-- A4. The morning report
-- =============================================================================
delete from ops.day_runs;
select pg_temp.drop_tasks($w$idem_key like 'morning-report:%'$w$);
update ops.agents set stopped_at = now() - interval '3 hours', last_error = 'model endpoint answered HTTP 429' where key = 'scout';
update ops.agents set enabled = true, waiting_on = 'no model route (hub-fast) is set', waiting_since = now() - interval '2 days'
 where key = 'instructor-success';
insert into ops.llm_spend (day, team, calls) values (ops.llm_today() - 1, 'marketing', 143), (ops.llm_today() - 1, 'learning', 70)
on conflict (day, team) do update set calls = excluded.calls;
select ops.task_create('owner.report', '{"owner_brief":{"title":"Old report","summary":"Old.","risk":"low"},"sections":[],"to":"x"}', null, 'x24-old');
set local session_replication_role = replica;
update ops.tasks set created_at = now() - interval '3 days' where idem_key = 'x24-old';
set local session_replication_role = origin;
select ops.task_create('reliability.check', '{"probe":1}', null, 'x24-failed') as failed_id \gset
update ops.tasks set state = 'running', attempts = 3 where id = :failed_id;
update ops.tasks set state = 'failed', error = 'test' where id = :failed_id;
select pg_temp.learning_left(40);
select pg_temp.expect(ops.day_runs_if_due(pg_temp.ist('06:05')) = '{plan,report}', 'the 06:00 runs again on a new day');
select id as report_id, input as rep from ops.tasks where idem_key = 'morning-report:' || (now() at time zone 'Asia/Kolkata')::date \gset
select pg_temp.expect((select state = 'awaiting_owner' and type = 'owner.report' from ops.tasks where id = :report_id),
  'one report waits on the desk');
select pg_temp.expect((:'rep'::jsonb #>> '{owner_brief,title}') like 'Agent team, %: % done, 1 failed, 1 paused, % wait on you'
                  and char_length(:'rep'::jsonb #>> '{owner_brief,title}') <= 120
                  and (:'rep'::jsonb #>> '{owner_brief,risk}') = 'high',
  'its title counts the day; a stopped agent makes it high');
select pg_temp.expect((select jsonb_agg(s ->> 'label') from jsonb_array_elements(:'rep'::jsonb -> 'sections') s)
                      = '["Departments, last 24 hours","Every agent, last 24 hours","Waiting on a key or stuck","Hub use yesterday","Waiting on you","What the agents could not do, last 7 days","Today''s plan"]',
  'seven sections');
create temp table sec as select s ->> 'label' as label, s ->> 'text' as text from jsonb_array_elements(:'rep'::jsonb -> 'sections') s;
select pg_temp.expect((select text like '%Platform operations: 0 done, 1 failed%' from sec where label = 'Departments, last 24 hours'),
  'per department: tasks done and failed');
select pg_temp.expect((select text like '%(Scout): stopped 3 hours ago after failing: model endpoint answered HTTP 429%' from sec where label = 'Every agent, last 24 hours'),
  'a paused agent with its last error');
select pg_temp.expect((select text like '%Instructor success waits: no model route (hub-fast) is set (since 2 days ago)%' from sec where label = 'Waiting on a key or stuck'),
  'an agent waiting on a key');
select pg_temp.expect((select text like '%Marketing and news: 143 of 180 calls (79%)%' and text like '%Learning content: 70 of 140 calls (50%)%'
                         from sec where label = 'Hub use yesterday'), 'yesterday''s hub use per team against its share');
select pg_temp.expect((select text like '%owner.report: 1 (oldest 3 days)%' from sec where label = 'Waiting on you'),
  'what waits on the owner, by kind with the oldest age (not counting this report)');
select pg_temp.expect((select text like 'Reviews queued: %' and text like '%Night top-up: did not run.%' from sec where label = 'Today''s plan'),
  'and today''s plan');
select pg_temp.expect(ops.morning_report((now() at time zone 'Asia/Kolkata')::date, null) = :report_id, 'one report a day');

-- The superadmin reads it: approving only marks it read.
select pg_temp.as_user('00000000-0000-0000-0000-0000000024a1');
select pg_temp.expect(public.ops_owner_decide(:report_id, 'approve') = 'approved', 'the superadmin marks the report read');
select pg_temp.reset_user();
select pg_temp.expect((select output @> '{"read":true}' from ops.tasks where id = :report_id), 'nothing else happens');

-- The clock's tick runs it all and never fails on it.
select pg_temp.expect((ops.clock_tick(false, false) ? 'work'), 'the clock''s tick still answers');

-- =============================================================================
-- Exam pool approvals
-- =============================================================================
create temp table pq as select '[
  {"prompt":"Question 1 of Pool from twenty: final exam","multi":false,"options":[{"id":"a","text":"Yes"},{"id":"b","text":"No"}],"correct_option_ids":["a"],"explanation":"Repeat."},
  {"prompt":"What does a retriever return?","multi":false,"options":[{"id":"a","text":"Passages"},{"id":"b","text":"Prices"}],"correct_option_ids":["a"],"explanation":"It returns passages."},
  {"prompt":"Which help grounding? Choose all that apply.","multi":true,"options":[{"id":"a","text":"Citations"},{"id":"b","text":"Sources"},{"id":"c","text":"Guessing"}],"correct_option_ids":["a","b"],"explanation":"Citations and sources."}]'::jsonb as q;
select ops.task_create('assessment.save', jsonb_build_object('kind', 'pool', 'course_id', '00000000-0000-0000-0000-0000000024c1',
         'exam_id', '00000000-0000-0000-0000-0000000024f1', 'questions', (select q from pq),
         'owner_brief', jsonb_build_object('title', 'More questions', 'summary', 'Ten more.', 'risk', 'low'), 'sections', '[]'::jsonb, 'to', 'The course'),
       null, 'x24-pool-draft') as pool_draft \gset
select ops.task_create('assessment.save', jsonb_build_object('kind', 'pool', 'course_id', '00000000-0000-0000-0000-0000000024c2',
         'exam_id', '00000000-0000-0000-0000-0000000024f2', 'questions', (select q from pq),
         'owner_brief', jsonb_build_object('title', 'More questions', 'summary', 'Ten more.', 'risk', 'low'), 'sections', '[]'::jsonb, 'to', 'The course'),
       null, 'x24-pool-published') as pool_pub \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000024a1');
select pg_temp.expect(public.ops_owner_decide(:pool_draft, 'approve') = 'approved', 'the superadmin approves a batch for a draft exam');
select pg_temp.expect(public.ops_owner_decide(:pool_pub, 'approve') = 'approved', 'and one for a published exam');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 22 from public.exam_questions where exam_id = '00000000-0000-0000-0000-0000000024f1')
                  and (select status = 'draft' and questions_per_attempt = 20 from public.exams where id = '00000000-0000-0000-0000-0000000024f1'),
  'the draft exam gets the 2 new questions (the repeat is skipped) and keeps 20 a sitting');
select pg_temp.expect((select output @> '{"added":2,"copy":false,"questions":22,"status":"draft"}' from ops.tasks where id = :pool_draft),
  'the result says how many were added');
select pg_temp.expect((select count(*) = 58 from public.exam_questions where exam_id = '00000000-0000-0000-0000-0000000024f2')
                  and (select status = 'published' from public.exams where id = '00000000-0000-0000-0000-0000000024f2'),
  'a published exam is never changed');
select pg_temp.expect((select count(*) = 1 from public.exams e
                        where e.course_id = '00000000-0000-0000-0000-0000000024c2' and e.status = 'draft'
                          and e.title = 'Published exam: final exam (more questions)' and e.questions_per_attempt = 58
                          and (select count(*) from public.exam_questions q where q.exam_id = e.id) = 61),
  'its questions and the new ones go into a draft copy with the same questions a sitting');
select pg_temp.expect(ops.final_exam('00000000-0000-0000-0000-0000000024c2') <> '00000000-0000-0000-0000-0000000024f2',
  'and the draft copy is the pool the planner fills next');
select ops.task_create('assessment.save', jsonb_build_object('kind', 'pool', 'course_id', '00000000-0000-0000-0000-0000000024c1',
         'exam_id', '00000000-0000-0000-0000-0000000024f1', 'questions', (select q from pq),
         'owner_brief', jsonb_build_object('title', 'Again', 'summary', 'Again.', 'risk', 'low'), 'sections', '[]'::jsonb, 'to', 'The course'),
       null, 'x24-pool-again') as pool_again \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000024a1');
select pg_temp.expect_error(format($q$select public.ops_owner_decide(%s, 'approve')$q$, :pool_again),
  'a batch whose questions are all in the exam already is refused');
select pg_temp.reset_user();

-- =============================================================================
-- A6. The hub's capacity check
-- =============================================================================
select pg_temp.expect(has_function_privilege('content_service', 'ops.hub_capacity_save(jsonb)', 'execute')
                  and has_function_privilege('content_service', 'ops.llm_live_reserve()', 'execute')
                  and has_function_privilege('content_service', 'learn.draft_touch(uuid[])', 'execute')
                  and not has_function_privilege('authenticated', 'ops.hub_capacity_save(jsonb)', 'execute')
                  and not has_function_privilege('authenticated', 'learn.draft_touch(uuid[])', 'execute')
                  and not has_function_privilege('anon', 'public.ops_hub_capacity()', 'execute')
                  and not has_table_privilege('authenticated', 'ops.hub_capacity', 'select'),
  'only the worker writes the capacity snapshot and touches drafts; visitors cannot read it');

-- The live reserve: the live share less what the worker counted for it today.
delete from ops.llm_spend where team = 'live' and day = ops.llm_today();
select pg_temp.expect(ops.llm_live_reserve() = 150, 'the live reserve is the live share (150)');
insert into ops.llm_spend (day, team, calls) values (ops.llm_today(), 'live', 40);
select pg_temp.expect(ops.llm_live_reserve() = 110, 'less what live work used today');
update ops.llm_spend set calls = 400 where team = 'live' and day = ops.llm_today();
select pg_temp.expect(ops.llm_live_reserve() = 0, 'never below 0');

-- The writer
select pg_temp.expect_error($q$select ops.hub_capacity_save('[1]')$q$, 'a snapshot must be an object');
select pg_temp.expect_error(format('select ops.hub_capacity_save(%L)', jsonb_build_object('day', '2026-12-24', 'pad', repeat('x', 17000))),
  'and small');
select ops.hub_capacity_save(jsonb_build_object(
  'day', '1999-01-01', 'person', jsonb_build_object('email', 'someone@example.com', 'left', 9), 'email', 'someone@example.com',
  'app', jsonb_build_object('used', 40, 'limit', 500, 'left', 460),
  'background', jsonb_build_object('left', 310, 'stops_at', 350, 'used_by_jobs_today', 3),
  'bulk_left', 2, 'live_reserve', 150,
  'providers', jsonb_build_array(
    jsonb_build_object('provider', 'groq', 'model', 'openai/gpt-oss-20b', 'routes', jsonb_build_array('hub-fast'),
                       'paid_from', 'free tier', 'requests_left', 8, 'tokens_left', 1000, 'used_share', 0.92),
    jsonb_build_object('provider', 'google', 'model', 'gemini-flash', 'routes', jsonb_build_array('hub-json'),
                       'paid_from', 'free tier', 'requests_left', 900, 'tokens_left', null, 'used_share', 0.1),
    jsonb_build_object('provider', 'cerebras', 'model', 'llama', 'routes', jsonb_build_array('hub-long'),
                       'paid_from', 'credit', 'requests_left', 0, 'tokens_left', null, 'used_share', null)),
  'warnings', jsonb_build_array('hub-long failed 3 of its last 6 calls (in 15 minutes).'),
  'analytics_error', false));
select pg_temp.expect((select day = ops.llm_today() and fetched_at = now() and not (snapshot ? 'person') and not (snapshot ? 'email')
                         from ops.hub_capacity),
  'one row: a day far from today becomes today, and no person''s details are kept');
select ops.hub_capacity_save(jsonb_build_object('day', ops.llm_today()::text, 'bulk_left', 2,
  'app', jsonb_build_object('used', 40, 'limit', 500, 'left', 460),
  'background', jsonb_build_object('left', 310, 'stops_at', 350, 'used_by_jobs_today', 3),
  'providers', (select snapshot -> 'providers' from ops.hub_capacity), 'warnings', (select snapshot -> 'warnings' from ops.hub_capacity)));
select pg_temp.expect((select count(*) = 1 from ops.hub_capacity), 'a new check replaces the last one');

-- The day plan and the night top-up queue no more than the room the hub had for bulk work.
select pg_temp.drop_tasks($w$type in ('curriculum.review', 'assessment.pool') or (state in ('queued', 'running') and ops.task_team(type) = 'learning')$w$);
delete from learn.drafts where status in ('queued', 'writing');
select pg_temp.learning_left(40);
select pg_temp.expect(ops.hub_bulk_left() = 2 and ops.learning_room() = 2, 'with a fresh check, the learning room is capped at its bulk room');
update ops.hub_capacity set fetched_at = now() - interval '4 hours';
select pg_temp.expect(ops.hub_bulk_left() is null and ops.learning_room() = 40, 'a check over 3 hours old caps nothing');
update ops.hub_capacity set fetched_at = now(), day = ops.llm_today() - 1;
select pg_temp.expect(ops.hub_bulk_left() is null, 'nor does one from the hub''s last day');
update ops.hub_capacity set day = ops.llm_today();
select pg_temp.expect((select jsonb_array_length(x -> 'pool') + jsonb_array_length(x -> 'reviews') = 2 from ops.night_topup() x),
  'the night top-up queues only 2 with 40 calls in the share but 2 on the hub');

-- The superadmin sees the latest check; another admin does not.
select pg_temp.as_user('00000000-0000-0000-0000-0000000024a2');
select pg_temp.expect_error($q$select * from public.ops_hub_capacity()$q$, 'another admin cannot read the hub''s capacity');
select pg_temp.as_user('00000000-0000-0000-0000-0000000024a1');
select pg_temp.expect((select (snapshot #>> '{app,left}')::int = 460 from public.ops_hub_capacity()), 'the superadmin can');
select pg_temp.reset_user();

-- The morning report's "Hub capacity" section
select ops.morning_report((now() at time zone 'Asia/Kolkata')::date + 1, null) as cap_report_id \gset
select input as cap_rep from ops.tasks where id = :cap_report_id \gset
select pg_temp.expect((select jsonb_agg(s ->> 'label') from jsonb_array_elements(:'cap_rep'::jsonb -> 'sections') s)
                      = '["Departments, last 24 hours","Every agent, last 24 hours","Waiting on a key or stuck","Hub use yesterday","Hub capacity","Waiting on you","What the agents could not do, last 7 days","Today''s plan"]',
  'with a check in the last 24 hours, the report has a Hub capacity section after the hub''s use');
select (select s ->> 'text' from jsonb_array_elements(:'cap_rep'::jsonb -> 'sections') s where s ->> 'label' = 'Hub capacity') as cap_text \gset
select pg_temp.expect(:'cap_text' like 'Last check under an hour ago, for the hub''s day %'
                  and :'cap_text' like '%App calls left: 460 of 500.%'
                  and :'cap_text' like '%Background work may still use 310 calls (it stops at 350).%'
                  and :'cap_text' like '%Providers near their limit: groq openai/gpt-oss-20b (92% used); cerebras llama (no requests left, paid from a credit).%'
                  and :'cap_text' not like '%gemini%'
                  and :'cap_text' like '%Hub warnings:' || E'\n' || '- hub-long failed 3 of its last 6 calls%'
                  and :'cap_text' not like '%example.com%',
  'it gives app calls left, background room, providers near their limit and the hub''s warnings');
update ops.hub_capacity set fetched_at = now() - interval '25 hours';
select ops.morning_report((now() at time zone 'Asia/Kolkata')::date + 2, null) as old_report_id \gset
select pg_temp.expect((select not exists (select 1 from jsonb_array_elements(input -> 'sections') s where s ->> 'label' = 'Hub capacity')
                         from ops.tasks where id = :old_report_id), 'with no check in the last 24 hours, no section');

-- Lesson drafts waiting in a hub background job keep their claim.
insert into learn.drafts (id, course_id, lesson_id, kind, status, attempts, writing_started_at) values
  ('00000000-0000-0000-0000-0000000024b1', '00000000-0000-0000-0000-0000000024c1', '00000000-0000-0000-0000-0000000024e1', 'notes', 'writing', 1, now() - interval '40 minutes'),
  ('00000000-0000-0000-0000-0000000024b2', '00000000-0000-0000-0000-0000000024c2', '00000000-0000-0000-0000-0000000024e2', 'notes', 'review', 1, now() - interval '40 minutes');
select pg_temp.expect(learn.draft_touch(array['00000000-0000-0000-0000-0000000024b1', '00000000-0000-0000-0000-0000000024b2']::uuid[]) = 1,
  'touch keeps the claim on a draft still writing, and leaves others alone');
select pg_temp.expect(not exists (select 1 from learn.draft_claim(10) where id = '00000000-0000-0000-0000-0000000024b1'),
  'so the next claim does not send it again');
update learn.drafts set writing_started_at = now() - interval '40 minutes' where id = '00000000-0000-0000-0000-0000000024b1';
select pg_temp.expect(exists (select 1 from learn.draft_claim(10) where id = '00000000-0000-0000-0000-0000000024b1'),
  'without a touch, a draft left writing for 30 minutes is claimed again');

-- =============================================================================
-- A5. Reliability, daily
-- =============================================================================
select pg_temp.expect((select every_minutes = 60 from ops.scanners where key = 'reliability-daily')
                  and not exists (select 1 from ops.scanners where key = 'reliability-weekly'), 'the reliability scanner is daily');
update ops.agents set built = true, enabled = true, stopped_at = null where key = 'reliability';
update ops.agents set enabled = false, stopped_at = now(), last_error = 'boom' where key = 'analyst';
select pg_temp.drop_tasks($w$type = 'reliability.check'$w$);
select pg_temp.expect(ops.scan_reliability() = 1 and ops.scan_reliability() = 0, 'one check per IST day');
select pg_temp.expect((select idem_key = 'reliability:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')
                          and input ->> 'period' = 'day' and input -> 'agents' @> '[{"key":"analyst","stopped":true}]'
                         from ops.tasks where type = 'reliability.check'),
  'keyed by the day, and a paused agent is in even when switched off');

\echo AGENTS 24X7 TESTS PASSED
rollback;
