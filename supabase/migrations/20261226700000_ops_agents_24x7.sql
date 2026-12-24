-- =============================================================================
-- The agent team around the clock, phase A (docs/automation/agents-24x7.md).
--
-- A1  Each agent's model route lives in the database. ops.llm_routes lists the routes the worker knows (the hub's
--     four today; phase B adds its own small models as slm-*). ops.agents.route must be one of them. The worker
--     reads the routes at the start of a run (ops.agent_routes, public.ops_svc_agent_routes) and keeps its own
--     rule in code: an agent that reads people's own words (ops.agents.private_words) only ever uses a private
--     route. The superadmin changes a route on Admin > Agent team (public.ops_agent_route_set).
-- A2  The day plan, 06:00 IST, run by the Orchestrator: a course review rota (one published course a day, oldest
--     review first, none reviewed in the last 30 days) and exam question pools (10 more drafted questions for each
--     published course whose final exam has fewer than 60), within what the learning team has left today.
-- A3  The night top-up, 03:30 IST (before the hub's day ends at 05:30 IST): what is left of the learning share
--     goes to more of the same backlog; what is left of the marketing share brings the news job forward, so
--     stories still waiting for a summary get one through the hub's background jobs.
-- A4  The morning report, 06:00 IST: one owner.report on the approval desk. Approving marks it read.
-- A5  The Reliability agent's check runs daily instead of weekly (no model calls).
-- A6  The hub's capacity check: the worker keeps the latest GET /v1/capacity answer (ops.hub_capacity, no key or
--     email); the day plan and the night top-up queue no more than the room it found for bulk work; the morning
--     report gets a "Hub capacity" section; learn.draft_touch keeps lesson drafts that wait in a hub background job.
--
-- Nothing here sends, posts or publishes anything: the reviews and the morning report are reports for the
-- superadmin, and drafted exam questions wait on the desk; approving adds them to a DRAFT exam. Idempotent.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- A1. Routes
-- ---------------------------------------------------------------------------
create table if not exists ops.llm_routes (
  route    text primary key
           check (route ~ '^(hub-(fast|json|long|private)|hub-private-[a-z0-9][a-z0-9-]{0,30}|slm-[a-z0-9][a-z0-9-]{0,35})$'),
  label    text not null check (char_length(label) between 3 and 120),
  -- Safe for people's own words: the private gateway (no logs, no cache, no Gemini) or a model of our own.
  private  boolean not null,
  position smallint not null default 0,
  check (private = (route ~ '^(hub-private|slm-)'))
);
alter table ops.llm_routes enable row level security;
revoke all on ops.llm_routes from public, anon, authenticated;

insert into ops.llm_routes (route, label, private, position) values
  ('hub-fast',    'Fast: short answers and labels', false, 10),
  ('hub-json',    'JSON: structured drafts', false, 20),
  ('hub-long',    'Long: long documents and course outlines', false, 30),
  ('hub-private', 'Private: people''s own words (no logs, no cache)', true, 40)
on conflict (route) do update set label = excluded.label, private = excluded.private, position = excluded.position;

-- Agents that read people's own words (help tickets, questions, submissions, bios). They may only use a private
-- route; the worker enforces the same rule in code from each agent's own route.
alter table ops.agents add column if not exists private_words boolean not null default false;
update ops.agents set private_words = true
 where key in ('dispatcher', 'quality-gate', 'tutor', 'support-desk', 'admissions-advisor', 'grading-assistant', 'trust-safety')
   and not private_words;

-- What the worker found missing the last time it wanted to run this agent (a model route, an account key).
alter table ops.agents add column if not exists waiting_on text check (char_length(waiting_on) <= 200);
alter table ops.agents add column if not exists waiting_since timestamptz;

-- ops.agents.route has held route names since migration 20261223100000 (checked: no descriptive text). Anything
-- not in the list is cleared, then the list replaces the fixed check.
update ops.agents set route = null
 where route is not null and not exists (select 1 from ops.llm_routes r where r.route = ops.agents.route);
alter table ops.agents drop constraint if exists agents_route_check;
alter table ops.agents drop constraint if exists agents_route_fk;
alter table ops.agents add constraint agents_route_fk foreign key (route) references ops.llm_routes (route);
-- The private rule is checked by the setter below (with a clear message) and again by the worker in code. No trigger:
-- the earlier migrations, run again, pass through other routes on their way to today's.

-- The worker: each agent's route (agents with no model are left out).
create or replace function ops.agent_routes()
returns table (agent text, route text)
language sql stable security definer
set search_path = ''
as $$ select a.key, a.route from ops.agents a where a.route is not null order by a.key $$;

