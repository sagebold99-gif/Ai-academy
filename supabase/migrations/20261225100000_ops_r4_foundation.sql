-- =============================================================================
-- Agent team step R4, part 1: what every later agent needs (docs/automation/r4-agents.md).
--
-- * ops.task_types.effect    the function that carries out an approved outward task of that type
--                            (support.send keeps its own code in ops.apply_outward).
-- * ops.task_types.on_done   a function run in the same transaction when a task of that type finishes:
--                            internal effects only (a draft or a preview saved inside the academy).
-- * owner.report             one outward type for reports to the superadmin (findings, exports, reviews).
--                            Approving only marks it read; nothing leaves the academy.
-- * ops.scanners             SQL that turns new work in the academy into tasks, each on its own schedule, run by
--                            the clock's tick and by the GitHub agents job. Only for agents that are on.
-- * Memory scopes 'course:@course' and 'instructor:@instructor' (from the task's course_id / instructor_id).
-- * ops.task_context also says which agents are on, so a chain can skip an optional step that is off.
-- * The clock starts the GitHub agents job when tasks wait for agents that run there.
--
-- The agents themselves come in the next migrations (one per department group). Nothing here reaches a person.
-- Idempotent: safe to re-run.
-- =============================================================================

alter table ops.task_types add column if not exists effect text check (effect is null or effect ~ '^[a-z][a-z0-9_]{2,62}$');
alter table ops.task_types add column if not exists on_done text check (on_done is null or on_done ~ '^[a-z][a-z0-9_]{2,62}$');
alter table ops.task_types drop constraint if exists task_types_effect_outward;
alter table ops.task_types add constraint task_types_effect_outward check (effect is null or outward);
alter table ops.task_types drop constraint if exists task_types_on_done_inward;
alter table ops.task_types add constraint task_types_on_done_inward check (on_done is null or not outward);

-- ---------------------------------------------------------------------------
-- Reports to the superadmin
-- ---------------------------------------------------------------------------
-- Approving a report marks it read. Its input carries owner_brief and sections [{label, text}].
create or replace function ops.effect_report_read(_task bigint, _edited jsonb)
returns jsonb
language sql security definer
set search_path = ''
as $$
  select jsonb_build_object('read', true);
$$;

insert into ops.task_types (key, department, agent, outward, handoffs, max_attempts, lease_seconds, description, effect) values
  ('owner.report', 'executive', null, true, '{}', 1, 600,
   'A report for the superadmin (findings, an export, a review). Approving marks it read; nothing leaves the academy.',
   'effect_report_read')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      max_attempts = excluded.max_attempts, lease_seconds = excluded.lease_seconds, description = excluded.description,
      effect = excluded.effect;

-- ---------------------------------------------------------------------------
-- Memory scopes for a course and an instructor
-- ---------------------------------------------------------------------------
create or replace function ops.resolve_scopes(_patterns text[], _input jsonb)
returns text[]
language sql immutable
set search_path = ''
as $$
  select coalesce(array_agg(s) filter (where s is not null), '{}')
    from (
      select case
               when p = 'learner:@user' then
                 case when coalesce(_input ->> 'user_id', '') ~ '^[0-9a-f-]{36}$' then 'learner:' || (_input ->> 'user_id') end
               when p = 'course:@course' then
                 case when coalesce(_input ->> 'course_id', '') ~ '^[0-9a-f-]{36}$' then 'course:' || (_input ->> 'course_id') end
               when p = 'instructor:@instructor' then
                 case when coalesce(_input ->> 'instructor_id', '') ~ '^[0-9a-f-]{36}$' then 'instructor:' || (_input ->> 'instructor_id') end
               else p
             end as s
        from unnest(_patterns) p
    ) x;
$$;

-- ---------------------------------------------------------------------------
-- Runtime: which agents are on, internal effects at finish, outward effects by type
-- ---------------------------------------------------------------------------
create or replace function ops.task_context(_task bigint)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _y ops.task_types;
begin
  select * into _t from ops.tasks where id = _task;
  if _t.id is null then
    raise exception 'unknown task %', _task using errcode = 'P0002';
  end if;
  select * into _y from ops.task_types where key = _t.type;
  return jsonb_build_object(
    'chain', coalesce((
      with recursive up as (
        select p.id, p.parent_id, p.type, p.output, p.owner_note, 1 as depth
          from ops.tasks p where p.id = _t.parent_id
        union all
        select p.id, p.parent_id, p.type, p.output, p.owner_note, up.depth + 1
          from ops.tasks p join up on p.id = up.parent_id
         where up.depth < 20
      )
      select jsonb_agg(jsonb_build_object('id', up.id, 'type', up.type, 'output', up.output, 'owner_note', up.owner_note)
                       order by up.depth desc)
        from up), '[]'::jsonb),
    'memory', coalesce((
      select jsonb_agg(jsonb_build_object('scope', m.scope, 'key', m.key, 'value', m.value, 'version', m.version)
                       order by m.scope, m.key)
        from ops.memory m
       where m.scope = any (ops.resolve_scopes(_y.memory_read, _t.input))), '[]'::jsonb),
    -- Agents that are on (built, switched on, not stopped), so a hand-off can skip an optional step that is off.
    'on', coalesce((select jsonb_agg(a.key order by a.key) from ops.agents a
                     where a.built and a.enabled and a.stopped_at is null), '[]'::jsonb));
end$$;


create or replace function ops.task_finish(_task bigint, _output jsonb, _handoffs jsonb default '[]'::jsonb,
                                           _memory jsonb default '[]'::jsonb)
returns bigint[]
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _y ops.task_types;
  _h jsonb;
  _m jsonb;
  _ids bigint[] := '{}';
  _scopes text[];
begin
  select * into _t from ops.tasks where id = _task for update;
  if _t.id is null or _t.state <> 'running' then
    raise exception 'task % is not running', _task using errcode = '55000';
  end if;
  select * into _y from ops.task_types where key = _t.type;
  perform set_config('ops.actor', 'agent:' || _y.agent, true);
  if jsonb_typeof(coalesce(_handoffs, '[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(_memory, '[]'::jsonb)) <> 'array' then
    raise exception 'hand-offs and memory must be lists' using errcode = '22023';
  end if;

  for _h in select * from jsonb_array_elements(coalesce(_handoffs, '[]'::jsonb)) loop
    if not ((_h ->> 'type') = any (_y.handoffs)) then
      raise exception '% may not hand off to %', _t.type, coalesce(_h ->> 'type', 'nothing') using errcode = '42501';
    end if;
    if jsonb_typeof(_h -> 'input') <> 'object' then
      raise exception 'a hand-off needs an input object' using errcode = '22023';
    end if;
    _ids := _ids || ops.task_create(_h ->> 'type', _h -> 'input', _t.id,
      _t.id || ':' || (_h ->> 'type') || ':' || left(coalesce(_h ->> 'key', ''), 60));
  end loop;

  _scopes := ops.resolve_scopes(_y.memory_write, _t.input);
  for _m in select * from jsonb_array_elements(coalesce(_memory, '[]'::jsonb)) loop
    if not ((_m ->> 'scope') = any (_scopes)) then
      raise exception '% may not write memory in %', _t.type, coalesce(_m ->> 'scope', 'nothing') using errcode = '42501';
    end if;
    perform ops.memory_put(_m ->> 'scope', _m ->> 'key', _m -> 'value', _t.id, 'agent:' || _y.agent);
  end loop;

  update ops.tasks set state = 'done', output = coalesce(_output, '{}'::jsonb), lease_until = null, error = null
   where id = _task;
  -- A type's internal effect (saving a draft or a preview inside the academy; never reaching a person), in the same
  -- transaction as the finish.
  if _y.on_done is not null then
    execute format('select ops.%I($1)', _y.on_done) using _task;
  end if;
  return _ids;
end$$;


create or replace function ops.apply_outward(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _reply text;
  _r record;
  _effect text;
  _out jsonb;
begin
  select * into _t from ops.tasks where id = _task;
  if _t.type = 'support.send' then
    _reply := btrim(coalesce(nullif(_edited ->> 'reply', ''), _t.input ->> 'reply', ''));
    if char_length(_reply) not between 2 and 4000 then
      raise exception 'The reply must be 2 to 4,000 characters.' using errcode = '22023';
    end if;
    -- A person may have answered or closed the ticket from Admin > Help while this draft waited.
    if exists (select 1 from ops.tickets k where k.id = (_t.input ->> 'ticket_id')::uuid and k.status <> 'open') then
      raise exception 'A person already answered or closed this ticket. Reject this draft.' using errcode = '55000';
    end if;
    update ops.tickets set answer = _reply, status = 'answered', answered_at = now(), updated_at = now(),
                           category = coalesce(category, _t.input ->> 'category')
     where id = (_t.input ->> 'ticket_id')::uuid
    returning user_id, subject into _r;
    if _r.user_id is null then
      raise exception 'The ticket no longer exists.' using errcode = 'P0002';
    end if;
    if to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is not null then
      perform notify.enqueue('help-answered:' || (_t.input ->> 'ticket_id'), 'ops.help_answered', 'email', p.email,
                             'help_answered', jsonb_build_object('fullName', p.full_name, 'subject', _r.subject))
         from public.profiles p where p.id = _r.user_id and p.email is not null;
    end if;
    return jsonb_build_object('reply_sent', _reply, 'edited', _reply is distinct from btrim(coalesce(_t.input ->> 'reply', '')));
  end if;
  -- Every other outward type names its effect function in ops.task_types.effect (one per type, defined with the type).
  select y.effect into _effect from ops.task_types y where y.key = _t.type;
  if _effect is not null then
    execute format('select ops.%I($1, $2)', _effect) into _out using _task, _edited;
    return coalesce(_out, '{}'::jsonb);
  end if;
  raise exception 'no effect is defined for %', _t.type using errcode = '22023';
end$$;



-- ---------------------------------------------------------------------------
-- Scanners: new work in the academy becomes tasks
-- ---------------------------------------------------------------------------
create table if not exists ops.scanners (
  key           text primary key check (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  agent         text not null references ops.agents (key),
  -- An ops function with no arguments that creates tasks (ops.task_create with a stable key, so a repeat creates
  -- nothing new) and returns how many it created.
  fn            text not null check (fn ~ '^[a-z][a-z0-9_]{2,62}$'),
  every_minutes integer not null check (every_minutes between 2 and 10080),
  last_run_at   timestamptz,
  last_created  integer,
  last_error    text check (char_length(last_error) <= 300),
  description   text not null check (char_length(description) between 5 and 300)
);
alter table ops.scanners enable row level security;
revoke all on ops.scanners from public, anon, authenticated;

-- Runs every scanner that is due (or all, with _force) for agents that are on. A scanner's error is kept on its row
-- and never stops the others. Returns {scanner: created}.
create or replace function ops.scan_run(_force boolean default false)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _s ops.scanners;
  _n integer;
  _out jsonb := '{}'::jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('ops.scan_run')) then
    return _out;
  end if;
  for _s in
    select s.* from ops.scanners s join ops.agents a on a.key = s.agent
     where a.built and a.enabled and a.stopped_at is null
       and (_force or s.last_run_at is null or s.last_run_at <= now() - make_interval(mins => s.every_minutes) + interval '1 minute')
     order by s.key
     for update of s skip locked
  loop
    perform set_config('ops.actor', 'agent:' || _s.agent, true);
    begin
      execute format('select ops.%I()', _s.fn) into _n;
      update ops.scanners set last_run_at = now(), last_created = coalesce(_n, 0), last_error = null where key = _s.key;
      _out := _out || jsonb_build_object(_s.key, coalesce(_n, 0));
    exception when others then
      update ops.scanners set last_run_at = now(), last_created = 0, last_error = left(sqlstate || ': ' || sqlerrm, 300)
       where key = _s.key;
    end;
  end loop;
  perform set_config('ops.actor', '', true);
  return _out;
end$$;

-- Admin > Agent team: the scanners and their last result.
create or replace function public.ops_admin_scanners()
returns table (key text, agent text, every_minutes integer, last_run_at timestamptz, last_created integer,
               last_error text, description text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select s.key, s.agent, s.every_minutes, s.last_run_at, s.last_created, s.last_error, s.description
                 from ops.scanners s order by s.agent, s.key;
end$$;

-- ---------------------------------------------------------------------------
-- The clock: the GitHub agents job when tasks wait there; Trust and safety runs in the website with the help desk
-- ---------------------------------------------------------------------------
alter table ops.clock_jobs drop constraint if exists clock_jobs_needs_check;
alter table ops.clock_jobs add constraint clock_jobs_needs_check check (needs in ('email', 'posts', 'videos', 'drafts', 'tasks'));
insert into ops.clock_jobs (key, workflow, inputs, every_minutes, needs) values
  ('agents', 'ops-agents.yml', '{"job":"agents"}', 15, 'tasks')
on conflict (key) do nothing;

create or replace function ops.web_agent(_agent text)
returns text
language plpgsql immutable
set search_path = ''
as $$
begin
  if _agent is null or _agent not in ('dispatcher', 'trust-safety', 'support-desk', 'quality-gate', 'tutor') then
    raise exception 'agent % does not run in the website', _agent using errcode = '42501';
  end if;
  return _agent;
end$$;

create or replace function ops.clock_waiting(_kind text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case _kind
    when 'email' then exists (select 1 from notify.outbox o
                               where (o.status = 'pending' and o.available_at <= now())
                                  or (o.status = 'processing' and o.locked_at < now() - interval '15 minutes'))
    when 'posts' then exists (select 1 from content.brand_due(1))
    when 'videos' then exists (select 1 from content.video_due(1)) or exists (select 1 from content.yt_due(1))
    when 'drafts' then exists (select 1 from learn.drafts d
                                where d.status = 'queued'
                                   or (d.status = 'writing' and d.writing_started_at < now() - interval '30 minutes'))
    -- Tasks for the agents that run on GitHub (everything except the website's help-desk agents and the tutor).
    when 'tasks' then exists (select 1 from ops.tasks_pending() p
                               where p.queued > 0
                                 and p.agent not in ('dispatcher', 'trust-safety', 'support-desk', 'quality-gate', 'tutor'))
    else false end;
$$;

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
  -- The agents' scanners: SQL that turns new work in the academy into tasks (ops.scanners). Each is due on its own.
  perform ops.scan_run(false);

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
  _waiting := exists (select 1 from ops.tasks_pending() p where p.queued > 0 and p.agent in ('dispatcher', 'trust-safety', 'support-desk', 'quality-gate'))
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
grant execute on function ops.scan_run(boolean) to content_service;
revoke execute on function public.ops_admin_scanners() from public, anon;
grant execute on function public.ops_admin_scanners() to authenticated;
