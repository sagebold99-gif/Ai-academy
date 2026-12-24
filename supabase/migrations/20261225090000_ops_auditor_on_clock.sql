-- The Auditor runs from the clock (docs/automation/clock-and-health.md, docs/automation/v2-runtime.md).
-- Until now it ran only as a GitHub job that the clock starts, and the clock has no GitHub token yet, so it never ran.
-- The audit is SQL only, so the clock's tick runs it once a day at 09:00 IST (or on the first tick after, if the
-- clock was down), recorded as the Auditor's run like any other. It is skipped while the Auditor is off or stopped.
-- The GitHub job stays as a slow fallback (running the audit twice is harmless). The clock no longer starts it.
-- Idempotent: safe to re-run. Changes no data except ops.settings.last_audit and the Auditor's run history.

-- The Auditor's checks, with three more lines that are reported but are not rule breaks:
--   agents_on_not_built  agents switched on that are not built yet (they do nothing)
--   failed_last_week     tasks that ran out of attempts in the last 7 days
--   outward_waiting      outward work waiting for the superadmin right now
create or replace function ops.audit_run()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _r jsonb;
  _n integer;
begin
  select jsonb_build_object(
    -- An outward task that was carried out without the superadmin of the time (or with no decision at all).
    'outward_without_owner', (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                               where y.outward and t.state in ('approved', 'rejected', 'sent_back')
                                 and (t.decided_by is null or t.decided_at is null)),
    -- Running past the claim by more than an hour, or queued for over two days while the agent is on.
    'stuck_running', (select count(*)::int from ops.tasks t where t.state = 'running' and t.lease_until < now() - interval '1 hour'),
    'stuck_queued', (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                       join ops.agents a on a.key = y.agent
                      where t.state = 'queued' and t.created_at < now() - interval '2 days'
                        and a.enabled and a.stopped_at is null),
    -- Waiting for the owner for more than 7 days (reported, not a rule break).
    'waiting_long', (select count(*)::int from ops.tasks t where t.state = 'awaiting_owner' and t.created_at < now() - interval '7 days'),
    -- Agent memory with no source task.
    'memory_untraced', (select count(*)::int from ops.memory m where m.written_by <> 'owner' and m.source_task is null),
    -- A task with no history row.
    'tasks_without_history', (select count(*)::int from ops.tasks t
                               where not exists (select 1 from ops.task_events e where e.task_id = t.id)),
    -- Reported only.
    'agents_on_not_built', (select count(*)::int from ops.agents a where a.enabled and not a.built),
    'failed_last_week', (select count(*)::int from ops.tasks t where t.state = 'failed' and t.updated_at > now() - interval '7 days'),
    'outward_waiting', (select count(*)::int from ops.tasks t where t.state = 'awaiting_owner')
  ) into _r;
  _n := (_r ->> 'outward_without_owner')::int + (_r ->> 'stuck_running')::int + (_r ->> 'stuck_queued')::int
      + (_r ->> 'memory_untraced')::int + (_r ->> 'tasks_without_history')::int;
  update ops.settings set last_audit = _r || jsonb_build_object('problems', _n), last_audit_at = now() where id;
  return _n;
end$$;

-- Runs the audit as the Auditor when today's 09:00 IST audit hasn't happened yet. Returns the number of problems,
-- or null when nothing ran (not due, or the Auditor is off or stopped). A failure is recorded on the Auditor's run
-- and never breaks the clock's tick.
create or replace function ops.audit_if_due()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _local timestamp := now() at time zone 'Asia/Kolkata';
  _slot timestamptz;
  _last timestamptz;
  _run bigint;
  _n integer;
begin
  _slot := ((date_trunc('day', _local) + time '09:00') at time zone 'Asia/Kolkata');
  if _slot > now() then
    _slot := _slot - interval '1 day';
  end if;
  select s.last_audit_at into _last from ops.settings s limit 1;
  if _last is not null and _last >= _slot then
    return null;
  end if;
  -- Null while the Auditor is off, stopped or not built: nothing runs and nothing is recorded.
  _run := ops.run_start('auditor', 'audit');
  if _run is null then
    return null;
  end if;
  begin
    _n := ops.audit_run();
    perform ops.run_finish(_run, true, _n, null);
    return _n;
  exception when others then
    perform ops.run_finish(_run, false, null, 'the audit failed (' || sqlstate || ')');
    return null;
  end;
