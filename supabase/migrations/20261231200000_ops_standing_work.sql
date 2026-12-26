-- Standing daily work for the agent team (Rishi, 2026-12-26: "some agents can function on a daily basis, like marketing:
-- someone can collect news or summarise AI papers, add a section on the website for that; even with no students, other
-- agents can have some task every day; when student work is available, prioritise it; their report should come to me in
-- the morning report"). docs/automation/agents-24x7.md, section "Standing work".
--
-- 1. Learners' work first: an agent claims its standing tasks (input.standing) only after everything else it has queued.
-- 2. Marketing every day: LinkedIn and Instagram post drafts are switched back on, news write-ups go from 3 to 12 a day, three AI papers a day are explained, and once a day the
--    new write-ups wait on the approval desk as one "site.publish" item. Approving it shows them on the site's /news
--    page (news and "AI papers explained"); nothing reaches the site without that yes.
-- 3. Academics every day: Mira drafts a refresh of one lesson per published course (up to 5), for the Course builder.
-- 4. Student success every day: Sam drafts three new help notes from the course catalogue; approving saves them as the
--    owner's help notes.
-- The clock: standing work does not start the fast lane (same as 20261226700000 otherwise).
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
  -- The Orchestrator's day: night top-up 03:30 IST, day plan and morning report 06:00 IST (each once a day).
  begin
    perform ops.day_runs_if_due();
  exception when others then
    -- Never stops the tick; the run (if one started) has the error.
    null;
  end;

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
  -- Standing work (input.standing) never starts the fast lane: it waits for the agent job like other daily work.
  _waiting := exists (select 1 from ops.tasks t join ops.task_types y on y.key = t.type
                        join ops.agents a on a.key = y.agent
                       where (t.state = 'queued' or (t.state = 'running' and t.lease_until < now()))
                         and not (y.leaves and ops.stopped()) and not (t.input ? 'standing')
                         and a.built and a.enabled and a.stopped_at is null
                         and y.agent in ('dispatcher', 'trust-safety', 'support-desk', 'quality-gate'))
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

-- 5. The morning report: what each agent finished (items, standing tasks) and the standing work queued for the day.
-- Safe to run twice.

-- 1. Learners' work first.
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
         -- The stop switch: work that leaves the academy waits while it is on.
         and not (y.leaves and ops.stopped())
       -- Learners' and instructors' work first; the day's standing work (input.standing) after it.
       order by (t.input ->> 'standing') is not null, t.id
       limit greatest(1, least(coalesce(_limit, 5), 50))
         for update of t skip locked
    )
    , claimed as (
    update ops.tasks t
       set state = 'running', attempts = t.attempts + 1,
           lease_until = now() + make_interval(secs => (select y.lease_seconds from ops.task_types y where y.key = t.type))
      from picked
     where t.id = picked.id
    returning t.id, t.type, t.input, t.attempts, t.parent_id, t.root_id
    )
    select c.id, c.type, c.input, c.attempts, c.parent_id, c.root_id
      from claimed c
     order by (c.input ->> 'standing') is not null, c.id;
end$$;


-- 2. News and papers on the site.
alter table content.stories add column if not exists site_published_at timestamptz;
alter table content.stories add column if not exists site_task bigint references ops.tasks (id) on delete set null;
create index if not exists stories_site_idx on content.stories (site_published_at desc) where site_published_at is not null;

update content.settings set stories_per_day = 12, updated_at = now() where id and stories_per_day < 12;
update content.research_settings set enabled = true, per_day = 3, updated_at = now() where id and (not enabled or per_day < 3);
-- Digital marketing (Rishi, 2026-12-26: "marketing, sales, branding, digital marketing teams should be active now"): Zoya
-- drafts LinkedIn and Instagram posts for their posting days again. Each post waits on the approval desk, and an approved
-- post is only published once the network's keys are set; until then it waits, and you can post it yourself.
update content.brand_channels set enabled = true, updated_at = now() where not enabled;

insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds, description, effect) values
  ('site.publish', 'marketing', null, true, '{}', '{}', '{}', 1, 600,
   'The day''s AI news and paper write-ups for the site''s news page. Approving shows them on /news; rejecting keeps them off.',
   'effect_site_publish')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      max_attempts = excluded.max_attempts, lease_seconds = excluded.lease_seconds, description = excluded.description,
      effect = excluded.effect;

