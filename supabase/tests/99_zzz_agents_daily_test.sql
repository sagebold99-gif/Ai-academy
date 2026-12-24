-- Every agent works daily, support round the clock (migration 20261226800000, docs/automation/agents-24x7.md):
-- duties and persona names, the daily compliance check, the planner every evening, and the morning report's
-- line for every agent. Named 99_zzz so it runs after 99_zz.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;

-- Duties and names.
select pg_temp.expect((select count(*) from ops.agents where persona is null or duty is null) = 0, 'every agent has a persona name and a duty');
select pg_temp.expect((select persona from ops.agents where key = 'tutor') = 'Ada', 'the tutor is Ada');
select pg_temp.expect((select string_agg(key, ',' order by key) from ops.agents where duty = 'on-call')
                      = 'admissions-advisor,course-assistant,designer,dispatcher,grading-assistant,publisher,quality-gate,support-desk,trust-safety,tutor',
  'support and the other agents that answer arrivals are on call day and night');
select pg_temp.expect((select string_agg(key, ',') from ops.agents where duty = 'weekly') = 'email-marketer', 'only the newsletter is weekly');

-- Compliance, daily.
select pg_temp.expect(exists (select 1 from ops.scanners where key = 'compliance-daily' and agent = 'compliance' and every_minutes = 60)
                  and not exists (select 1 from ops.scanners where key = 'compliance-weekly'), 'the compliance scanner is daily');
delete from ops.tasks where idem_key = 'compliance:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
select pg_temp.expect(ops.scan_compliance() = 1, 'today''s compliance check is queued');
select pg_temp.expect((select input ->> 'period' = 'day' and input ->> 'week' = to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')
                         from ops.tasks where idem_key = 'compliance:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')),
  'it is keyed by the IST date');
select pg_temp.expect(ops.scan_compliance() = 0, 'once a day');

-- The planner, every evening.
select pg_temp.expect((select weekday is null and daily_at = '18:00' from ops.clock_jobs where key = 'plan-week'), 'the planner runs every evening at 18:00 IST');

-- The morning report lists every agent.
update ops.agents set enabled = true, stopped_at = null, waiting_on = null, waiting_since = null where built;
update ops.scanners set last_run_at = now() - interval '2 days', last_error = null;
update ops.scanners set last_run_at = now() - interval '1 hour' where agent = 'reliability';
delete from ops.agent_runs where agent_key in ('tutor', 'planner', 'support-desk', 'reliability', 'email-marketer')
   and started_at > now() - interval '24 hours';
select ops.run_start('tutor', 'tutor-answer') as run_id \gset
select ops.run_finish(:run_id, true, 2, null);
update ops.agents set waiting_on = 'no YouTube or Instagram keys yet', waiting_since = now() - interval '1 day' where key = 'community';
select ops.morning_report((now() at time zone 'Asia/Kolkata')::date + 20, null) as rid \gset
create temp table rep as select input from ops.tasks where id = :rid;
create temp table ag as
  select s ->> 'text' as text from rep, jsonb_array_elements(rep.input -> 'sections') s where s ->> 'label' = 'Every agent, last 24 hours';
select pg_temp.expect((select count(*) = 1 from ag), 'one section for every agent');
select pg_temp.expect((select array_length(regexp_split_to_array(text, E'\n'), 1) = (select count(*) from ops.agents where built) from ag),
  'one line per built agent');
select pg_temp.expect((select text like '%- Ada (Tutor): 1 run(s)%' from ag), 'an agent that ran, by its persona name');
select pg_temp.expect((select text like '%- Sam (Help desk): on duty, nothing came in%' from ag), 'support on call with nothing to do');
select pg_temp.expect((select text like '%- Ojas (Ops and reliability): checked, nothing to do%' from ag), 'a daily check that found nothing');
select pg_temp.expect((select text like '%- Anaya (Planner): did not run, though it should run every day%' from ag), 'a daily agent that missed its run');
select pg_temp.expect((select text like '%- Tanya (Email marketer): on duty, its weekly run is not due%' from ag), 'the weekly newsletter');
select pg_temp.expect((select text like '%- Sana (Community manager): waits: no YouTube or Instagram keys yet%' from ag), 'an agent waiting on keys');
select pg_temp.expect((select input #>> '{owner_brief,summary}' like '%daily agent(s) did not run%' from rep), 'the summary counts missed daily runs');

do $$ begin raise notice 'AGENTS DAILY TESTS PASSED'; end $$;
rollback;
