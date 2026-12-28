-- =============================================================================
-- Agent activity: how the agent team works together, on Admin > Agent activity (docs/automation/agent-activity.md).
--
-- 1. public.ops_admin_activity / public.ops_admin_traces: read-only pictures of ops.tasks and ops.task_events for admins.
--    Nothing new is recorded: every task, hand-off and try is in those tables already. They never return what a person
--    wrote or what a reply says, only who worked on what, when, and with which result.
-- 2. The Assessment designer reads the Curriculum reviewer's note on the course (memory scope course:@course).
-- 3. Exams and quizzes are only asked for once the lessons have text to write questions from.
--
-- Switches nothing on or off and sends nothing. Safe to run twice.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. What the page shows
-- ---------------------------------------------------------------------------

-- Every task since _since: who handed it over, who has it, and its times from the event log.
-- `giver`: an agent, 'person' (someone wrote in), 'owner' (sent back or started by the superadmin) or 'schedule'.
create or replace function ops.activity_tasks(_since timestamptz)
returns table (id bigint, type text, state text, agent text, outward boolean, giver text, created_at timestamptz,
               started_at timestamptz, ended_at timestamptz, last_start timestamptz, tries integer, slips integer, output jsonb)
language sql stable security definer
set search_path = ''
as $$
  select t.id, t.type, t.state, y.agent, y.outward,
         case
           when p.id is not null then case when py.outward then 'owner' else py.agent end
           when c.actor = 'user' then 'person'
           when c.actor = 'owner' then 'owner'
           when c.actor like 'agent:%' and substr(c.actor, 7) is distinct from y.agent then substr(c.actor, 7)
           else 'schedule'
         end,
         t.created_at, e.started_at, e.ended_at, e.last_start, coalesce(e.tries, 0), coalesce(e.slips, 0), t.output
    from ops.tasks t
    join ops.task_types y on y.key = t.type
    left join ops.tasks p on p.id = t.parent_id
    left join ops.task_types py on py.key = p.type
    left join lateral (select v.actor from ops.task_events v where v.task_id = t.id and v.kind = 'created' order by v.id limit 1) c on true
    left join lateral (
      select min(v.at) filter (where v.to_state = 'running') as started_at,
             max(v.at) filter (where v.to_state = 'running') as last_start,
             max(v.at) filter (where v.to_state in ('done', 'failed', 'cancelled', 'approved', 'rejected', 'sent_back')) as ended_at,
             (count(*) filter (where v.to_state = 'running'))::int as tries,
             (count(*) filter (where v.from_state = 'running' and v.to_state in ('queued', 'failed')))::int as slips
        from ops.task_events v where v.task_id = t.id and v.kind = 'moved') e on true
   where t.created_at >= _since;
$$;