end$$;

-- The clock no longer starts the GitHub audit job: it runs the audit itself (above).
update ops.clock_jobs set enabled = false where key = 'audit';

/* One tick of the clock. Returns what the clock should do next:
     work    learners' work waits and the private model route is healthy: call the website's work job
     probe   the private route is due a test call
     start   GitHub workflows to start (claimed here, so two ticks never start the same job twice)
     alerts  checks that failed for 5 minutes (repeated daily) or recovered
   _dispatch / _alert are false while the clock has no GitHub token / no alert channel: nothing is claimed then.
   While the private route fails, no work starts: an outage must not use up the tasks' 3 attempts. */
create or replace function ops.clock_tick(_dispatch boolean default false, _alert boolean default false)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _route ops.beats;
  _waiting boolean;
  _start jsonb := '[]'::jsonb;
  _alerts jsonb := '[]'::jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('ops.clock_tick')) then
    return jsonb_build_object('work', false, 'probe', false, 'start', _start, 'alerts', _alerts);
  end if;
  perform ops.beat('clock', true);
  -- The Auditor is SQL only, so it runs here every day: no GitHub token or runner needed.
  perform ops.audit_if_due();

  insert into ops.health_checks as h (key, ok, detail, failing_since, checked_at)
  select e.key, e.ok, e.detail, case when e.ok then null else now() end, now() from ops.health_eval() e
  on conflict (key) do update
    set ok = excluded.ok, detail = excluded.detail, checked_at = excluded.checked_at,
        failing_since = case when excluded.ok then null else coalesce(h.failing_since, now()) end;

  if _alert then
    with due as (
      select h.key, h.ok, h.detail from ops.health_checks h
       where (h.ok and h.alerted_at is not null)
          or (not h.ok and h.failing_since <= now() - interval '5 minutes'
              and (h.alerted_at is null or h.alerted_at < now() - interval '24 hours'))
    ), marked as (
      update ops.health_checks h set alerted_at = case when d.ok then null else now() end
        from due d where d.key = h.key
      returning h.key
    )
    select coalesce(jsonb_agg(jsonb_build_object('key', d.key, 'label', e.label, 'ok', d.ok, 'detail', d.detail) order by d.key), '[]'::jsonb)
      into _alerts from due d join marked m on m.key = d.key join ops.health_eval() e on e.key = d.key;
  end if;

  if _dispatch then
    with due as (
      select j.key from ops.clock_jobs j where ops.clock_due(j) for update
    ), started as (
      update ops.clock_jobs j
         set prev_started_at = j.last_started_at, last_started_at = now(), retry_at = null, last_error = null
        from due where due.key = j.key
      returning j.key, j.workflow, j.inputs
    )
    select coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'workflow', s.workflow, 'inputs', s.inputs) order by s.key), '[]'::jsonb)
      into _start from started s;
  end if;

  select * into _route from ops.beats b where b.key = 'route:hub-private';
  _waiting := exists (select 1 from ops.tasks_pending() p where p.queued > 0 and p.agent in ('dispatcher', 'support-desk', 'quality-gate'))
           or exists (select 1 from learn.questions q, learn.settings s, ops.agents a
                       where s.tutor_enabled and a.key = 'tutor' and a.built and a.enabled and a.stopped_at is null
                         and (q.status = 'queued' or (q.status = 'thinking' and q.thinking_started_at < now() - interval '30 minutes')));
  return jsonb_build_object(
    'work', _waiting and coalesce(_route.ok, false),
    'probe', _route.key is null
             or (_route.ok and _route.last_at < now() - interval '6 hours')
             or (not _route.ok and _route.last_at < now() - interval '1 hour'),
    'start', _start, 'alerts', _alerts);
end$$;

revoke execute on all functions in schema ops from public, anon, authenticated;
