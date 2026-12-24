-- Every agent works daily, and support stays round the clock (Rishi, 2026-12-25: "All team agent should work daily,
-- support is live 24*7"). docs/automation/agents-24x7.md, section "Every agent, every day".
--
-- 1. Each agent gets its duty (daily, on-call, weekly) and its persona's name (docs/automation/personas.md).
-- 2. The Compliance officer checks every day instead of every week.
-- 3. The Planner runs every evening at 18:00 IST, so next week's plan is drafted as soon as it is missing.
-- 4. The morning report lists every agent: what it did in the last 24 hours, and any daily agent that did not run.
-- On-call agents (help desk, tutor, dispatcher, trust and safety, quality gate and the rest) keep working the moment
-- work arrives, day and night: the clock checks every 2 minutes and the agent job runs every 15.

alter table ops.agents add column if not exists persona text check (persona ~ '^[A-Z][a-z]{1,19}$');
alter table ops.agents add column if not exists duty text not null default 'on-call' check (duty in ('daily', 'on-call', 'weekly'));

update ops.agents a
   set persona = v.persona, duty = v.duty
  from (values
  ('orchestrator', 'Arjun', 'daily'),
  ('dispatcher', 'Disha', 'on-call'),
  ('quality-gate', 'Vera', 'on-call'),
  ('auditor', 'Satya', 'daily'),
  ('course-assistant', 'Mira', 'on-call'),
  ('assessment-designer', 'Nikhil', 'daily'),
  ('curriculum-reviewer', 'Gauri', 'daily'),
  ('tutor', 'Ada', 'on-call'),
  ('support-desk', 'Sam', 'on-call'),
  ('learner-success', 'Kiran', 'daily'),
  ('admissions-advisor', 'Neha', 'on-call'),
  ('instructor-success', 'Rohan', 'daily'),
  ('grading-assistant', 'Priya', 'on-call'),
  ('scout', 'Kabir', 'daily'),
  ('planner', 'Anaya', 'daily'),
  ('writer', 'Zoya', 'daily'),
  ('designer', 'Ira', 'on-call'),
  ('video-producer', 'Dev', 'daily'),
  ('publisher', 'Pia', 'on-call'),
  ('community', 'Sana', 'daily'),
  ('analyst', 'Aarav', 'daily'),
  ('email-marketer', 'Tanya', 'weekly'),
  ('finance-clerk', 'Lekha', 'daily'),
  ('compliance', 'Nora', 'daily'),
  ('reliability', 'Ojas', 'daily'),
  ('trust-safety', 'Raksha', 'on-call')
  ) v (key, persona, duty)
 where a.key = v.key and (a.persona is distinct from v.persona or a.duty is distinct from v.duty);

-- 2. Compliance, daily (the same checks; one report a day when something needs a look).
create or replace function ops.scan_compliance()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _key text := 'compliance:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
  _s public.billing_settings;
  _facts jsonb;
begin
  if exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  select * into _s from public.billing_settings where id;
  _facts := jsonb_build_object(
    'week', split_part(_key, ':', 2),
    'period', 'day',
    'billing', jsonb_build_object(
      'seller_name', coalesce(btrim(_s.seller_name), ''),
      'gstin_set', _s.seller_gstin is not null,
      'gstin_format_ok', coalesce(_s.seller_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$', false),
      'gstin_matches_state', coalesce(left(_s.seller_gstin, 2) = _s.seller_state_code, false),
      'state_code', _s.seller_state_code,
      'address_set', char_length(btrim(coalesce(_s.seller_address, ''))) >= 10,
      'sac_code', _s.sac_code,
      'gst_rate', _s.gst_rate),
    -- Invoices and credit notes of the last 90 days whose GST maths is off.
    'invoice_errors', coalesce((
      select jsonb_agg(x.v order by x.issued_at) from (
        select i.issued_at, jsonb_build_object(
                 'number', i.number, 'kind', i.kind,
                 'taxable_paise', i.taxable_paise, 'gst_rate', i.gst_rate,
                 'cgst_paise', i.cgst_paise, 'sgst_paise', i.sgst_paise, 'igst_paise', i.igst_paise,
                 'total_paise', i.total_paise, 'intra_state', c.intra,
                 'problems', array_remove(array[
                   case when abs((i.cgst_paise + i.sgst_paise + i.igst_paise) - i.taxable_paise * i.gst_rate / 100.0) > 1
                        then 'tax' end,
                   case when c.intra and i.igst_paise <> 0 then 'igst_in_state' end,
                   case when not c.intra and (i.cgst_paise + i.sgst_paise) <> 0 then 'cgst_sgst_out_of_state' end,
                   case when i.total_paise <> i.taxable_paise + i.cgst_paise + i.sgst_paise + i.igst_paise then 'total' end
                 ], null)) as v
          from public.invoices i
          cross join lateral (
            select (i.seller ->> 'state_code') is null or (i.buyer ->> 'state_code') is null
                   or (i.seller ->> 'state_code') = (i.buyer ->> 'state_code') as intra) c
         where i.issued_at > now() - interval '90 days'
           and (abs((i.cgst_paise + i.sgst_paise + i.igst_paise) - i.taxable_paise * i.gst_rate / 100.0) > 1
                or (c.intra and i.igst_paise <> 0)
                or (not c.intra and (i.cgst_paise + i.sgst_paise) <> 0)
                or i.total_paise <> i.taxable_paise + i.cgst_paise + i.sgst_paise + i.igst_paise)
         order by i.issued_at
         limit 20) x), '[]'::jsonb),
    -- Per numbering series (INV/2026-27, CN/2026-27): issued, highest, missing and repeated numbers.
    'numbering', coalesce((
      select jsonb_agg(jsonb_build_object(
               'series', s.series, 'kind', s.kind, 'issued', s.issued, 'highest', s.highest,
               'counter', coalesce(ic.last, 0),
               'missing', coalesce((
                 select jsonb_agg(g order by g) from (
                   select g from generate_series(1, greatest(s.highest, coalesce(ic.last, 0))) g
                    where not exists (select 1 from public.invoices i2
                                       where split_part(i2.number, '/', 1) || '/' || split_part(i2.number, '/', 2) = s.series
                                         and case when split_part(i2.number, '/', 3) ~ '^[0-9]{1,9}$'
                                                  then split_part(i2.number, '/', 3)::int end = g)
                    order by g limit 20) m), '[]'::jsonb),
               'repeated', s.repeated) order by s.series)
        from (
          select split_part(i.number, '/', 1) || '/' || split_part(i.number, '/', 2) as series,
                 min(i.kind) as kind, count(*)::int as issued,
                 max(split_part(i.number, '/', 3)::int) as highest,
                 (count(*) - count(distinct split_part(i.number, '/', 3)::int))::int as repeated
            from public.invoices i
           where i.number ~ '^(INV|CN)/[0-9]{4}-[0-9]{2}/[0-9]{1,9}$'
           group by 1
        ) s
        left join public.invoice_counters ic on ic.series = s.series), '[]'::jsonb),
    'paid_without_invoice', (
      select count(*)::int from public.orders o
       where o.status in ('paid', 'refunded')
         and not exists (select 1 from public.invoices i where i.order_id = o.id and i.kind = 'invoice')),
    'refunded_without_credit_note', (
      select count(*)::int from public.orders o
       where o.status = 'refunded'
         and not exists (select 1 from public.invoices i where i.order_id = o.id and i.kind = 'credit_note')),
    -- Reminder emails to quiet learners are marketing-type mail; they have no unsubscribe link yet.
    'marketing_emails_30d', (
      select count(*)::int from notify.outbox o
       where o.template = 'learner_inactive' and o.created_at > now() - interval '30 days'));
  perform ops.task_create('compliance.check', _facts, null, _key);
  return 1;
end$$;

insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('compliance-daily', 'compliance', 'scan_compliance', 60,
   'Once a day (IST): billing details, GST maths, invoice numbering, paid orders without invoices, marketing emails.')
on conflict (key) do update
  set agent = excluded.agent, fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;
delete from ops.scanners where key = 'compliance-weekly';
update ops.agents
   set job = 'Daily: billing details, GST maths and invoice numbers, email consent and the policy pages.'
 where key = 'compliance';
update ops.task_types
   set description = 'The Compliance officer''s daily check (no model): a report for the superadmin when something needs a look.'
 where key = 'compliance.check';

-- 3. The Planner, every evening. ops.plan_week() drafts next week's plan only when there is none, so the other
-- evenings are a quick check.
update ops.clock_jobs set weekday = null where key = 'plan-week' and weekday is not null;
update ops.agents
   set job = 'Every evening at 18:00 IST: drafts next week''s plan for LinkedIn, Instagram and videos as soon as it is missing; you approve it once.'
 where key = 'planner';

-- 4. The morning report, with every agent's last 24 hours (same as 20261226700000 otherwise).
create or replace function ops.morning_report(_day date, _plan jsonb)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  _done integer;
  _failed integer;
  _paused integer;
  _missed integer;
  _waiting integer;
  _depts text;
  _agents text;
  _keys text;
  _hub text;
  _cap text := ops.hub_capacity_text();
  _desk text;
  _plan_text text;
  _top jsonb;
  _risk text;
  _summary text;
begin
  -- Per department: agent tasks done and failed, and agent runs, in the last 24 hours.
  select coalesce(sum(x.done), 0), coalesce(sum(x.failed), 0),
         string_agg(format('%s: %s done, %s failed (%s runs, %s failed)', x.name, x.done, x.failed, x.runs, x.runs_failed),
                    E'\n' order by x.position)
    into _done, _failed, _depts
    from (select d.name, d.position,
                 (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                   where y.department = d.key and not y.outward and t.state = 'done' and t.updated_at > now() - interval '24 hours') as done,
                 (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                   where y.department = d.key and not y.outward and t.state = 'failed' and t.updated_at > now() - interval '24 hours') as failed,
                 (select count(*)::int from ops.agent_runs r join ops.agents a on a.key = r.agent_key
                   where a.department = d.key and r.started_at > now() - interval '24 hours') as runs,
                 (select count(*)::int from ops.agent_runs r join ops.agents a on a.key = r.agent_key
                   where a.department = d.key and r.started_at > now() - interval '24 hours' and r.ok = false) as runs_failed
            from ops.departments d) x;

  -- Agents that stopped themselves after failing, and agents switched off.
  select count(*) filter (where a.stopped_at is not null)::int,
         count(*) filter (where x.state = 'missed')::int,
         string_agg(format('- %s (%s): %s', coalesce(a.persona, a.name), a.name,
                           case x.state
                             when 'stopped' then format('stopped %s ago after failing: %s', ops.age_words(a.stopped_at),
                                                        coalesce(left(a.last_error, 200), 'no error recorded'))
                             when 'off' then 'switched off'
                             when 'waits' then 'waits: ' || a.waiting_on
                             when 'ran' then format('%s run(s)%s', x.runs, case when x.failed > 0 then format(', %s failed', x.failed) else '' end)
                             when 'checked' then 'checked, nothing to do'
                             when 'on-call' then 'on duty, nothing came in'
                             when 'weekly' then 'on duty, its weekly run is not due'
                             else 'did not run, though it should run every day' end),
                    E'\n' order by d.position, a.position)
    into _paused, _missed, _agents
    from ops.agents a
    join ops.departments d on d.key = a.department
    cross join lateral (
      select r.runs, r.failed,
             case when a.stopped_at is not null then 'stopped'
                  when not a.enabled then 'off'
                  when a.waiting_on is not null then 'waits'
                  when r.runs > 0 then 'ran'
                  when exists (select 1 from ops.scanners s where s.agent = a.key and s.last_error is null
                                and s.last_run_at > now() - interval '24 hours') then 'checked'
                  when a.duty = 'on-call' then 'on-call'
                  when a.duty = 'weekly' then 'weekly'
                  else 'missed' end as state
        from (select count(*)::int as runs, count(*) filter (where ar.ok = false)::int as failed
                from ops.agent_runs ar where ar.agent_key = a.key and ar.started_at > now() - interval '24 hours') r) x
   where a.built;

  -- Agents that wait for a key or a model route (what the worker reported), and agents whose tasks sit queued.
  select string_agg(x.line, E'\n' order by x.ord, x.pos)
    into _keys
    from (select 1 as ord, a.position as pos,
                 format('- %s waits: %s (since %s ago)', a.name, a.waiting_on, ops.age_words(a.waiting_since)) as line
            from ops.agents a where a.built and a.enabled and a.waiting_on is not null
          union all
          select 2, a.position, format('- %s has %s task(s) queued for over a day', a.name, q.n)
            from (select y.agent, count(*)::int as n from ops.tasks t join ops.task_types y on y.key = t.type
                   where t.state = 'queued' and t.created_at < now() - interval '24 hours' and y.agent is not null
                   group by y.agent) q
            join ops.agents a on a.key = q.agent
           where a.enabled and a.stopped_at is null and a.waiting_on is null) x;

  -- Hub use yesterday (the hub's UTC day that ended at 05:30 IST) against each team's share.
  select string_agg(format('%s: %s of %s calls%s', b.label, coalesce(s.calls, 0), b.daily_calls,
                           case when b.daily_calls > 0 then format(' (%s%%)', round(coalesce(s.calls, 0) * 100.0 / b.daily_calls)) else '' end),
                    E'\n' order by b.live desc, b.daily_calls desc, b.team)
    into _hub
    from ops.llm_budgets b
    left join ops.llm_spend s on s.team = b.team and s.day = ops.llm_today() - 1;

  -- What waits on the owner: by kind, oldest first.
  select string_agg(format('- %s: %s (oldest %s)', x.type, x.n, ops.age_words(x.oldest)), E'\n' order by x.oldest)
    into _desk
    from (select t.type, sum(1)::int as n, min(t.created_at) as oldest
            from ops.tasks t where t.state = 'awaiting_owner' and t.idem_key <> 'morning-report:' || _day
           group by t.type) x;
  _waiting := coalesce((select count(*)::int from ops.tasks t
                         where t.state = 'awaiting_owner' and t.idem_key <> 'morning-report:' || _day), 0);

  -- Today's plan and last night's top-up.
  select r.summary into _top from ops.day_runs r where r.day = _day and r.kind = 'top-up';
  _plan_text := concat_ws(E'\n',
    case when _plan is null then 'No plan today (the stop switch is on, or the planner did not run).'
         else format('Reviews queued: %s. Exam question batches queued: %s.',
                     coalesce(nullif((select string_agg(v, ', ') from jsonb_array_elements_text(_plan -> 'reviews') v), ''), 'none'),
                     coalesce(nullif((select string_agg(v, ', ') from jsonb_array_elements_text(_plan -> 'pool') v), ''), 'none')) end,
    case when _plan ? 'teams' then format('Learning has %s calls left today; %s lesson drafts wait to be written. Marketing has %s left; %s stories wait for a summary.',
                     _plan #>> '{teams,learning,left}', _plan #>> '{teams,learning,lesson_drafts_waiting}',
                     _plan #>> '{teams,marketing,left}', _plan #>> '{teams,marketing,stories_to_summarise}') end,
    case when _top is null then 'Night top-up: did not run.'
         else format('Night top-up: %s question batch(es), %s review(s)%s.',
                     jsonb_array_length(coalesce(_top -> 'pool', '[]')), jsonb_array_length(coalesce(_top -> 'reviews', '[]')),
                     case when (_top ->> 'news_brought_forward')::boolean then ', news summaries brought forward' else '' end) end);

  _risk := case when _paused > 0 then 'high' when _failed > 0 or _missed > 0 or _keys is not null then 'medium' else 'low' end;
  _summary := format('%s task(s) done and %s failed in the last 24 hours. %s agent(s) stopped after failing%s. %s item(s) wait for you.%s Approving marks this read; nothing leaves the academy.',
                     _done, _failed, _paused,
                     case when _missed > 0 then format(', and %s daily agent(s) did not run', _missed) else '' end, _waiting,
                     case when ops.stopped() then ' The stop switch is on.' else '' end);

  return ops.task_create('owner.report', jsonb_build_object(
    'owner_brief', jsonb_build_object(
      'title', left(format('Agent team, %s: %s done, %s failed, %s paused, %s wait on you',
                           to_char(_day, 'FMDD Mon'), _done, _failed, _paused, _waiting), 120),
      'summary', left(_summary, 600),
      'risk', _risk),
    'sections', jsonb_build_array(
      jsonb_build_object('label', 'Departments, last 24 hours', 'text', left(coalesce(_depts, 'No departments.'), 3000)),
      jsonb_build_object('label', 'Every agent, last 24 hours', 'text', left(coalesce(_agents, 'No agents.'), 3000)),
      jsonb_build_object('label', 'Waiting on a key or stuck', 'text', left(coalesce(_keys, 'Nothing.'), 3000)),
      jsonb_build_object('label', 'Hub use yesterday', 'text', left(coalesce(_hub, 'No budget set.'), 3000)))
    || case when _cap is null then '[]'::jsonb
            else jsonb_build_array(jsonb_build_object('label', 'Hub capacity', 'text', left(_cap, 3000))) end
    || jsonb_build_array(
      jsonb_build_object('label', 'Waiting on you', 'text', left(coalesce(_desk, 'Nothing.'), 3000)),
      jsonb_build_object('label', 'Today''s plan', 'text', left(_plan_text, 3000))),
    'to', 'The superadmin', 'day', _day), null, 'morning-report:' || _day);
end$$;

revoke execute on all functions in schema ops from public, anon, authenticated;