-- Work that can't move by itself right now, whenever it started.
create or replace function ops.activity_stuck()
returns table (id bigint, type text, agent text, reason text, detail text, since timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select x.id, x.type, x.agent, x.reason, x.detail, x.since
    from (
      select t.id, t.type, y.agent, t.updated_at as since,
             case
               when t.state = 'failed' then 'failed'
               when t.state = 'running' then case when t.lease_until < now() then 'claim_over' end
               when a.stopped_at is not null then 'agent_stopped'
               when not a.enabled then 'agent_off'
               when a.waiting_on is not null then 'agent_waits'
               when y.leaves and ops.stopped() then 'stop_switch'
               when not (t.input ? 'standing') and t.updated_at < now() - interval '1 hour' then 'slow'
             end as reason,
             case
               when t.state = 'failed' then t.error
               when a.stopped_at is not null then a.last_error
               when a.waiting_on is not null then a.waiting_on
             end as detail
        from ops.tasks t
        join ops.task_types y on y.key = t.type
        join ops.agents a on a.key = y.agent
       where t.state in ('queued', 'running', 'failed')) x
   where x.reason is not null
   order by x.since
   limit 50;
$$;

-- One picture of the last _days days (1 to 30).
create or replace function public.ops_admin_activity(_days integer default 7)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _n integer := least(greatest(coalesce(_days, 7), 1), 30);
  _since timestamptz := now() - make_interval(days => _n);
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    with t as materialized (select * from ops.activity_tasks(_since)),
    flow as (
      select t.giver, coalesce(t.agent, 'owner') as taker, count(*)::int as n,
             (count(*) filter (where case when t.outward then t.state = 'awaiting_owner' else t.started_at is null end))::int as waiting,
             round(percentile_cont(0.5) within group (order by extract(epoch from
               case when t.outward then t.ended_at else t.started_at end - t.created_at)))::int as wait_s
        from t group by 1, 2),
    worked as (
      select t.agent, (count(*) filter (where t.state = 'done'))::int as done,
             (count(*) filter (where t.state = 'failed'))::int as failed,
             (count(*) filter (where t.state in ('queued', 'running')))::int as open,
             (count(*) filter (where t.state = 'done' and t.tries = 1))::int as first_try,
             sum(t.slips)::int as slips,
             (count(*) filter (where t.output ? 'skipped'))::int as skipped,
             round(percentile_cont(0.5) within group (order by extract(epoch from t.started_at - t.created_at)))::int as wait_s,
             round(percentile_cont(0.5) within group (order by extract(epoch from t.ended_at - t.last_start))
                     filter (where t.state = 'done'))::int as work_s
        from t where t.agent is not null group by 1),
    checked as (
      -- What the Quality gate said about each writer's drafts.
      select t.giver as agent, (count(*) filter (where t.output ->> 'passed' = 'true'))::int as passed,
             (count(*) filter (where t.output ->> 'passed' = 'false'))::int as sent_back
        from t where t.agent = 'quality-gate' and t.state = 'done' group by 1),
    decided as (
      select t.type, t.giver,
             (count(*) filter (where t.state = 'approved' and coalesce(t.output ->> 'edited', '') <> 'true'))::int as as_is,
             (count(*) filter (where t.state = 'approved' and t.output ->> 'edited' = 'true'))::int as edited,
             (count(*) filter (where t.state = 'rejected'))::int as rejected,
             (count(*) filter (where t.state = 'sent_back'))::int as sent_back,
             (count(*) filter (where t.state = 'awaiting_owner'))::int as waiting
        from t where t.outward group by 1, 2),
    runs as (
      select r.agent_key, count(*)::int as runs, (count(*) filter (where r.ok = false))::int as failed, coalesce(sum(r.items), 0)::int as items
        from ops.agent_runs r where r.started_at >= _since group by 1),
    reads as (
      select y.agent, array_agg(distinct s order by s) as scopes
        from ops.task_types y, unnest(y.memory_read) s where y.agent is not null group by 1)
    select jsonb_build_object(
      'days', _n,
      'totals', jsonb_build_object(
        -- Pieces of work: chains that began in the window, counted by their first task.
        'started', (select count(*) from t where t.giver in ('person', 'schedule')),
        'from_people', (select count(*) from t where t.giver = 'person'),
        'steps', (select count(*) from t where t.state = 'done'),
        'handed_on', (select count(*) from t where t.giver not in ('person', 'schedule', 'owner') and not t.outward),
        'to_owner', (select count(*) from t where t.outward),
        'owner_wait_s', (select round(percentile_cont(0.5) within group (order by extract(epoch from t.ended_at - t.created_at)))::int
                           from t where t.outward and t.ended_at is not null),
        'alone', (select count(*) from ops.auto_sent s where s.sent_at >= _since)
                 + (select count(*) from t where t.type = 'support.answer' and t.output ->> 'sent' = 'true')),
      'stuck', coalesce((select jsonb_agg(to_jsonb(s) order by s.since) from ops.activity_stuck() s), '[]'::jsonb),
      'flow', coalesce((select jsonb_agg(to_jsonb(f) order by f.n desc, f.giver, f.taker) from flow f), '[]'::jsonb),
      'decided', coalesce((select jsonb_agg(to_jsonb(d) order by d.type, d.giver) from decided d), '[]'::jsonb),
      'agents', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'key', a.key, 'name', a.name, 'department', a.department, 'on', a.built and a.enabled and a.stopped_at is null,
                 'stopped_at', a.stopped_at, 'waiting_on', a.waiting_on, 'last_run_at', a.last_run_at,
                 'work', to_jsonb(w) - 'agent', 'checked', to_jsonb(c) - 'agent', 'runs', to_jsonb(r) - 'agent_key',
                 'reads', coalesce(to_jsonb(m.scopes), '[]'::jsonb)) order by a.position)
          from ops.agents a
          left join worked w on w.agent = a.key
          left join checked c on c.agent = a.key
          left join runs r on r.agent_key = a.key
          left join reads m on m.agent = a.key), '[]'::jsonb)));