-- Approving shows the listed stories on the site (each once); an edited input can only drop stories, never add one.
create or replace function ops.effect_site_publish(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _ids uuid[];
  _n integer;
begin
  select * into _t from ops.tasks where id = _task;
  select coalesce(array_agg((i ->> 'id')::uuid), '{}') into _ids
    from jsonb_array_elements(coalesce(_t.input -> 'items', '[]')) i
   where (i ->> 'id') ~ '^[0-9a-f-]{36}$'
     and (_edited is null or jsonb_typeof(_edited -> 'items') <> 'array'
          or exists (select 1 from jsonb_array_elements(_edited -> 'items') e where e ->> 'id' = i ->> 'id'));
  update content.stories s set site_published_at = now(), site_task = _task, updated_at = now()
   where s.id = any (_ids) and s.site_published_at is null and s.summary is not null;
  get diagnostics _n = row_count;
  return jsonb_build_object('published', _n);
end$$;

-- Once a day from 09:00 IST: the new write-ups (news and papers) as one item on the approval desk.
create or replace function ops.scan_site_digest()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _ist timestamp := now() at time zone 'Asia/Kolkata';
  _key text := 'site-digest:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
  _items jsonb;
  _news integer;
  _papers integer;
begin
  if extract(hour from _ist) < 9 or exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'kind', x.kind, 'title', left(x.title, 200), 'summary', left(x.summary, 1500),
           'source', x.src) order by x.kind, x.score desc), '[]'::jsonb)
    into _items
    from (select s.id, case when s.origin = 'research' then 'paper' else 'news' end as kind, s.title, s.summary,
                 s.source_urls[1] as src, s.score
            from content.stories s
           where s.status = 'picked' and s.summary is not null and s.site_published_at is null
             and s.summarised_at > now() - interval '7 days'
             and not exists (select 1 from ops.tasks t
                              where t.type = 'site.publish' and t.state = 'awaiting_owner'
                                and t.input -> 'items' @> jsonb_build_array(jsonb_build_object('id', s.id)))
           order by s.summarised_at desc
           limit 20) x;
  if jsonb_array_length(_items) = 0 then
    return 0;
  end if;
  select count(*) filter (where i ->> 'kind' = 'news'), count(*) filter (where i ->> 'kind' = 'paper')
    into _news, _papers from jsonb_array_elements(_items) i;
  perform ops.task_create('site.publish', jsonb_build_object(
    'owner_brief', jsonb_build_object(
      'title', left(format('AI news for the site, %s: %s stories, %s papers', to_char(_ist, 'FMDD Mon'), _news, _papers), 120),
      'summary', left(format('Zoya and Dev wrote up %s news stories and explained %s AI papers. Approving shows them on the site''s news page (/news); nothing else is sent or posted.', _news, _papers), 600),
      'risk', 'low'),
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object('label', left(case when g.kind = 'paper' then 'AI papers explained' else 'AI news' end, 80),
                                          'text', left(g.txt, 3000)) order by g.kind)
        from (select i ->> 'kind' as kind,
                     string_agg(format('- %s: %s (%s)', i ->> 'title', left(i ->> 'summary', 300), coalesce(i ->> 'source', 'no link')),
                                E'\n') as txt
                from jsonb_array_elements(_items) i group by 1) g), '[]'::jsonb),
    'items', _items), null, _key);
  return 1;
end$$;

insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('site-digest', 'writer', 'scan_site_digest', 60,
   'Once a day from 09:00 IST: the new AI news and paper write-ups, as one item for the site''s news page.')
on conflict (key) do update
  set agent = excluded.agent, fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;