-- The worker: what an agent waits for (null = nothing any more). Kept until it runs again.
create or replace function ops.agent_waits(_agent text, _reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if nullif(btrim(coalesce(_reason, '')), '') is null then
    update ops.agents set waiting_on = null, waiting_since = null where key = _agent and waiting_on is not null;
  else
    update ops.agents
       set waiting_on = left(btrim(_reason), 200),
           waiting_since = case when waiting_on is null then now() else waiting_since end
     where key = _agent;
  end if;
end$$;

-- The website's server (service_role) for the help desk agents it runs.
create or replace function public.ops_svc_agent_routes()
returns table (agent text, route text)
language sql stable security definer
set search_path = ''
as $$ select * from ops.agent_routes() $$;

-- Admin > Agent team: the routes there are, and which agents read people's own words.
create or replace function public.ops_admin_routes()
returns table (route text, label text, private boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select r.route, r.label, r.private from ops.llm_routes r order by r.position, r.route;
end$$;

create or replace function public.ops_admin_agent_models()
returns table (key text, route text, private_words boolean, waiting_on text, waiting_since timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select a.key, a.route, a.private_words, a.waiting_on, a.waiting_since from ops.agents a order by a.position, a.key;
end$$;

-- The superadmin moves an agent to another route. Only agents that use a model, only listed routes, and private
-- agents only to private routes. Written to the audit log.
create or replace function public.ops_agent_route_set(_agent text, _route text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _a ops.agents;
  _r ops.llm_routes;
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change an agent''s model route.' using errcode = '42501';
  end if;
  select * into _a from ops.agents a where a.key = _agent for update;
  if _a.key is null then
    raise exception 'unknown agent' using errcode = 'P0002';
  end if;
  select * into _r from ops.llm_routes r where r.route = _route;
  if _r.route is null then
    raise exception 'That is not one of the model routes.' using errcode = '22023';
  end if;
  if _a.route is null then
    raise exception '% uses no model, so it has no route to change.', _a.name using errcode = '22023';
  end if;
  if _a.private_words and not _r.private then
    raise exception '% reads people''s own words, so it may only use a private route.', _a.name using errcode = '22023';
  end if;
  if _a.route = _r.route then
    return;
  end if;
  update ops.agents set route = _r.route, updated_at = now() where key = _a.key;
  perform public.write_audit('ops.agent_route_set', 'ops_agent', _a.key,
    jsonb_build_object('route', _a.route), jsonb_build_object('route', _r.route));
end$$;

-- ---------------------------------------------------------------------------
-- A2/A3. Exam question pools: a task type for the Assessment designer and the approval's effect
-- ---------------------------------------------------------------------------
insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds, description) values
  ('assessment.pool', 'academics', 'assessment-designer', false, '{assessment.save}', '{}', '{}', 3, 900,
   'The Assessment designer drafts 10 more questions for a published course''s final exam, up to 60.')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      memory_read = excluded.memory_read, memory_write = excluded.memory_write, max_attempts = excluded.max_attempts,
      lease_seconds = excluded.lease_seconds, description = excluded.description;
update ops.task_types
   set description = 'Drafted exam or quiz questions. Approving saves a draft exam, adds questions to a draft exam (or a draft copy of a published one), or fills the empty quiz. Nothing is published.'
 where key = 'assessment.save';

-- The pool's size target and one batch.
create or replace function ops.pool_target() returns integer language sql immutable set search_path = '' as $$ select 60 $$;
create or replace function ops.pool_batch() returns integer language sql immutable set search_path = '' as $$ select 10 $$;

-- A course's final exam: its newest exam that is not archived.
create or replace function ops.final_exam(_course uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select e.id from public.exams e
   where e.course_id = _course and e.status <> 'archived'
   order by e.created_at desc, e.id desc
   limit 1;
$$;

-- A prompt reduced to letters and digits, to spot the same question twice.
create or replace function ops.prompt_key(_p text)
returns text
language sql immutable
set search_path = ''
as $$ select btrim(regexp_replace(lower(coalesce(_p, '')), '[^a-z0-9]+', ' ', 'g')) $$;

-- Approved: as before for a new exam or an empty quiz. For kind "pool" the new questions (any already in the exam
-- are skipped) go into the course's exam if it is still a draft nobody has taken; otherwise into a new DRAFT copy
-- of it with the same questions per attempt, so learners see no change until someone publishes the copy.
create or replace function ops.effect_assessment_save(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _qs jsonb;
  _exam uuid;
  _n integer;
  _title text;
  _count integer;
  _e public.exams;
  _old jsonb;
  _new jsonb;
begin
  select * into _t from ops.tasks where id = _task;
  _qs := _t.input -> 'questions';
  if jsonb_typeof(_qs) <> 'array' or jsonb_array_length(_qs) = 0 then
    raise exception 'There are no questions to save.' using errcode = '22023';
  end if;
  if _t.input ->> 'kind' = 'exam' then
    select left(c.title, 140) into _title from public.courses c where c.id = (_t.input ->> 'course_id')::uuid;
    if _title is null then
      raise exception 'The course no longer exists. Reject this draft.' using errcode = 'P0002';
    end if;
    _count := jsonb_array_length(_qs);
    insert into public.exams (course_id, title, instructions_md, duration_minutes, pass_pct, max_attempts,
                              shuffle_questions, shuffle_options, show_answers, status)
    values ((_t.input ->> 'course_id')::uuid, _title || ': final exam',
            'Answer every question. Some questions have more than one right answer; they say so.',
            least(greatest(_count * 2, 10), 120), 60, 2, true, true, 'after_submit', 'draft')
    returning id into _exam;
    _n := public.staff_save_exam(_exam, _qs);
    return jsonb_build_object('exam_id', _exam, 'questions', _n, 'status', 'draft');
  elsif _t.input ->> 'kind' = 'quiz' then
    if not exists (select 1 from public.lessons l where l.id = (_t.input ->> 'lesson_id')::uuid and l.kind = 'quiz') then
      raise exception 'The quiz lesson no longer exists. Reject this draft.' using errcode = 'P0002';
    end if;
    if exists (select 1 from public.quiz_questions q where q.lesson_id = (_t.input ->> 'lesson_id')::uuid) then
      raise exception 'This quiz has questions now, so these were not added. Reject this draft.' using errcode = '55000';
    end if;
    _n := public.staff_save_quiz((_t.input ->> 'lesson_id')::uuid, _qs);
    return jsonb_build_object('lesson_id', _t.input ->> 'lesson_id', 'questions', _n);
  elsif _t.input ->> 'kind' = 'pool' then
    select * into _e from public.exams e
     where e.id = (_t.input ->> 'exam_id')::uuid and e.course_id = (_t.input ->> 'course_id')::uuid;
    if _e.id is null then
      raise exception 'The exam no longer exists. Reject this draft.' using errcode = 'P0002';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('prompt', q.prompt, 'multi', q.multi, 'options', q.options,
                                                 'correct_option_ids', to_jsonb(q.correct_option_ids),
                                                 'explanation', q.explanation, 'points', q.points) order by q.position), '[]'::jsonb)
      into _old from public.exam_questions q where q.exam_id = _e.id;
    select coalesce(jsonb_agg(x.v order by x.ord), '[]'::jsonb) into _new
      from (select distinct on (ops.prompt_key(v ->> 'prompt')) v, ord
              from jsonb_array_elements(_qs) with ordinality n (v, ord)
             where ops.prompt_key(v ->> 'prompt') <> ''
               and not exists (select 1 from jsonb_array_elements(_old) o
                                where ops.prompt_key(o ->> 'prompt') = ops.prompt_key(n.v ->> 'prompt'))
             order by ops.prompt_key(v ->> 'prompt'), ord) x;
    if jsonb_array_length(_new) = 0 then
      raise exception 'Every one of these questions is in the exam already. Reject this draft.' using errcode = '55000';
    end if;
    if _e.status = 'draft' and not public.exam_has_attempts(_e.id) then
      -- A pool: learners keep getting as many questions per attempt as the exam had.
      update public.exams set questions_per_attempt = jsonb_array_length(_old), updated_at = now()
       where id = _e.id and questions_per_attempt is null and jsonb_array_length(_old) > 0;
      _n := public.staff_save_exam(_e.id, _old || _new);
      return jsonb_build_object('exam_id', _e.id, 'added', jsonb_array_length(_new), 'questions', _n, 'status', 'draft',
                                'copy', false);
    end if;
    insert into public.exams (course_id, title, instructions_md, duration_minutes, pass_pct, max_attempts,
                              questions_per_attempt, shuffle_questions, shuffle_options, show_answers, status)
    values (_e.course_id, left(left(_e.title, 135) || ' (more questions)', 160), _e.instructions_md, _e.duration_minutes,
            _e.pass_pct, _e.max_attempts,
            least(200, greatest(1, coalesce(_e.questions_per_attempt, nullif(jsonb_array_length(_old), 0), jsonb_array_length(_new)))),
            _e.shuffle_questions, _e.shuffle_options, _e.show_answers, 'draft')
    returning id into _exam;
    _n := public.staff_save_exam(_exam, _old || _new);
    return jsonb_build_object('exam_id', _exam, 'from_exam', _e.id, 'added', jsonb_array_length(_new), 'questions', _n,
                              'status', 'draft', 'copy', true);
  end if;
  raise exception 'Unknown assessment kind.' using errcode = '22023';
end$$;

-- ---------------------------------------------------------------------------
-- A2/A3. The backlog the planner hands out
-- ---------------------------------------------------------------------------

-- True when an agent is built, on and not stopped.
create or replace function ops.agent_on(_agent text)
returns boolean
language sql stable security definer
set search_path = ''
as $$ select exists (select 1 from ops.agents a where a.key = _agent and a.built and a.enabled and a.stopped_at is null) $$;

-- The team a task type's model calls count to (the job tags of ops.llm_jobs, by the type's agent).
create or replace function ops.task_team(_type text)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
           when y.agent in ('assessment-designer', 'curriculum-reviewer', 'grading-assistant', 'instructor-success', 'course-assistant') then 'learning'
           when y.agent in ('community', 'email-marketer', 'writer', 'scout', 'video-producer') then 'marketing'
           when y.agent in ('dispatcher', 'trust-safety', 'support-desk', 'quality-gate', 'tutor') then 'live'
           when y.agent = 'admissions-advisor' then 'other'
           else null
         end
    from ops.task_types y where y.key = _type;
$$;

-- ---------------------------------------------------------------------------
-- The hub's capacity check (docs/automation/agents-24x7.md, "Capacity check")
-- ---------------------------------------------------------------------------
-- The worker asks the LLM hub (GET /v1/capacity) once a run what the academy's app has left today and keeps the
-- latest answer here, as a small snapshot it built itself: the app's calls used and left, background work's room,
-- each provider's room and whether it runs on a credit, the hub's warnings, and the room it worked out for bulk work
-- (bulk_left). No key, no email. One row: the latest check.
create table if not exists ops.hub_capacity (
  id         smallint primary key default 1 check (id = 1),
  day        date not null,                  -- the hub's UTC day the check was for
  fetched_at timestamptz not null default now(),
  snapshot   jsonb not null check (jsonb_typeof(snapshot) = 'object')
);
alter table ops.hub_capacity enable row level security;
revoke all on ops.hub_capacity from public, anon, authenticated;

-- The worker's writer (content_service only). The time is the database's; a day far from today is replaced by today.
create or replace function ops.hub_capacity_save(_snap jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _day date;
begin
  if _snap is null or jsonb_typeof(_snap) <> 'object' or octet_length(_snap::text) > 16000 then
    raise exception 'The capacity snapshot must be a JSON object under 16 KB' using errcode = '22023';
  end if;
  begin
    _day := (_snap ->> 'day')::date;
  exception when others then
    _day := null;
  end;
  if _day is null or abs(_day - ops.llm_today()) > 1 then
    _day := ops.llm_today();
  end if;
  -- Never a person's details, whatever the worker sent.
  _snap := _snap - 'person' - 'email';
  insert into ops.hub_capacity (id, day, fetched_at, snapshot) values (1, _day, now(), _snap)
  on conflict (id) do update set day = excluded.day, fetched_at = excluded.fetched_at, snapshot = excluded.snapshot;
end$$;

-- The room bulk work had on the hub at the latest check, when it is for today's hub day and under 3 hours old;
-- otherwise null (no cap). The day plan and the night top-up queue no more than this.
create or replace function ops.hub_bulk_left()
returns integer
language sql stable security definer
set search_path = ''
as $$
  select greatest(0, least((c.snapshot ->> 'bulk_left')::numeric, 100000))::int
    from ops.hub_capacity c
   where c.id = 1 and c.day = ops.llm_today() and c.fetched_at > now() - interval '3 hours'
     and jsonb_typeof(c.snapshot -> 'bulk_left') = 'number';
$$;

-- Calls to keep back for live work today: the live teams' shares less what the worker counted for them today
-- (the website's instant tutor isn't counted here, so the reserve errs on the large side). 150 if no live team is set.
create or replace function ops.llm_live_reserve()
returns integer
language sql stable security definer
set search_path = ''
as $$
  select greatest(0, coalesce((select sum(b.daily_calls) from ops.llm_budgets b where b.live), 150)
                     - coalesce((select sum(s.calls) from ops.llm_spend s join ops.llm_budgets b on b.team = s.team
                                  where b.live and s.day = ops.llm_today()), 0))::int;
$$;

-- Keeps the claim on lesson drafts that wait in an unfinished hub background job, so the next claim doesn't send
-- them again (learn.draft_claim takes back a draft left writing for 30 minutes).
create or replace function learn.draft_touch(_ids uuid[])
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer;
begin
  update learn.drafts set writing_started_at = now(), updated_at = now()
   where id = any(coalesce(_ids[1:100], '{}')) and status = 'writing';
  get diagnostics _n = row_count;
  return _n;
end$$;

-- Superadmin: the latest check, for Admin > Agent team (next to the model budget).
create or replace function public.ops_hub_capacity()
returns table (day date, fetched_at timestamptz, snapshot jsonb)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can see the hub''s capacity.' using errcode = '42501';
  end if;
  return query select c.day, c.fetched_at, c.snapshot from ops.hub_capacity c where c.id = 1;
end$$;

-- Model calls the learning team has left today, less the work already waiting for it (one call a task or draft).
-- When the latest hub capacity check is fresh, never more than the room it found for bulk work.
create or replace function ops.learning_room()
returns integer
language sql stable security definer
set search_path = ''
as $$
  select greatest(0, least(ops.llm_left('assessment-draft'), coalesce(ops.hub_bulk_left(), 100000))
                     - (select count(*)::int from ops.tasks t
                         where t.state in ('queued', 'running') and ops.task_team(t.type) = 'learning')
                     - (select count(*)::int from learn.drafts d where d.status in ('queued', 'writing')));
$$;

-- Published courses due a review, oldest review first: none in the last 30 days (course memory "review", written by
-- the Curriculum reviewer) and no review task in the last 30 days.
create or replace function ops.rota_due()
returns table (course_id uuid, title text, last_review timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.title, m.updated_at
    from public.courses c
    left join ops.memory m on m.scope = 'course:' || c.id and m.key = 'review'
   where c.status = 'published'
     and exists (select 1 from public.course_modules cm where cm.course_id = c.id)
     and exists (select 1 from public.lessons l where l.course_id = c.id)
     and (m.updated_at is null or m.updated_at < now() - interval '30 days')
     and not exists (select 1 from ops.tasks t
                      where t.type = 'curriculum.review' and t.input ->> 'course_id' = c.id::text
                        and t.created_at > now() - interval '30 days')
   order by m.updated_at nulls first, c.published_at nulls last, c.id;
$$;

-- Queues up to _n reviews from the rota. _tag tells the plan's keys apart (plan, night).
create or replace function ops.rota_queue(_n integer, _tag text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
  _out jsonb := '[]'::jsonb;
  _day text := to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
begin
  if coalesce(_n, 0) <= 0 or not ops.agent_on('curriculum-reviewer') then
    return _out;
  end if;
  for _r in select * from ops.rota_due() limit least(_n, 20) loop
    if ops.acad_new_task('curriculum.review', jsonb_build_object(
         'course_id', _r.course_id, 'course_title', left(_r.title, 120),
         'course_updated_at', ops.acad_iso(ops.acad_course_stamp(_r.course_id)),
         'outline', ops.acad_course_outline(_r.course_id), 'published', true, 'rota', true),
         'rota:' || _r.course_id || ':' || _day || ':' || _tag) = 1 then
      _out := _out || jsonb_build_array(left(_r.title, 120));
    end if;
  end loop;
  return _out;
end$$;

-- Published courses whose final exam has fewer than 60 questions and no batch waiting (drafting, or on the desk).
create or replace function ops.pool_due()
returns table (course_id uuid, title text, exam_id uuid, questions integer)
language sql stable security definer
set search_path = ''
as $$
  select x.id, x.title, x.exam_id, x.n
    from (select c.id, c.title, c.published_at, ops.final_exam(c.id) as exam_id,
                 (select count(*)::int from public.exam_questions q where q.exam_id = ops.final_exam(c.id)) as n
            from public.courses c
           where c.status = 'published') x
   where x.exam_id is not null and x.n < ops.pool_target()
     and not exists (select 1 from ops.tasks t
                      where t.input ->> 'course_id' = x.id::text
                        and ((t.type = 'assessment.pool' and t.state in ('queued', 'running'))
                          or (t.type = 'assessment.save' and t.input ->> 'kind' = 'pool' and t.state = 'awaiting_owner')))
   order by x.n, x.published_at nulls last, x.id;
$$;

-- Queues up to _n question batches (one per course). Each carries the course's outcomes, lesson texts and the
-- exam's current prompts, so the Assessment designer writes new questions, not repeats.
create or replace function ops.pool_queue(_n integer, _tag text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
  _out jsonb := '[]'::jsonb;
  _day text := to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
begin
  if coalesce(_n, 0) <= 0 or not ops.agent_on('assessment-designer') then
    return _out;
  end if;
  for _r in
    select p.*, c.level::text as level, c.outcomes, e.title as exam_title
      from ops.pool_due() p join public.courses c on c.id = p.course_id join public.exams e on e.id = p.exam_id
     limit least(_n, 20)
  loop
    if ops.acad_new_task('assessment.pool', jsonb_build_object(
         'course_id', _r.course_id, 'course_title', left(_r.title, 120), 'level', _r.level,
         'outcomes', coalesce((select jsonb_agg(left(o, 200)) from unnest(_r.outcomes[1:10]) o), '[]'::jsonb),
         'lessons', coalesce((
           select jsonb_agg(jsonb_build_object('title', left(x.title, 120), 'text', x.txt) order by x.mp, x.lp)
             from (select l.title, m.position as mp, l.position as lp,
                          left(coalesce((select lc.body_md from public.lesson_content lc where lc.lesson_id = l.id), ''), 500) as txt
                     from public.lessons l join public.course_modules m on m.id = l.module_id
                    where l.course_id = _r.course_id
                    order by m.position, l.position
                    limit 20) x), '[]'::jsonb),
         'exam_id', _r.exam_id, 'exam_title', left(_r.exam_title, 160), 'existing_count', _r.questions,
         'existing_prompts', coalesce((select jsonb_agg(left(q.prompt, 160) order by q.position)
                                         from (select * from public.exam_questions q0 where q0.exam_id = _r.exam_id
                                                order by q0.position limit 80) q), '[]'::jsonb),
         'count', least(ops.pool_batch(), ops.pool_target() - _r.questions)),
         'assess:pool:' || _r.course_id || ':' || _day || ':' || _tag) = 1 then
      _out := _out || jsonb_build_array(left(_r.title, 120));
    end if;
  end loop;
  return _out;
end$$;

-- What each team has waiting, for the plan's record and the morning report.
create or replace function ops.team_snapshot()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'learning', jsonb_build_object(
      'left', ops.llm_left('assessment-draft'),
      'lesson_drafts_waiting', (select count(*)::int from learn.drafts d where d.status in ('queued', 'writing')),
      'tasks_waiting', (select count(*)::int from ops.tasks t where t.state in ('queued', 'running') and ops.task_team(t.type) = 'learning')),
    'marketing', jsonb_build_object(
      'left', ops.llm_left('summarise'),
      'stories_to_summarise', (select count(*)::int from content.next_to_summarise(50)),
      'tasks_waiting', (select count(*)::int from ops.tasks t where t.state in ('queued', 'running') and ops.task_team(t.type) = 'marketing')),
    'other', jsonb_build_object(
      'left', ops.llm_left('admissions-suggest'),
      'tasks_waiting', (select count(*)::int from ops.tasks t where t.state in ('queued', 'running') and ops.task_team(t.type) = 'other')));
$$;

-- ---------------------------------------------------------------------------
-- A2/A3/A4. The Orchestrator's daily runs
-- ---------------------------------------------------------------------------
create table if not exists ops.day_runs (
  day     date not null,                     -- the IST date of the run
  kind    text not null check (kind in ('plan', 'top-up', 'report')),
  ran_at  timestamptz not null default now(),
  summary jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object'),
  primary key (day, kind)
);
alter table ops.day_runs enable row level security;
revoke all on ops.day_runs from public, anon, authenticated;

-- 06:00 IST: the day's work, within each team's share. Returns what it queued.
create or replace function ops.plan_day()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _room integer := ops.learning_room();
  _rota jsonb;
  _pool jsonb;
begin
  -- One review from the rota, then question batches, keeping one call back for the hourly lesson drafts.
  _rota := ops.rota_queue(least(1, _room), 'plan');
  _room := _room - jsonb_array_length(_rota);
  _pool := ops.pool_queue(least(5, greatest(0, _room - 1)), 'plan');
  return jsonb_build_object('reviews', _rota, 'pool', _pool, 'teams', ops.team_snapshot());
end$$;

-- 03:30 IST: what is left of the learning share goes to the backlog (more of the rota, more question batches);
-- what is left of the marketing share brings the news job forward when stories wait for a summary.
create or replace function ops.night_topup()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _room integer := ops.learning_room();
  _pool jsonb;
  _rota jsonb;
  _news boolean := false;
begin
  _pool := ops.pool_queue(least(10, _room), 'night');
  _room := _room - jsonb_array_length(_pool);
  _rota := ops.rota_queue(least(3, _room), 'night');
  if ops.llm_left('summarise') >= 5 and exists (select 1 from content.next_to_summarise(1)) then
    update ops.clock_jobs
       set last_started_at = now() - make_interval(mins => every_minutes)
     where key = 'news' and enabled and every_minutes is not null
       and last_started_at > now() - make_interval(mins => every_minutes);
    _news := found;
  end if;
  return jsonb_build_object('pool', _pool, 'reviews', _rota, 'news_brought_forward', _news, 'teams', ops.team_snapshot());
end$$;

-- A number of hours or days, in words.
create or replace function ops.age_words(_since timestamptz)
returns text
language sql stable
set search_path = ''
as $$
  select case when _since is null then 'never'
              when now() - _since < interval '1 hour' then 'under an hour'
              when now() - _since < interval '48 hours' then floor(extract(epoch from now() - _since) / 3600)::int || ' hours'
              else floor(extract(epoch from now() - _since) / 86400)::int || ' days' end;
$$;

-- The morning report's "Hub capacity" section from a check in the last 24 hours, or null.
create or replace function ops.hub_capacity_text()
returns text
language sql stable security definer
set search_path = ''
as $$
  select concat_ws(E'\n',
           format('Last check %s ago, for the hub''s day %s (it resets at 05:30 IST).', ops.age_words(c.fetched_at), c.day),
           case when jsonb_typeof(c.snapshot -> 'app') = 'object'
                then format('App calls left: %s of %s.', c.snapshot #>> '{app,left}', c.snapshot #>> '{app,limit}') end,
           case when jsonb_typeof(c.snapshot -> 'background') = 'object'
                then format('Background work may still use %s calls (it stops at %s).',
                            c.snapshot #>> '{background,left}', c.snapshot #>> '{background,stops_at}') end,
           'Providers near their limit: ' || coalesce((
             select string_agg(format('%s %s (%s%s)', left(p ->> 'provider', 40), left(p ->> 'model', 80),
                                      case when jsonb_typeof(p -> 'used_share') = 'number'
                                           then round((p ->> 'used_share')::numeric * 100) || '% used'
                                           else 'no requests left' end,
                                      case when p ->> 'paid_from' = 'credit' then ', paid from a credit' else '' end), '; ')
               from jsonb_array_elements(case when jsonb_typeof(c.snapshot -> 'providers') = 'array' then c.snapshot -> 'providers' else '[]' end) p
              where (jsonb_typeof(p -> 'used_share') = 'number' and (p ->> 'used_share')::numeric >= 0.8)
                 or (jsonb_typeof(p -> 'requests_left') = 'number' and (p ->> 'requests_left')::numeric <= 0)), 'none') || '.',
           case when (c.snapshot ->> 'analytics_error') = 'true' then 'The hub could not read provider limits from Cloudflare at that check.' end,
           (select 'Hub warnings:' || E'\n' || string_agg('- ' || left(w, 300), E'\n')
              from jsonb_array_elements_text(case when jsonb_typeof(c.snapshot -> 'warnings') = 'array' then c.snapshot -> 'warnings' else '[]' end) w))
    from ops.hub_capacity c
   where c.id = 1 and c.fetched_at > now() - interval '24 hours';
$$;

-- 06:00 IST: one report on the approval desk. Returns its task id (or the existing one for the day).
create or replace function ops.morning_report(_day date, _plan jsonb)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  _done integer;
  _failed integer;
  _paused integer;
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
         string_agg(case when a.stopped_at is not null
                         then format('- %s stopped %s ago after failing: %s', a.name, ops.age_words(a.stopped_at),
                                     coalesce(left(a.last_error, 200), 'no error recorded'))
                         else format('- %s is switched off', a.name) end,
                    E'\n' order by (a.stopped_at is null), a.position)
    into _paused, _agents
    from ops.agents a
   where a.built and (a.stopped_at is not null or not a.enabled);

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

  _risk := case when _paused > 0 then 'high' when _failed > 0 or _keys is not null then 'medium' else 'low' end;
  _summary := format('%s task(s) done and %s failed in the last 24 hours. %s agent(s) stopped after failing. %s item(s) wait for you.%s Approving marks this read; nothing leaves the academy.',
                     _done, _failed, _paused, _waiting,
                     case when ops.stopped() then ' The stop switch is on.' else '' end);

  return ops.task_create('owner.report', jsonb_build_object(
    'owner_brief', jsonb_build_object(
      'title', left(format('Agent team, %s: %s done, %s failed, %s paused, %s wait on you',
                           to_char(_day, 'FMDD Mon'), _done, _failed, _paused, _waiting), 120),
      'summary', left(_summary, 600),
      'risk', _risk),
    'sections', jsonb_build_array(
      jsonb_build_object('label', 'Departments, last 24 hours', 'text', left(coalesce(_depts, 'No departments.'), 3000)),
      jsonb_build_object('label', 'Paused agents', 'text', left(coalesce(_agents, 'None: every built agent is on.'), 3000)),
      jsonb_build_object('label', 'Waiting on a key or stuck', 'text', left(coalesce(_keys, 'Nothing.'), 3000)),
      jsonb_build_object('label', 'Hub use yesterday', 'text', left(coalesce(_hub, 'No budget set.'), 3000)))
    || case when _cap is null then '[]'::jsonb
            else jsonb_build_array(jsonb_build_object('label', 'Hub capacity', 'text', left(_cap, 3000))) end
    || jsonb_build_array(
      jsonb_build_object('label', 'Waiting on you', 'text', left(coalesce(_desk, 'Nothing.'), 3000)),
      jsonb_build_object('label', 'Today''s plan', 'text', left(_plan_text, 3000))),
    'to', 'The superadmin', 'day', _day), null, 'morning-report:' || _day);
end$$;

-- Runs whichever of the Orchestrator's daily steps is due, from the clock's tick. Each step is recorded as an
-- Orchestrator run and once per IST day in ops.day_runs. Skipped while the Orchestrator is off or stopped; the plan
-- and the top-up are also skipped while the stop switch is on (the report still comes, and says so). The top-up
-- only runs between 03:30 and 05:15 IST, before the hub's day ends; a missed one waits for the next night.
-- A failure is recorded on the run and never breaks the tick. Returns the steps that ran.
-- _at is the time to plan for (now, except in tests).
create or replace function ops.day_runs_if_due(_at timestamptz default now())
returns text[]
language plpgsql security definer
set search_path = ''
as $$
declare
  _local timestamp := coalesce(_at, now()) at time zone 'Asia/Kolkata';
  _day date := _local::date;
  _t time := _local::time;
  _ran text[] := '{}';
  _run bigint;
  _out jsonb;
  _plan jsonb;
begin
  if not ops.agent_on('orchestrator') then
    return _ran;
  end if;
  perform set_config('ops.actor', 'agent:orchestrator', true);

  if _t >= time '03:30' and _t < time '05:15' and not ops.stopped()
     and not exists (select 1 from ops.day_runs r where r.day = _day and r.kind = 'top-up') then
    _run := ops.run_start('orchestrator', 'night-top-up');
    if _run is not null then
      begin
        _out := ops.night_topup();
        insert into ops.day_runs (day, kind, summary) values (_day, 'top-up', _out) on conflict do nothing;
        perform ops.run_finish(_run, true, jsonb_array_length(_out -> 'pool') + jsonb_array_length(_out -> 'reviews'), null);
        _ran := _ran || 'top-up'::text;
      exception when others then
        perform ops.run_finish(_run, false, null, 'the night top-up failed (' || sqlstate || ': ' || left(sqlerrm, 200) || ')');
      end;
    end if;
  end if;

  if _t >= time '06:00' and not ops.stopped()
     and not exists (select 1 from ops.day_runs r where r.day = _day and r.kind = 'plan') then
    _run := ops.run_start('orchestrator', 'plan-day');
    if _run is not null then
      begin
        _out := ops.plan_day();
        insert into ops.day_runs (day, kind, summary) values (_day, 'plan', _out) on conflict do nothing;
        perform ops.run_finish(_run, true, jsonb_array_length(_out -> 'pool') + jsonb_array_length(_out -> 'reviews'), null);
        _ran := _ran || 'plan'::text;
      exception when others then
        perform ops.run_finish(_run, false, null, 'the day plan failed (' || sqlstate || ': ' || left(sqlerrm, 200) || ')');
      end;
    end if;
  end if;

  if _t >= time '06:00' and not exists (select 1 from ops.day_runs r where r.day = _day and r.kind = 'report') then
    _run := ops.run_start('orchestrator', 'morning-report');
    if _run is not null then
      begin
        select r.summary into _plan from ops.day_runs r where r.day = _day and r.kind = 'plan';
        _out := jsonb_build_object('task', ops.morning_report(_day, _plan));
        insert into ops.day_runs (day, kind, summary) values (_day, 'report', _out) on conflict do nothing;
        perform ops.run_finish(_run, true, 1, null);
        _ran := _ran || 'report'::text;
      exception when others then
        perform ops.run_finish(_run, false, null, 'the morning report failed (' || sqlstate || ': ' || left(sqlerrm, 200) || ')');
      end;
    end if;
  end if;
  perform set_config('ops.actor', '', true);
  return _ran;
end$$;

-- ---------------------------------------------------------------------------
-- A5. Reliability: daily, and every paused agent is listed (not only those switched on)
-- ---------------------------------------------------------------------------
create or replace function ops.scan_reliability()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _today date := (now() at time zone 'Asia/Kolkata')::date;
  _key text := 'reliability:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
  _facts jsonb;
begin
  if exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  _facts := jsonb_build_object(
    'week', to_char(_today, 'YYYY-MM-DD'),
    'period', 'day',
    'health', coalesce((
      select jsonb_agg(jsonb_build_object('key', e.key, 'label', e.label, 'ok', e.ok, 'detail', left(e.detail, 200)) order by e.key)
        from ops.health_eval() e), '[]'::jsonb),
    'agents', coalesce((
      select jsonb_agg(jsonb_build_object('key', a.key, 'name', a.name, 'stopped', a.stopped_at is not null,
                                          'failures', a.consecutive_failures, 'last_error', left(a.last_error, 200))
                       order by a.position, a.key)
        from ops.agents a
       where a.built and (a.stopped_at is not null or (a.enabled and a.consecutive_failures >= 2))), '[]'::jsonb),
    'clock_jobs', coalesce((
      select jsonb_agg(jsonb_build_object('key', j.key, 'last_error', left(j.last_error, 200)) order by j.key)
        from ops.clock_jobs j where j.enabled and j.last_error is not null), '[]'::jsonb),
    'scanners', coalesce((
      select jsonb_agg(jsonb_build_object('key', s.key, 'agent', s.agent, 'last_error', left(s.last_error, 200)) order by s.key)
        from ops.scanners s where s.last_error is not null), '[]'::jsonb),
    'dead_emails', coalesce((
      select jsonb_agg(jsonb_build_object('template', x.template, 'n', x.n) order by x.template)
        from (select o.template, count(*)::int n from notify.outbox o
               where o.status = 'dead' and o.created_at > now() - interval '1 day' group by o.template) x), '[]'::jsonb),
    'failed_tasks', coalesce((
      select jsonb_agg(jsonb_build_object('type', x.type, 'n', x.n) order by x.type)
        from (select t.type, count(*)::int n from ops.tasks t
               where t.state = 'failed' and t.updated_at > now() - interval '1 day' group by t.type) x), '[]'::jsonb),
    'beats', (
      select jsonb_agg(jsonb_build_object(
               'key', k.key, 'present', b.key is not null, 'ok', b.ok,
               'age_minutes', floor(extract(epoch from now() - b.last_at) / 60)::int,
               'ok_age_minutes', floor(extract(epoch from now() - b.last_ok_at) / 60)::int) order by k.ord)
        from unnest(array['clock', 'backup', 'restore', 'route:hub-private']) with ordinality k (key, ord)
        left join ops.beats b on b.key = k.key),
    'tokens', coalesce((
      select jsonb_agg(x.v order by x.days_left, x.name)
        from (
          select c.platform as name, c.token_expires_on - _today as days_left,
                 jsonb_build_object('kind', 'channel', 'name', c.platform, 'expires', c.token_expires_on,
                                    'days_left', c.token_expires_on - _today) as v
            from content.brand_channels c
           where c.enabled and c.token_expires_on is not null and c.token_expires_on <= _today + 14
          union all
          select m.key, (m.value ->> 'expires')::date - _today,
                 jsonb_build_object('kind', 'memory', 'name', m.key, 'expires', (m.value ->> 'expires')::date,
                                    'days_left', (m.value ->> 'expires')::date - _today)
            from ops.memory m
           where m.scope = 'team' and m.key like 'token.%'
             and jsonb_typeof(m.value) = 'object'
             and coalesce(m.value ->> 'expires', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
             and (m.value ->> 'expires')::date <= _today + 14
        ) x), '[]'::jsonb));
  perform ops.task_create('reliability.check', _facts, null, _key);
  return 1;
end$$;

insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('reliability-daily', 'reliability', 'scan_reliability', 60,
   'Once a day (IST): health checks, paused and failing agents and jobs, lost emails, backups and tokens that end soon.')
on conflict (key) do update
  set agent = excluded.agent, fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;
delete from ops.scanners where key = 'reliability-weekly';
update ops.agents
   set job = 'Daily health check: failing and paused agents and jobs, lost emails, backups, sign-ins and tokens that end soon.'
 where key = 'reliability';
update ops.task_types
   set description = 'The Reliability agent''s daily health check (no model): a report for the superadmin when something needs a look.'
 where key = 'reliability.check';

-- ---------------------------------------------------------------------------
-- The clock's tick: the Orchestrator's daily runs, after the audit and the scanners
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema ops from public, anon, authenticated;
grant execute on function ops.agent_routes(), ops.agent_waits(text, text), ops.hub_capacity_save(jsonb), ops.llm_live_reserve()
  to content_service;
revoke execute on function learn.draft_touch(uuid[]) from public, anon, authenticated;
grant execute on function learn.draft_touch(uuid[]) to content_service;
revoke execute on function public.ops_hub_capacity() from public, anon;
grant execute on function public.ops_hub_capacity() to authenticated;
revoke execute on function public.ops_svc_agent_routes() from public, anon, authenticated;
grant execute on function public.ops_svc_agent_routes() to service_role;
revoke execute on function public.ops_admin_routes(), public.ops_admin_agent_models(), public.ops_agent_route_set(text, text)
  from public, anon;
grant execute on function public.ops_admin_routes(), public.ops_admin_agent_models(), public.ops_agent_route_set(text, text)
  to authenticated;