end$$;

-- Pieces of work, newest activity first, each with its steps in order. _agent: only those this agent worked on.
create or replace function public.ops_admin_traces(_days integer default 7, _agent text default null, _limit integer default 20)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _since timestamptz := now() - make_interval(days => least(greatest(coalesce(_days, 7), 1), 30));
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((
    with roots as (
      select t.root_id, max(t.updated_at) as last_at, min(t.created_at) as first_at
        from ops.tasks t join ops.task_types y on y.key = t.type
       where t.root_id in (select r.root_id from ops.tasks r where r.updated_at >= _since)
       group by t.root_id
      having _agent is null or bool_or(y.agent = _agent)
       order by max(t.updated_at) desc
       limit least(greatest(coalesce(_limit, 20), 1), 50))
    select jsonb_agg(jsonb_build_object(
             'root', r.root_id, 'first_at', r.first_at, 'last_at', r.last_at,
             'course', (select left(coalesce(q.input ->> 'course_title', ''), 120) from ops.tasks q where q.id = r.root_id),
             'steps', (
               select jsonb_agg(jsonb_build_object(
                        'id', s.id, 'parent', s.parent_id, 'type', s.type, 'agent', y.agent, 'outward', y.outward, 'state', s.state,
                        'created_at', s.created_at, 'started_at', e.started_at, 'ended_at', e.ended_at,
                        'tries', coalesce(e.tries, 0), 'errors', coalesce(e.errors, '[]'::jsonb),
                        'prompt', s.output #>> '{_meta,prompt}', 'model', s.output #>> '{_meta,model}', 'persona', s.output #>> '{_meta,persona}',
                        'memory', coalesce(e.memory, '[]'::jsonb),
                        -- Results only, by name: never a reply, a request or anything else a person wrote.
                        'result', (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb)
                                     from jsonb_each(case when jsonb_typeof(s.output) = 'object' then s.output else '{}'::jsonb end) k
                                    where k.key in ('category', 'urgent', 'method', 'label', 'held', 'confident', 'handed_over', 'tools', 'passed',
                                                    'findings', 'decision', 'why', 'edited', 'sent', 'skipped', 'questions', 'dropped')))
                      order by s.id)
                 from ops.tasks s
                 join ops.task_types y on y.key = s.type
                 left join lateral (
                   select min(v.at) filter (where v.to_state = 'running') as started_at,
                          max(v.at) filter (where v.to_state in ('done', 'failed', 'cancelled', 'approved', 'rejected', 'sent_back')) as ended_at,
                          (count(*) filter (where v.to_state = 'running'))::int as tries,
                          jsonb_agg(left(v.detail ->> 'error', 200) order by v.id)
                            filter (where v.from_state = 'running' and v.to_state in ('queued', 'failed') and v.detail ? 'error') as errors,
                          jsonb_agg((v.detail ->> 'scope') || ' / ' || (v.detail ->> 'key') order by v.id) filter (where v.kind = 'memory') as memory
                     from ops.task_events v where v.task_id = s.id) e on true
                where s.root_id = r.root_id)) order by r.last_at desc)
      from roots r), '[]'::jsonb);
end$$;