-- What the site's news page shows: write-ups the superadmin approved for the site, newest first.
create or replace function public.site_feed(_kind text default null, _limit integer default 30, _before timestamptz default null)
returns table (id uuid, kind text, headline text, summary text, source_urls text[], published_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select s.id, case when s.origin = 'research' then 'paper' else 'news' end, s.title, s.summary,
         coalesce((select array_agg(u) from unnest(s.source_urls[1:3]) u where u ~ '^https://[^\s<>"]+$'), '{}'),
         s.site_published_at
    from content.stories s
   where s.site_published_at is not null and s.summary is not null
     and (_kind is null or (case when s.origin = 'research' then 'paper' else 'news' end) = _kind)
     and (_before is null or s.site_published_at < _before)
   order by s.site_published_at desc, s.id
   limit greatest(1, least(coalesce(_limit, 30), 50));
$$;
revoke execute on function public.site_feed(text, integer, timestamptz) from public;
grant execute on function public.site_feed(text, integer, timestamptz) to anon, authenticated;

-- 3. Mira's lesson refresh: one lesson per published course (not [TEST] courses), the one whose text changed longest ago
-- and had no draft in 30 days. Drafts go to the Course builder as before; nothing changes until someone accepts one.
create or replace function learn.draft_refresh(_n integer default 5)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _made integer;
begin
  if coalesce(_n, 0) <= 0 or not ops.agent_on('course-assistant') or ops.stopped() then
    return 0;
  end if;
  with pick as (
    select distinct on (l.course_id) l.course_id, l.id as lesson_id
      from public.lessons l
      join public.courses c on c.id = l.course_id
      join public.lesson_content lc on lc.lesson_id = l.id
     where c.status = 'published' and not ops.is_test_course(c.title, c.slug)
       and l.kind <> 'quiz' and char_length(btrim(coalesce(lc.body_md, ''))) >= 200
       and not exists (select 1 from learn.drafts d where d.lesson_id = l.id and d.kind = 'notes'
                        and (d.status in ('queued', 'writing', 'review') or d.created_at > now() - interval '30 days'))
       -- One refresh per course per IST day.
       and not exists (select 1 from learn.drafts d where d.course_id = l.course_id and d.brief like 'Daily refresh:%'
                        and (d.created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date)
     order by l.course_id, lc.updated_at nulls first, l.position
  ), chosen as (
    select p.* from pick p join public.courses c on c.id = p.course_id
     order by c.published_at nulls last, c.id
     limit least(_n, 20)
  ), ins as (
    insert into learn.drafts (course_id, lesson_id, kind, brief, requested_by)
    select ch.course_id, ch.lesson_id, 'notes',
           'Daily refresh: keep every fact and the lesson''s scope; make it clearer, add one worked example if missing, and end with a 3-point summary.',
           null
      from chosen ch
    on conflict (lesson_id, kind) where status in ('queued', 'writing', 'review') do nothing
    returning 1
  )
  select count(*)::int into _made from ins;
  return _made;
end$$;

-- 4. Sam's help notes: three new notes a day from the catalogue, never one that is already there.
insert into ops.llm_jobs (tag, team) values ('help-notes', 'other') on conflict (tag) do nothing;

insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds, description, effect) values
  ('support.notes', 'student-success', 'support-desk', false, '{help.notes}', '{dept:student-success,team}', '{}', 3, 600,
   'Standing work: the Help desk drafts new help notes (questions learners are likely to ask, answered from the course catalogue).',
   null),
  ('help.notes', 'student-success', null, true, '{}', '{}', '{}', 1, 600,
   'New help notes drafted by the Help desk. Approving saves them as your help notes, which the Help desk answers from.',
   'effect_help_notes_save')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      memory_read = excluded.memory_read, memory_write = excluded.memory_write, max_attempts = excluded.max_attempts,
      lease_seconds = excluded.lease_seconds, description = excluded.description, effect = excluded.effect;

create or replace function ops.help_notes_queue()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _day text := to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
begin
  if not ops.agent_on('support-desk') or ops.stopped()
     or ops.llm_left('help-notes') < 2
     or exists (select 1 from ops.tasks t where t.type = 'help.notes' and t.state = 'awaiting_owner') then
    return 0;
  end if;
  return ops.acad_new_task('support.notes', jsonb_build_object(
    'standing', true, 'count', 3,
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('title', left(c.title, 120), 'slug', c.slug, 'level', c.level::text,
                                          'subtitle', left(coalesce(c.subtitle, ''), 200),
                                          'about', left(coalesce(c.description, ''), 600),
                                          'free', c.price_paise = 0) order by c.published_at nulls last)
        from public.courses c where c.status = 'published' and not ops.is_test_course(c.title, c.slug)), '[]'::jsonb),
    'existing', coalesce((select jsonb_agg(m.key order by m.key) from ops.memory m where m.scope = 'dept:student-success'), '[]'::jsonb)),
    'help-notes:' || _day);
end$$;

-- Names and rules on the approval desk. Both ask, always; the site's news is public, so its draft may show on the phone.
do $$
begin
  perform set_config('ops.policy_migration', 'on', true);
  insert into ops.action_policy (position, action, label, level, ceiling, critical, on_phone, reminders) values
    (52, 'site.publish', 'AI news and paper write-ups for the site', 'ask', 'ask', false, true,  'daily'),
    (53, 'help.notes',   'New help notes for the Help desk',         'ask', 'ask', false, false, 'daily')
  on conflict (action) do nothing;
  perform set_config('ops.policy_migration', '', true);
end$$;

