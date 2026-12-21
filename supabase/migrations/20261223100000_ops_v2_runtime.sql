-- =============================================================================
-- Agent team version 2: departments and a deterministic task runtime.
-- Design: docs/automation/departments.md. This build: docs/automation/v2-runtime.md.
--
-- * ops.departments: the 7 departments; every agent belongs to one.
-- * ops.task_types: one row per kind of work. It fixes the one agent that may
--   work on it, the types it may hand off to, whether it is outward (reaches a
--   person outside the team, goes public or touches money), the memory scopes
--   it may read and write, attempts and claim time.
-- * ops.tasks: every piece of work. A trigger allows only the moves in
--   ops.task_moves, so no agent can skip a step. Outward tasks start in
--   awaiting_owner and only the superadmin (public.ops_owner_decide) can carry
--   them out; the effect happens in the same transaction.
-- * ops.task_events: append-only history of every task and memory change.
-- * ops.memory: long-term memory by scope and key, written only when a task
--   finishes (scopes its type allows) or by the superadmin.
-- * ops.tickets: help tickets from signed-in users (public.help_submit).
-- * ops.settings.superadmin_id: the one human who approves (an admin account).
--
-- New agents start paused. Nothing reaches a person until the superadmin
-- approves it. Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Departments and agents
-- ---------------------------------------------------------------------------
create table if not exists ops.departments (
  key      text primary key check (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  name     text not null check (char_length(name) between 2 and 60),
  mission  text not null check (char_length(mission) between 5 and 300),
  position smallint not null default 0
);

insert into ops.departments (key, name, mission, position) values
  ('executive',            'Executive office',        'Routes incoming work, checks every outward draft, keeps the rules and the inbox.', 10),
  ('academics',            'Academics',               'Course content and assessments, always as drafts until accepted.', 20),
  ('student-success',      'Student success',         'Tutoring, help tickets and reminders for learners.', 30),
  ('instructor-relations', 'Instructor relations',    'Onboarding and grading help for instructors.', 40),
  ('marketing',            'Marketing and growth',    'News, posts, videos, community and email marketing.', 50),
  ('finance',              'Finance and compliance',  'Payment matching, invoices and exports, policies and consent.', 60),
  ('platform-ops',         'Platform operations',     'Health checks, backups, and screening what people write.', 70)
on conflict (key) do update set name = excluded.name, mission = excluded.mission, position = excluded.position;

alter table ops.agents add column if not exists department text references ops.departments (key);
-- The LLM hub route the agent's model calls use (docs/automation/departments.md section 9); null = no model.
alter table ops.agents add column if not exists route text;
alter table ops.agents drop constraint if exists agents_route_check;
alter table ops.agents add constraint agents_route_check
  check (route is null or route in ('hub-fast', 'hub-json', 'hub-long', 'hub-private'));

-- New agents. Built ones start paused (enabled = false) and a re-run never switches them back on or off.
insert into ops.agents (key, name, squad, job, built, enabled, position, department, route) values
  ('dispatcher',          'Dispatcher',          'control',  'Routes every new request (help tickets now) to one department and task type: rules first, the model picks from fixed labels.', true, false, 11, 'executive', 'hub-private'),
  ('quality-gate',        'Quality gate',        'control',  'Checks every outward draft before you see it: code checks, then a rule-by-rule model review. Fails go back once, then to you.', true, false, 12, 'executive', 'hub-private'),
  ('auditor',             'Auditor',             'control',  'Daily: every outward action has your approval, nothing is stuck, every memory write is traceable.', true, false, 13, 'executive', null),
  ('assessment-designer', 'Assessment designer', 'learning', 'Question banks and final exams, kept as drafts.', false, true, 22, 'academics', 'hub-json'),
  ('curriculum-reviewer', 'Curriculum reviewer', 'learning', 'Reviews a course an instructor submits against the academy''s rubric before you publish it.', false, true, 23, 'academics', 'hub-long'),
  ('support-desk',        'Help desk',           'learning', 'Drafts replies to help tickets from the help notes; every reply waits for your approval.', true, false, 32, 'student-success', 'hub-private'),
  ('admissions-advisor',  'Admissions advisor',  'learning', 'Suggests a course or path to a new sign-up from their goal.', false, true, 34, 'student-success', 'hub-fast'),
  ('instructor-success',  'Instructor success',  'learning', 'Onboarding checklist and course readiness checks for new instructors.', false, true, 41, 'instructor-relations', 'hub-fast'),
  ('grading-assistant',   'Grading assistant',   'learning', 'Drafts feedback on submitted assignments for the instructor to use or change.', false, true, 42, 'instructor-relations', 'hub-private'),
  ('compliance',          'Compliance officer',  'business', 'Checks policy pages, invoice details, email consent and data requests.', false, true, 62, 'finance', 'hub-json'),
  ('trust-safety',        'Trust and safety',    'business', 'Screens what people write for abuse, spam and personal data before other agents use it.', false, true, 72, 'platform-ops', 'hub-private')
on conflict (key) do update
  set name = excluded.name, squad = excluded.squad, job = excluded.job, built = excluded.built,
      position = excluded.position, department = excluded.department, route = excluded.route;

-- Existing agents into their departments (names and jobs stay as earlier stages set them).
update ops.agents a set department = d.department, position = d.position, route = d.route
  from (values
    ('orchestrator',     'executive',       10::smallint, null),
    ('course-assistant', 'academics',       21::smallint, 'hub-long'),
    ('tutor',            'student-success', 31::smallint, 'hub-private'),
    ('learner-success',  'student-success', 33::smallint, null),
    ('scout',            'marketing',       51::smallint, 'hub-fast'),
    ('planner',          'marketing',       52::smallint, null),
    ('writer',           'marketing',       53::smallint, 'hub-json'),
    ('designer',         'marketing',       54::smallint, null),
    ('video-producer',   'marketing',       55::smallint, 'hub-json'),
    ('publisher',        'marketing',       56::smallint, null),
    ('community',        'marketing',       57::smallint, 'hub-fast'),
    ('analyst',          'marketing',       58::smallint, null),
    ('email-marketer',   'marketing',       59::smallint, 'hub-json'),
    ('finance-clerk',    'finance',         61::smallint, null),
    ('reliability',      'platform-ops',    71::smallint, null)
  ) as d (key, department, position, route)
 where a.key = d.key;
update ops.agents set department = 'executive' where department is null;
-- A default keeps earlier migrations' agent lists working when they run again (their rows exist already).
alter table ops.agents alter column department set default 'executive';
alter table ops.agents alter column department set not null;

-- The one human in the loop, and the Auditor's last result.
alter table ops.settings add column if not exists superadmin_id uuid references public.profiles (id) on delete set null;
alter table ops.settings add column if not exists last_audit jsonb;
alter table ops.settings add column if not exists last_audit_at timestamptz;

-- True for the superadmin: an admin (not suspended) whose id is ops.settings.superadmin_id.
create or replace function public.is_superadmin(_uid uuid default auth.uid())
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select _uid is not null
     and exists (select 1 from ops.settings s where s.superadmin_id = _uid)
     and public.has_role('admin', _uid);
$$;

-- ---------------------------------------------------------------------------
-- Task types: the hand-off contracts
-- ---------------------------------------------------------------------------
create table if not exists ops.task_types (
  key           text primary key check (key ~ '^[a-z][a-z0-9-]{1,29}\.[a-z][a-z0-9-]{1,29}$'),
  department    text not null references ops.departments (key),
  -- The one agent that may work on it. Outward types have none: only the superadmin carries them out.
  agent         text references ops.agents (key),
  outward       boolean not null default false,
  -- Types a finished task of this type may create. Anything else is refused.
  handoffs      text[] not null default '{}',
  -- For outward types: the type the superadmin's "Send back" creates, with the note.
  revise_type   text references ops.task_types (key),
  -- Memory scopes this type reads and writes: 'team', 'dept:<key>', 'agent:<key>', or 'learner:@user' (the task's user).
  memory_read   text[] not null default '{}',
  memory_write  text[] not null default '{}',
  max_attempts  smallint not null default 3 check (max_attempts between 1 and 10),
  lease_seconds integer not null default 600 check (lease_seconds between 30 and 7200),
  description   text not null check (char_length(description) between 5 and 300),
  check ((agent is null) = outward),
  check (revise_type is null or outward)
);

insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds, description) values
  ('intake.help',   'executive',       'dispatcher',   false, '{support.reply}',               '{}',                          '{}', 3, 300,
   'A new help ticket: the Dispatcher screens it and picks its category.'),
  ('support.reply', 'student-success', 'support-desk', false, '{quality.check}',               '{team,dept:student-success}', '{}', 3, 600,
   'The Help desk drafts a reply from the help notes.'),
  ('quality.check', 'executive',       'quality-gate', false, '{support.send,support.reply}',  '{team}',                      '{}', 3, 600,
   'The Quality gate checks the draft; it goes to the superadmin, or back to the Help desk once.'),
  ('support.send',  'student-success', null,           true,  '{}',                            '{}',                          '{}', 1, 600,
   'A help reply waiting for the superadmin. Approving saves it on the ticket and emails the person.')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      memory_read = excluded.memory_read, memory_write = excluded.memory_write, max_attempts = excluded.max_attempts,
      lease_seconds = excluded.lease_seconds, description = excluded.description;
update ops.task_types set revise_type = 'support.reply' where key = 'support.send';

-- ---------------------------------------------------------------------------
-- Tasks and their only allowed moves
-- ---------------------------------------------------------------------------
create table if not exists ops.tasks (
  id           bigint generated always as identity primary key,
  type         text not null references ops.task_types (key),
  state        text not null check (state in ('queued', 'running', 'done', 'failed', 'cancelled',
                                                'awaiting_owner', 'approved', 'rejected', 'sent_back')),
  input        jsonb not null check (jsonb_typeof(input) = 'object' and pg_column_size(input) <= 32768),
  output       jsonb check (output is null or (jsonb_typeof(output) = 'object' and pg_column_size(output) <= 32768)),
  parent_id    bigint references ops.tasks (id) on delete set null,
  root_id      bigint,
  -- One task per key: a repeated hand-off returns the first one.
  idem_key     text not null unique check (char_length(idem_key) between 3 and 200),
  attempts     smallint not null default 0 check (attempts >= 0),
  lease_until  timestamptz,
  error        text check (char_length(error) <= 500),
  decided_by   uuid,
  decided_at   timestamptz,
  owner_note   text check (char_length(owner_note) <= 1000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists tasks_queue_idx on ops.tasks (type, state, id);
create index if not exists tasks_state_idx on ops.tasks (state, updated_at);
create index if not exists tasks_root_idx on ops.tasks (root_id);

create table if not exists ops.task_moves (
  from_state text not null,
  to_state   text not null,
  primary key (from_state, to_state)
);
insert into ops.task_moves (from_state, to_state) values
  ('queued', 'running'), ('queued', 'cancelled'),
  ('running', 'queued'), ('running', 'done'), ('running', 'failed'), ('running', 'cancelled'),
  ('failed', 'queued'),
  ('awaiting_owner', 'approved'), ('awaiting_owner', 'rejected'), ('awaiting_owner', 'sent_back')
on conflict do nothing;

create table if not exists ops.task_events (
  id         bigint generated always as identity primary key,
  task_id    bigint references ops.tasks (id) on delete set null,
  kind       text not null check (kind in ('created', 'moved', 'memory', 'memory_deleted')),
  from_state text,
  to_state   text,
  -- 'agent:<key>', 'owner', or 'user'.
  actor      text not null check (char_length(actor) between 3 and 60),
  detail     jsonb not null default '{}'::jsonb,
  at         timestamptz not null default now()
);
create index if not exists task_events_task_idx on ops.task_events (task_id, id);

-- Append-only: the history can't be changed.
create or replace function ops.task_events_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'task events are append-only' using errcode = '42501';
end$$;
drop trigger if exists task_events_append_only on ops.task_events;
create trigger task_events_append_only before update or delete on ops.task_events
  for each row execute function ops.task_events_append_only();

-- Who is acting, for the event log. Set per transaction by the functions below.
create or replace function ops.actor()
returns text language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('ops.actor', true), ''), 'system');
$$;

create or replace function ops.tasks_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  _t ops.task_types;
  _parent ops.tasks;
begin
  select * into _t from ops.task_types where key = new.type;
  if tg_op = 'INSERT' then
    if new.state <> (case when _t.outward then 'awaiting_owner' else 'queued' end) then
      raise exception 'a % task must start as %', new.type, case when _t.outward then 'awaiting_owner' else 'queued' end
        using errcode = '23514';
    end if;
    if _t.outward and not (
         jsonb_typeof(new.input -> 'owner_brief') = 'object'
         and char_length(coalesce(new.input #>> '{owner_brief,title}', '')) between 3 and 120
         and char_length(coalesce(new.input #>> '{owner_brief,summary}', '')) between 3 and 600
         and coalesce(new.input #>> '{owner_brief,risk}', '') in ('low', 'medium', 'high')) then
      raise exception 'an outward task needs an owner_brief with title, summary and risk' using errcode = '23514';
    end if;
    if new.parent_id is not null then
      select * into _parent from ops.tasks where id = new.parent_id;
      new.root_id := coalesce(_parent.root_id, _parent.id);
    else
      new.root_id := new.id;
    end if;
    new.attempts := 0;
    new.decided_by := null;
    new.decided_at := null;
    return new;
  end if;

  if new.type <> old.type or new.input <> old.input or new.idem_key <> old.idem_key
     or new.parent_id is distinct from old.parent_id or new.root_id is distinct from old.root_id
     or new.created_at <> old.created_at then
    raise exception 'a task''s type, input and place in its chain never change' using errcode = '42501';
  end if;
  if new.state <> old.state then
    if not exists (select 1 from ops.task_moves m where m.from_state = old.state and m.to_state = new.state) then
      raise exception 'task % cannot move from % to %', old.id, old.state, new.state using errcode = '23514';
    end if;
    if new.state in ('approved', 'rejected', 'sent_back')
       and (new.decided_by is null or not public.is_superadmin(new.decided_by)) then
      raise exception 'only the superadmin decides outward work' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end$$;
drop trigger if exists tasks_guard on ops.tasks;
create trigger tasks_guard before insert or update on ops.tasks
  for each row execute function ops.tasks_guard();

create or replace function ops.tasks_log()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into ops.task_events (task_id, kind, to_state, actor, detail)
    values (new.id, 'created', new.state, ops.actor(), jsonb_build_object('type', new.type, 'parent', new.parent_id));
  elsif new.state <> old.state then
    insert into ops.task_events (task_id, kind, from_state, to_state, actor, detail)
    values (new.id, 'moved', old.state, new.state, ops.actor(),
            jsonb_strip_nulls(jsonb_build_object('attempt', new.attempts, 'error', new.error)));
  end if;
  return null;
end$$;
drop trigger if exists tasks_log on ops.tasks;
create trigger tasks_log after insert or update on ops.tasks
  for each row execute function ops.tasks_log();

-- Creates a task (or returns the one with the same key). Internal: callers check who may do it.
create or replace function ops.task_create(_type text, _input jsonb, _parent bigint, _idem text)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  _id bigint;
  _outward boolean;
begin
  select outward into _outward from ops.task_types where key = _type;
  if _outward is null then
    raise exception 'unknown task type %', _type using errcode = '22023';
  end if;
  insert into ops.tasks (type, state, input, parent_id, idem_key)
  values (_type, case when _outward then 'awaiting_owner' else 'queued' end, coalesce(_input, '{}'::jsonb), _parent, _idem)
  on conflict (idem_key) do nothing
  returning id into _id;
  if _id is null then
    select id into _id from ops.tasks where idem_key = _idem;
  end if;
  return _id;
end$$;

-- ---------------------------------------------------------------------------
-- Memory
-- ---------------------------------------------------------------------------
create table if not exists ops.memory (
  scope       text not null check (scope ~ '^(team|(dept|agent):[a-z][a-z0-9-]{1,39}|(course|learner|instructor):[0-9a-f-]{36})$'),
  key         text not null check (key ~ '^[a-z0-9][a-z0-9._-]{0,79}$'),
  value       jsonb not null check (pg_column_size(value) <= 4096),
  version     integer not null default 1,
  source_task bigint references ops.tasks (id) on delete set null,
  written_by  text not null check (written_by = 'owner' or written_by ~ '^agent:[a-z][a-z0-9-]{1,39}$'),
  updated_at  timestamptz not null default now(),
  primary key (scope, key)
);

-- Turns a type's scope list into real scopes for one task ('learner:@user' needs input.user_id).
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
               else p
             end as s
        from unnest(_patterns) p
    ) x;
$$;

create or replace function ops.memory_put(_scope text, _key text, _value jsonb, _task bigint, _by text)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _old jsonb;
  _version integer;
begin
  select value into _old from ops.memory where scope = _scope and key = _key for update;
  insert into ops.memory (scope, key, value, source_task, written_by)
  values (_scope, _key, _value, _task, _by)
  on conflict (scope, key) do update
    set value = excluded.value, version = ops.memory.version + 1, source_task = excluded.source_task,
        written_by = excluded.written_by, updated_at = now()
  returning version into _version;
  insert into ops.task_events (task_id, kind, actor, detail)
  values (_task, 'memory', _by, jsonb_build_object('scope', _scope, 'key', _key, 'version', _version, 'before', _old, 'after', _value));
  return _version;
end$$;

-- ---------------------------------------------------------------------------
-- Help tickets
-- ---------------------------------------------------------------------------
create table if not exists ops.tickets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  subject     text not null check (char_length(subject) between 3 and 120),
  body        text not null check (char_length(body) between 10 and 2000),
  status      text not null default 'open' check (status in ('open', 'answered', 'closed')),
  category    text check (category in ('account', 'course', 'billing', 'technical', 'instructor', 'other')),
  answer      text check (char_length(answer) <= 4000),
  answered_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists tickets_user_idx on ops.tickets (user_id, created_at desc);

-- A signed-in person asks for help: a ticket, and an intake task for the Dispatcher. 5 a day per person.
create or replace function public.help_submit(_subject text, _body text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _id uuid;
  _subject_clean text := btrim(regexp_replace(coalesce(_subject, ''), '\s+', ' ', 'g'));
  _body_clean text := btrim(coalesce(_body, ''));
begin
  if _uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if char_length(_subject_clean) not between 3 and 120 or char_length(_body_clean) not between 10 and 2000 then
    raise exception 'Write a subject of 3 to 120 characters and a message of 10 to 2,000.' using errcode = '22023';
  end if;
  if not public.check_rate_limit('help.ticket', 5, 86400) then
    raise exception 'You can send 5 help requests a day. Please try again tomorrow.' using errcode = '55000';
  end if;
  insert into ops.tickets (user_id, subject, body) values (_uid, _subject_clean, _body_clean) returning id into _id;
  perform set_config('ops.actor', 'user', true);
  perform ops.task_create('intake.help',
    jsonb_build_object('ticket_id', _id, 'user_id', _uid, 'subject', _subject_clean, 'body', _body_clean),
    null, 'ticket:' || _id);
  return _id;
end$$;

create or replace function public.help_my_tickets()
returns table (id uuid, subject text, body text, status text, answer text, answered_at timestamptz, created_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select t.id, t.subject, t.body, t.status, case when t.status = 'answered' then t.answer end, t.answered_at, t.created_at
    from ops.tickets t
   where t.user_id = auth.uid()
   order by t.created_at desc
   limit 30;
$$;

-- ---------------------------------------------------------------------------
-- Worker API (content_service only)
-- ---------------------------------------------------------------------------

-- Takes up to _limit queued tasks of the agent's types, oldest first. Claims that ran out go back to the
-- queue (or fail when no attempts are left). Two runners never get the same task.
create or replace function ops.task_claim(_agent text, _limit integer default 5)
returns table (id bigint, type text, input jsonb, attempts smallint, parent_id bigint, root_id bigint)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform set_config('ops.actor', 'agent:' || _agent, true);
  update ops.tasks t
     set state = case when t.attempts >= y.max_attempts then 'failed' else 'queued' end,
         lease_until = null,
         error = 'the claim ran out before the agent finished'
    from ops.task_types y
   where y.key = t.type and y.agent = _agent and t.state = 'running' and t.lease_until < now();
  return query
    with picked as (
      select t.id
        from ops.tasks t join ops.task_types y on y.key = t.type
       where y.agent = _agent and t.state = 'queued'
       order by t.id
       limit greatest(1, least(coalesce(_limit, 5), 50))
         for update of t skip locked
    )
    update ops.tasks t
       set state = 'running', attempts = t.attempts + 1,
           lease_until = now() + make_interval(secs => (select y.lease_seconds from ops.task_types y where y.key = t.type))
      from picked
     where t.id = picked.id
    returning t.id, t.type, t.input, t.attempts, t.parent_id, t.root_id;
end$$;

-- What the agent may know for one task: its chain (root first) and the memory its type reads.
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
       where m.scope = any (ops.resolve_scopes(_y.memory_read, _t.input))), '[]'::jsonb));
end$$;

-- Finishes a running task: saves its output, creates its hand-offs and memory writes in the same
-- transaction. Refuses hand-offs to types this type doesn't list and memory scopes it may not write.
-- _handoffs: [{"type": "...", "input": {...}, "key": "optional"}]; _memory: [{"scope", "key", "value"}].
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
  return _ids;
end$$;

-- A failed attempt: back to the queue while attempts are left, otherwise failed (shows in the inbox).
create or replace function ops.task_fail(_task bigint, _error text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _max smallint;
  _agent text;
  _state text;
begin
  select * into _t from ops.tasks where id = _task for update;
  if _t.id is null or _t.state <> 'running' then
    return null;
  end if;
  select max_attempts, agent into _max, _agent from ops.task_types where key = _t.type;
  perform set_config('ops.actor', 'agent:' || _agent, true);
  _state := case when _t.attempts >= _max then 'failed' else 'queued' end;
  update ops.tasks set state = _state, lease_until = null, error = left(coalesce(_error, 'failed'), 500) where id = _task;
  return _state;
end$$;

-- How many tasks wait for each agent that is on (so the workflow starts a model only when needed).
create or replace function ops.tasks_pending()
returns table (agent text, queued integer)
language sql stable security definer
set search_path = ''
as $$
  select a.key, count(t.id)::int
    from ops.agents a
    join ops.task_types y on y.agent = a.key
    left join ops.tasks t on t.type = y.key and (t.state = 'queued' or (t.state = 'running' and t.lease_until < now()))
   where a.built and a.enabled and a.stopped_at is null
   group by a.key
   order by a.key;
$$;

-- The Auditor: checks the rules held, stores the result for the inbox, returns the number of problems.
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
                               where not exists (select 1 from ops.task_events e where e.task_id = t.id))
  ) into _r;
  _n := (_r ->> 'outward_without_owner')::int + (_r ->> 'stuck_running')::int + (_r ->> 'stuck_queued')::int
      + (_r ->> 'memory_untraced')::int + (_r ->> 'tasks_without_history')::int;
  update ops.settings set last_audit = _r || jsonb_build_object('problems', _n), last_audit_at = now();
  return _n;
end$$;

-- ---------------------------------------------------------------------------
-- The superadmin's desk
-- ---------------------------------------------------------------------------

-- Carries out an approved outward task. The only place an outward effect happens.
create or replace function ops.apply_outward(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _reply text;
  _r record;
begin
  select * into _t from ops.tasks where id = _task;
  if _t.type = 'support.send' then
    _reply := btrim(coalesce(nullif(_edited ->> 'reply', ''), _t.input ->> 'reply', ''));
    if char_length(_reply) not between 2 and 4000 then
      raise exception 'The reply must be 2 to 4,000 characters.' using errcode = '22023';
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
  raise exception 'no effect is defined for %', _t.type using errcode = '22023';
end$$;

-- approve | reject | send_back (needs a note) | retry (a failed task goes back to the queue).
create or replace function public.ops_owner_decide(_task bigint, _decision text, _note text default null,
                                                   _edited jsonb default null)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _t ops.tasks;
  _y ops.task_types;
  _note_clean text := nullif(btrim(coalesce(_note, '')), '');
  _out jsonb;
  _child bigint;
begin
  if not public.is_superadmin(_uid) then
    raise exception 'Only the superadmin can decide agent work.' using errcode = '42501';
  end if;
  if char_length(_note_clean) > 1000 then
    raise exception 'Keep the note under 1,000 characters.' using errcode = '22023';
  end if;
  select * into _t from ops.tasks where id = _task for update;
  if _t.id is null then
    raise exception 'That task no longer exists.' using errcode = 'P0002';
  end if;
  select * into _y from ops.task_types where key = _t.type;
  perform set_config('ops.actor', 'owner', true);

  if _decision = 'retry' then
    if _t.state <> 'failed' then
      raise exception 'Only a failed task can be tried again.' using errcode = '55000';
    end if;
    update ops.tasks set state = 'queued', attempts = 0, error = null, owner_note = coalesce(_note_clean, owner_note)
     where id = _task;
    perform public.write_audit('ops.task_retried', 'ops_task', _task::text, null, null, jsonb_build_object('type', _t.type));
    return 'queued';
  end if;

  if _t.state <> 'awaiting_owner' then
    raise exception 'This task is not waiting for you any more.' using errcode = '55000';
  end if;
  if _decision = 'approve' then
    _out := ops.apply_outward(_task, _edited);
    update ops.tasks set state = 'approved', output = _out, decided_by = _uid, decided_at = now(), owner_note = _note_clean
     where id = _task;
    perform public.write_audit('ops.task_approved', 'ops_task', _task::text, null, _out, jsonb_build_object('type', _t.type));
    return 'approved';
  elsif _decision = 'reject' then
    update ops.tasks set state = 'rejected', decided_by = _uid, decided_at = now(), owner_note = _note_clean where id = _task;
    perform public.write_audit('ops.task_rejected', 'ops_task', _task::text, null, null, jsonb_build_object('type', _t.type));
    return 'rejected';
  elsif _decision = 'send_back' then
    if _note_clean is null or _y.revise_type is null then
      raise exception 'Write a note for the agent when you send work back.' using errcode = '22023';
    end if;
    update ops.tasks set state = 'sent_back', decided_by = _uid, decided_at = now(), owner_note = _note_clean where id = _task;
    _child := ops.task_create(_y.revise_type,
      (_t.input - 'owner_brief' - 'reply' - 'findings')
        || jsonb_build_object('owner_note', _note_clean, 'previous_reply', _t.input ->> 'reply', 'round', 1),
      _task, _task || ':sent-back');
    perform public.write_audit('ops.task_sent_back', 'ops_task', _task::text, null, null,
      jsonb_build_object('type', _t.type, 'new_task', _child));
    return 'sent_back';
  end if;
  raise exception 'Unknown decision.' using errcode = '22023';
end$$;

create or replace function public.ops_superadmin()
returns table (user_id uuid, email text, full_name text, is_me boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, p.email::text, p.full_name, p.id = auth.uid()
      from ops.settings s join public.profiles p on p.id = s.superadmin_id;
end$$;

-- The first admin to ask becomes the superadmin while there is none.
create or replace function public.ops_admin_claim_superadmin()
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _current uuid;
begin
  if not public.has_role('admin', _uid) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select superadmin_id into _current from ops.settings for update;
  if _current is not null and public.has_role('admin', _current) then
    raise exception 'There is a superadmin already. Only they can hand it on.' using errcode = '55000';
  end if;
  update ops.settings set superadmin_id = _uid, updated_by = _uid, updated_at = now();
  perform public.write_audit('ops.superadmin_set', 'ops_settings', 'superadmin',
    jsonb_build_object('superadmin_id', _current), jsonb_build_object('superadmin_id', _uid));
end$$;

-- The superadmin hands the role to another admin.
create or replace function public.ops_owner_hand_superadmin(_to uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
begin
  if not public.is_superadmin(_uid) then
    raise exception 'Only the superadmin can hand it on.' using errcode = '42501';
  end if;
  if _to is null or not public.has_role('admin', _to) then
    raise exception 'The new superadmin must be an admin.' using errcode = '22023';
  end if;
  update ops.settings set superadmin_id = _to, updated_by = _uid, updated_at = now();
  perform public.write_audit('ops.superadmin_set', 'ops_settings', 'superadmin',
    jsonb_build_object('superadmin_id', _uid), jsonb_build_object('superadmin_id', _to));
end$$;

-- Tasks for Admin > Approvals: 'waiting' (for the owner), 'failed', 'open' (queued or running), 'recent'.
create or replace function public.ops_admin_tasks(_view text default 'waiting', _limit integer default 50)
returns table (id bigint, type text, state text, department text, agent text, outward boolean, input jsonb,
               output jsonb, attempts smallint, error text, owner_note text, parent_id bigint, root_id bigint,
               decided_at timestamptz, created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select t.id, t.type, t.state, y.department, y.agent, y.outward, t.input, t.output, t.attempts, t.error, t.owner_note,
           t.parent_id, t.root_id, t.decided_at, t.created_at, t.updated_at
      from ops.tasks t join ops.task_types y on y.key = t.type
     where case coalesce(_view, 'waiting')
             when 'waiting' then t.state = 'awaiting_owner'
             when 'failed' then t.state = 'failed'
             when 'open' then t.state in ('queued', 'running')
             else true
           end
     order by case when coalesce(_view, 'waiting') in ('waiting', 'open') then t.id end asc,
              t.updated_at desc
     limit greatest(1, least(coalesce(_limit, 50), 200));
end$$;

-- One task's history (events), for the case file on Admin > Approvals.
create or replace function public.ops_admin_task_events(_root bigint)
returns table (id bigint, task_id bigint, kind text, from_state text, to_state text, actor text, at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select e.id, e.task_id, e.kind, e.from_state, e.to_state, e.actor, e.at
      from ops.task_events e join ops.tasks t on t.id = e.task_id
     where t.root_id = _root
     order by e.id
     limit 200;
end$$;

create or replace function public.ops_admin_memory()
returns table (scope text, key text, value jsonb, version integer, written_by text, source_task bigint, updated_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Per-learner memory stays out of this list: it is for the agents working on that learner.
  return query
    select m.scope, m.key, m.value, m.version, m.written_by, m.source_task, m.updated_at
      from ops.memory m
     where m.scope !~ '^(learner|instructor):'
     order by m.scope, m.key
     limit 500;
end$$;

-- The superadmin writes a memory note (help notes live in dept:student-success). Text only, at most 2,000 characters.
create or replace function public.ops_owner_save_memory(_scope text, _key text, _text text)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _clean text := btrim(coalesce(_text, ''));
  _v integer;
begin
  if not public.is_superadmin() then
    raise exception 'Only the superadmin can change memory.' using errcode = '42501';
  end if;
  if _scope is null or _scope !~ '^(team|(dept|agent):[a-z][a-z0-9-]{1,39})$' then
    raise exception 'Pick the team, a department or an agent.' using errcode = '22023';
  end if;
  if _key is null or _key !~ '^[a-z0-9][a-z0-9._-]{0,79}$' then
    raise exception 'Use lower-case letters, digits, dots and dashes for the name (up to 80).' using errcode = '22023';
  end if;
  if char_length(_clean) not between 3 and 2000 then
    raise exception 'Write 3 to 2,000 characters.' using errcode = '22023';
  end if;
  _v := ops.memory_put(_scope, _key, jsonb_build_object('text', _clean), null, 'owner');
  perform public.write_audit('ops.memory_saved', 'ops_memory', _scope || '/' || _key, null,
    jsonb_build_object('version', _v));
  return _v;
end$$;

create or replace function public.ops_owner_delete_memory(_scope text, _key text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _old jsonb;
begin
  if not public.is_superadmin() then
    raise exception 'Only the superadmin can change memory.' using errcode = '42501';
  end if;
  delete from ops.memory where scope = _scope and key = _key returning value into _old;
  if _old is null then
    return;
  end if;
  insert into ops.task_events (kind, actor, detail)
  values ('memory_deleted', 'owner', jsonb_build_object('scope', _scope, 'key', _key, 'before', _old));
  perform public.write_audit('ops.memory_deleted', 'ops_memory', _scope || '/' || _key, null, null);
end$$;

create or replace function public.ops_admin_departments()
returns table (key text, name text, mission text, agents integer, built integer, open_tasks integer, waiting integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select d.key, d.name, d.mission,
           (select count(*)::int from ops.agents a where a.department = d.key),
           (select count(*)::int from ops.agents a where a.department = d.key and a.built),
           (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
             where y.department = d.key and t.state in ('queued', 'running')),
           (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
             where y.department = d.key and t.state = 'awaiting_owner')
      from ops.departments d
     order by d.position;
end$$;

create or replace function public.ops_admin_audit()
returns table (last_audit jsonb, last_audit_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select s.last_audit, s.last_audit_at from ops.settings s;
end$$;

-- The team with departments and routes. A new name, because S1's ops_admin_team keeps its shape (S1 re-runs it).
create or replace function public.ops_admin_agents()
returns table (key text, name text, squad text, department text, route text, job text, built boolean, enabled boolean,
               stopped_at timestamptz, consecutive_failures smallint, last_run_at timestamptz, last_ok_at timestamptz,
               last_error text, runs_7d integer, failed_7d integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select a.key, a.name, a.squad, a.department, a.route, a.job, a.built, a.enabled, a.stopped_at, a.consecutive_failures,
           a.last_run_at, a.last_ok_at, a.last_error,
           (select count(*)::int from ops.agent_runs r where r.agent_key = a.key and r.started_at > now() - interval '7 days'),
           (select count(*)::int from ops.agent_runs r where r.agent_key = a.key and r.started_at > now() - interval '7 days'
                                                          and r.ok is false)
      from ops.agents a
     order by a.position, a.key;
end$$;

-- ---------------------------------------------------------------------------
-- Inbox: same as S4, plus agent work for the superadmin, failed tasks and the Auditor's findings.
-- ---------------------------------------------------------------------------
create or replace function ops.inbox_items()
returns table (key text, kind text, label text, count integer, oldest_at timestamptz, href text)
language sql stable security definer
set search_path = ''
as $$
  select * from (
    select 'agent-approvals', 'approve', 'Agent work waiting for your approval', count(*)::int, min(t.created_at), '/admin/approvals'
      from ops.tasks t where t.state = 'awaiting_owner'
    union all
    select 'plan-review', 'approve', 'Weekly content plan to approve', count(*)::int, min(p.created_at), '/admin/plan'
      from ops.plans p
     where p.status = 'review' and p.week_start + 6 >= (now() at time zone 'Asia/Kolkata')::date
    union all
    select 'brand-review', 'approve', 'LinkedIn and Instagram posts to approve', count(*)::int, min(p.created_at), '/admin/content/brand'
      from content.brand_posts p where p.status = 'review' and p.scheduled_for > now()
    union all
    select 'video-review', 'approve', 'News videos to approve (Reels and Shorts)', count(*)::int, min(v.updated_at), '/admin/content/videos'
      from content.videos v where v.status = 'review'
    union all
    select 'tutor-review', 'approve', 'Tutor answers to check before learners see them', count(*)::int, min(q.created_at), '/admin/learning'
      from learn.questions q where q.status = 'review'
    union all
    select 'course-drafts', 'approve', 'Lesson and quiz drafts to review', count(*)::int, min(d.updated_at), '/admin/learning'
      from learn.drafts d where d.status = 'review'
    union all
    select 'payouts', 'approve', 'Affiliate payout requests', count(*)::int, min(p.requested_at), '/admin/referrals'
      from public.payouts p where p.status = 'requested'
    union all
    select 'grading', 'todo', 'Assignments waiting for a grade', count(*)::int, min(s.submitted_at), '/instructor'
      from public.assignment_submissions s where s.status = 'submitted'
    union all
    select 'superadmin-missing', 'todo', 'Nobody is the superadmin yet: agent work can''t be approved', count(*)::int, null::timestamptz, '/admin/team'
      from ops.settings s where s.superadmin_id is null and exists (select 1 from ops.tasks t where t.state = 'awaiting_owner')
    union all
    select 'tasks-failed', 'problem', 'Agent tasks that failed', count(*)::int, min(t.updated_at), '/admin/approvals'
      from ops.tasks t where t.state = 'failed' and t.updated_at > now() - interval '7 days'
    union all
    select 'audit-problems', 'problem', 'Auditor findings', coalesce((s.last_audit ->> 'problems')::int, 0), s.last_audit_at, '/admin/team'
      from ops.settings s
    union all
    select 'posts-failed', 'problem', 'Posts that failed to go out', count(*)::int, min(p.updated_at), '/admin/content/brand'
      from content.brand_posts p where p.status = 'failed'
    union all
    select 'videos-failed', 'problem', 'Videos that failed to make or post', count(*)::int, min(v.updated_at), '/admin/content/videos'
      from content.videos v where v.status = 'failed'
    union all
    select 'youtube-failed', 'problem', 'YouTube uploads that failed', count(*)::int, min(y.updated_at), '/admin/content/videos'
      from content.video_youtube y where y.status = 'failed'
    union all
    select 'drafts-failed', 'problem', 'Lesson drafts the assistant could not write', count(*)::int, min(d.updated_at), '/admin/learning'
      from learn.drafts d where d.status = 'failed' and d.updated_at > now() - interval '7 days'
    union all
    select 'channel-errors', 'problem', 'Channels reporting an error', count(*)::int, null::timestamptz, '/admin/content'
      from (
        select c.platform from content.brand_channels c where c.enabled and c.last_error is not null
        union all select 'instagram-video' from content.video_settings s where s.instagram_enabled and s.last_error is not null
        union all select 'youtube' from content.video_settings s where s.youtube_enabled and s.youtube_last_error is not null
      ) e
    union all
    select 'tokens-ending', 'problem', 'Channel sign-ins ending within 7 days', count(*)::int, null::timestamptz, '/admin/content/brand'
      from content.brand_channels c
     where c.enabled and c.token_expires_on is not null
       and c.token_expires_on <= ((now() at time zone 'Asia/Kolkata')::date + 7)
    union all
    select 'agents-stopped', 'problem', 'Agents that stopped after failing', count(*)::int, min(a.stopped_at), '/admin/team'
      from ops.agents a where a.stopped_at is not null
  ) i (key, kind, label, count, oldest_at, href)
  where i.count > 0
  order by case i.kind when 'approve' then 1 when 'todo' then 2 else 3 end, i.key;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table ops.departments enable row level security;
alter table ops.task_types enable row level security;
alter table ops.tasks enable row level security;
alter table ops.task_moves enable row level security;
alter table ops.task_events enable row level security;
alter table ops.memory enable row level security;
alter table ops.tickets enable row level security;
revoke all on ops.departments, ops.task_types, ops.tasks, ops.task_moves, ops.task_events, ops.memory, ops.tickets
  from public, anon, authenticated;

revoke execute on all functions in schema ops from public, anon, authenticated;
grant execute on function
  ops.task_claim(text, integer),
  ops.task_context(bigint),
  ops.task_finish(bigint, jsonb, jsonb, jsonb),
  ops.task_fail(bigint, text),
  ops.tasks_pending(),
  ops.audit_run()
  to content_service;

revoke execute on function
  public.is_superadmin(uuid),
  public.help_submit(text, text),
  public.help_my_tickets(),
  public.ops_owner_decide(bigint, text, text, jsonb),
  public.ops_superadmin(),
  public.ops_admin_claim_superadmin(),
  public.ops_owner_hand_superadmin(uuid),
  public.ops_admin_tasks(text, integer),
  public.ops_admin_task_events(bigint),
  public.ops_admin_memory(),
  public.ops_owner_save_memory(text, text, text),
  public.ops_owner_delete_memory(text, text),
  public.ops_admin_departments(),
  public.ops_admin_audit(),
  public.ops_admin_agents()
  from public, anon;
grant execute on function
  public.is_superadmin(uuid),
  public.help_submit(text, text),
  public.help_my_tickets(),
  public.ops_owner_decide(bigint, text, text, jsonb),
  public.ops_superadmin(),
  public.ops_admin_claim_superadmin(),
  public.ops_owner_hand_superadmin(uuid),
  public.ops_admin_tasks(text, integer),
  public.ops_admin_task_events(bigint),
  public.ops_admin_memory(),
  public.ops_owner_save_memory(text, text, text),
  public.ops_owner_delete_memory(text, text),
  public.ops_admin_departments(),
  public.ops_admin_audit(),
  public.ops_admin_agents()
  to authenticated;