revoke execute on function ops.activity_tasks(timestamptz), ops.activity_stuck() from public, anon, authenticated;
revoke execute on function public.ops_admin_activity(integer), public.ops_admin_traces(integer, text, integer) from public, anon;
grant execute on function public.ops_admin_activity(integer), public.ops_admin_traces(integer, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The exam writer sees what the course reviewer found
-- ---------------------------------------------------------------------------
update ops.task_types set memory_read = '{course:@course}'
 where key in ('assessment.exam', 'assessment.quiz', 'assessment.pool') and memory_read is distinct from '{course:@course}'::text[];

-- ---------------------------------------------------------------------------
-- 3. No exam or quiz work before a lesson has text (assessment-designer.ts checks the same)
-- ---------------------------------------------------------------------------
create or replace function ops.lessons_have_text(_course uuid, _module uuid default null)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.lessons l join public.lesson_content lc on lc.lesson_id = l.id
                  where l.course_id = _course and (_module is null or l.module_id = _module) and btrim(coalesce(lc.body_md, '')) <> '');
$$;
revoke execute on function ops.lessons_have_text(uuid, uuid) from public, anon, authenticated;

-- As in 20261225120000_ops_r4_academics.sql, with ops.lessons_have_text in both parts.
create or replace function ops.scan_assessment()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
  _n integer := 0;
begin
  for _r in
    select c.id, c.title, c.level::text as level, c.outcomes
      from public.courses c
     where c.status = 'published'
       and not exists (select 1 from public.exams e where e.course_id = c.id)
       and ops.lessons_have_text(c.id)
       and not exists (select 1 from ops.tasks t where t.idem_key = 'assess:exam:' || c.id)
     order by c.published_at nulls last, c.id
     limit 10
  loop
    _n := _n + ops.acad_new_task('assessment.exam', jsonb_build_object(
      'course_id', _r.id, 'course_title', left(_r.title, 120), 'level', _r.level,
      'outcomes', coalesce((select jsonb_agg(left(o, 200)) from unnest(_r.outcomes[1:10]) o), '[]'::jsonb),
      'lessons', coalesce((
        select jsonb_agg(jsonb_build_object('title', left(x.title, 120), 'text', x.txt) order by x.mp, x.lp)
          from (select l.title, m.position as mp, l.position as lp,
                       left(coalesce((select lc.body_md from public.lesson_content lc where lc.lesson_id = l.id), ''), 600) as txt
                  from public.lessons l join public.course_modules m on m.id = l.module_id
                 where l.course_id = _r.id
                 order by m.position, l.position
                 limit 20) x), '[]'::jsonb)), 'assess:exam:' || _r.id);
  end loop;

  for _r in
    select l.id, l.title, l.course_id, c.title as course_title, c.level::text as level, m.id as module_id,
           m.title as module_title
      from public.lessons l
      join public.courses c on c.id = l.course_id
      join public.course_modules m on m.id = l.module_id
     where c.status = 'published' and l.kind = 'quiz'
       and ops.lessons_have_text(l.course_id, l.module_id)
       and not exists (select 1 from public.quiz_questions q where q.lesson_id = l.id)
       and not exists (select 1 from learn.drafts d where d.lesson_id = l.id and d.kind = 'quiz'
                          and d.status in ('queued', 'writing', 'review'))
       and not exists (select 1 from ops.tasks t where t.idem_key = 'assess:quiz:' || l.id)
     order by c.id, m.position, l.position
     limit 10
  loop
    _n := _n + ops.acad_new_task('assessment.quiz', jsonb_build_object(
      'course_id', _r.course_id, 'lesson_id', _r.id, 'course_title', left(_r.course_title, 120), 'level', _r.level,
      'module_title', left(_r.module_title, 120), 'lesson_title', left(_r.title, 120),
      'lesson_text', left(coalesce((select lc.body_md from public.lesson_content lc where lc.lesson_id = _r.id), ''), 1500),
      'module_lessons', coalesce((
        select jsonb_agg(jsonb_build_object('title', left(x.title, 120), 'text', x.txt) order by x.position)
          from (select l2.title, l2.position,
                       left(coalesce((select lc.body_md from public.lesson_content lc where lc.lesson_id = l2.id), ''), 600) as txt
                  from public.lessons l2
                 where l2.module_id = _r.module_id and l2.id <> _r.id
                 order by l2.position
                 limit 10) x), '[]'::jsonb)), 'assess:quiz:' || _r.id);
  end loop;
  return _n;
end$$;
revoke execute on function ops.scan_assessment() from public, anon, authenticated;