-- Approving saves each note as the owner's help note (scope dept:student-success), keys starting "faq.".
create or replace function ops.effect_help_notes_save(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _n record;
  _saved integer := 0;
begin
  select * into _t from ops.tasks where id = _task;
  for _n in
    select left(btrim(n ->> 'key'), 76) as key, left(btrim(n ->> 'question'), 300) as q, left(btrim(n ->> 'answer'), 1500) as a
      from jsonb_array_elements(coalesce(_t.input -> 'notes', '[]')) n
     where coalesce(n ->> 'key', '') ~ '^[a-z0-9][a-z0-9-]{1,70}$'
       and char_length(btrim(coalesce(n ->> 'answer', ''))) >= 20
       and (_edited is null or jsonb_typeof(_edited -> 'notes') <> 'array'
            or exists (select 1 from jsonb_array_elements(_edited -> 'notes') e where e ->> 'key' = n ->> 'key'))
  loop
    perform ops.memory_put('dept:student-success', 'faq.' || _n.key,
                           jsonb_build_object('text', format('Q: %s%sA: %s', _n.q, E'\n', _n.a)), _task, 'owner');
    _saved := _saved + 1;
  end loop;
  return jsonb_build_object('saved', _saved);
end$$;

-- The day plan, with the standing work (same as 20261226700000 otherwise).
create or replace function ops.plan_day()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _room integer := ops.learning_room();
  _rota jsonb;
  _pool jsonb;
  _refresh integer := 0;
  _notes integer := 0;
begin
  _rota := ops.rota_queue(least(1, _room), 'plan');
  _room := _room - jsonb_array_length(_rota);
  _pool := ops.pool_queue(least(5, greatest(0, _room - 1)), 'plan');
  _room := _room - jsonb_array_length(_pool);
  -- Standing work (docs/automation/agents-24x7.md, "Standing work"): Mira refreshes one lesson per course, and Sam
  -- drafts new help notes. Both wait behind learners' own work in the queue, and both end on the approval desk.
  _refresh := learn.draft_refresh(least(5, greatest(0, _room)));
  _notes := ops.help_notes_queue();
  return jsonb_build_object('reviews', _rota, 'pool', _pool, 'refresh', _refresh, 'help_notes', _notes,
                            'teams', ops.team_snapshot());
end$$;

-- 5. The morning report: what each agent finished, and the day's standing work (same as 20261226800000 otherwise).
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
                             when 'ran' then format('%s run(s)%s%s%s', x.runs,
                                                    case when x.failed > 0 then format(', %s failed', x.failed) else '' end,
                                                    case when x.items > 0 then format(', %s item(s) done', x.items) else '' end,
                                                    case when x.standing > 0 then format(', %s standing task(s)', x.standing) else '' end)
                             when 'checked' then 'checked, nothing to do'
                             when 'on-call' then 'on duty, nothing came in'
                             when 'weekly' then 'on duty, its weekly run is not due'
                             else 'did not run, though it should run every day' end),
                    E'\n' order by d.position, a.position)
    into _paused, _missed, _agents
    from ops.agents a
    join ops.departments d on d.key = a.department
    cross join lateral (
      select r.runs, r.failed, r.items, s.standing,
             case when a.stopped_at is not null then 'stopped'
                  when not a.enabled then 'off'
                  when a.waiting_on is not null then 'waits'
                  when r.runs > 0 then 'ran'
                  when exists (select 1 from ops.scanners s where s.agent = a.key and s.last_error is null
                                and s.last_run_at > now() - interval '24 hours') then 'checked'
                  when a.duty = 'on-call' then 'on-call'
                  when a.duty = 'weekly' then 'weekly'
                  else 'missed' end as state
        from (select count(*)::int as runs, count(*) filter (where ar.ok = false)::int as failed,
                     coalesce(sum(ar.items), 0)::int as items
                from ops.agent_runs ar where ar.agent_key = a.key and ar.started_at > now() - interval '24 hours') r,
             (select count(*)::int as standing from ops.tasks t join ops.task_types y on y.key = t.type
               where y.agent = a.key and t.state = 'done' and t.input ? 'standing'
                 and t.updated_at > now() - interval '24 hours') s) x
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
    case when _plan ? 'refresh' then format('Standing work: %s lesson refresh draft(s) for Mira, %s help-note batch(es) for Sam. Learners'' own work goes first.',
                     coalesce(_plan ->> 'refresh', '0'), coalesce(_plan ->> 'help_notes', '0')) end,
    (select format('AI news and papers: %s story(ies) written up in the last 24 hours, %s on the site, %s waiting for your yes.',
                   (select count(*) from content.stories s where s.summarised_at > now() - interval '24 hours'),
                   (select count(*) from content.stories s where s.site_published_at is not null),
                   (select count(*) from ops.tasks t where t.type = 'site.publish' and t.state = 'awaiting_owner'))),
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

update ops.agents set job = 'Drafts lesson notes and quiz questions when asked, and every day a refresh of one lesson per course; you accept each draft into the course.'
 where key = 'course-assistant';
update ops.agents set job = 'Drafts replies to help tickets from the help notes, day and night, and every day three new help notes for you to approve.'
 where key = 'support-desk';
update ops.agents set job = 'Summaries of up to 12 news stories a day, video scripts, posts, and the daily news page update you approve.'
 where key = 'writer';

revoke execute on all functions in schema ops from public, anon, authenticated;
revoke execute on function learn.draft_refresh(integer) from public, anon, authenticated;
