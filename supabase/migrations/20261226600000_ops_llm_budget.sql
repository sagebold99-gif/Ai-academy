-- The day's model budget (docs/automation/llm-budget.md).
--
-- The academy's app on the LLM hub may make 500 model calls per UTC day (the hub resets at 00:00 UTC). This
-- migration splits that allowance between teams so it gets used every day, mostly by marketing and learning
-- content, while a share stays back for live work (the tutor answering learners and the help desk):
--
-- * ops.llm_budgets: one row per team with its daily calls. The live team is never stopped.
-- * ops.llm_jobs: which job tag (the X-Hub-Job the worker sends) belongs to which team.
-- * ops.llm_spend: calls counted per UTC day and team. The worker counts each call it hands the hub.
-- * ops.llm_left(tag): how many calls that job's team has left today. The worker sizes its batches by it.
-- * learn.draft_fill(n): queues lesson-notes and quiz drafts for published lessons that have none yet, into the
--   same review queue instructors already use (Admin > Learning). Nothing is published: an admin accepts each draft.
--
-- Nothing here sends, posts or publishes anything. Idempotent: safe to re-run.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists ops.llm_budgets (
  team        text primary key check (team ~ '^[a-z][a-z0-9-]{1,29}$'),
  label       text not null check (char_length(label) between 1 and 80),
  daily_calls integer not null check (daily_calls between 0 and 5000),
  -- Live work (tutor, help desk) is counted but never stopped.
  live        boolean not null default false,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

insert into ops.llm_budgets (team, label, daily_calls, live) values
  ('live', 'Tutor and help desk (kept back, never stopped)', 150, true),
  ('marketing', 'Marketing and news', 180, false),
  ('learning', 'Learning content', 140, false),
  ('other', 'Everything else', 30, false)
on conflict (team) do nothing;

create table if not exists ops.llm_jobs (
  tag  text primary key check (tag ~ '^[a-z][a-z0-9-]{1,39}$'),
  team text not null references ops.llm_budgets (team)
);

insert into ops.llm_jobs (tag, team) values
  -- Live work: people waiting for an answer, and the checks on that chain.
  ('tutor-answer', 'live'), ('tutor-instant', 'live'), ('support-reply', 'live'), ('dispatch', 'live'),
  ('quality-check', 'live'), ('safety-screen', 'live'), ('health-probe', 'live'),
  -- Marketing and news.
  ('summarise', 'marketing'), ('research-plan', 'marketing'), ('brand-draft', 'marketing'), ('video-render', 'marketing'),
  ('community', 'marketing'), ('email-draft', 'marketing'),
  -- Learning content.
  ('course-draft', 'learning'), ('assessment-draft', 'learning'), ('curriculum-review', 'learning'),
  ('grading-draft', 'learning'), ('instructor-check', 'learning'),
  -- Everything else.
  ('admissions-suggest', 'other')
on conflict (tag) do nothing;

create table if not exists ops.llm_spend (
  day   date not null,
  team  text not null references ops.llm_budgets (team),
  calls integer not null default 0 check (calls >= 0),
  primary key (day, team)
);

revoke all on ops.llm_budgets, ops.llm_jobs, ops.llm_spend from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Worker API (content_service)
-- ---------------------------------------------------------------------------

-- The hub's day: a UTC date.
create or replace function ops.llm_today()
returns date
language sql stable
set search_path = ''
as $$ select (now() at time zone 'utc')::date $$;

-- Counts _n calls for the tag's team today. A tag the table doesn't know counts to "other".
create or replace function ops.llm_used(_tag text, _n integer default 1)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _team text;
begin
  if coalesce(_n, 0) <= 0 then
    return;
  end if;
  select j.team into _team from ops.llm_jobs j where j.tag = _tag;
  _team := coalesce(_team, 'other');
  if not exists (select 1 from ops.llm_budgets b where b.team = _team) then
    return;
  end if;
  insert into ops.llm_spend (day, team, calls) values (ops.llm_today(), _team, least(_n, 100000))
  on conflict (day, team) do update set calls = least(ops.llm_spend.calls + excluded.calls, 1000000000);
end$$;

-- Calls the tag's team has left today. Jobs that aren't metered (no model, e.g. the deterministic checks) and live
-- work get a large number: they are never held back.
create or replace function ops.llm_left(_tag text)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select case
           when j.tag is null then 100000
           when b.live then 100000
           else greatest(0, b.daily_calls - coalesce((select s.calls from ops.llm_spend s
                                                        where s.day = ops.llm_today() and s.team = b.team), 0))
         end
    from (select _tag as tag) x
    left join ops.llm_jobs j on j.tag = x.tag
    left join ops.llm_budgets b on b.team = j.team;
$$;

-- ---------------------------------------------------------------------------
-- Learning-content filler: AI drafts for published lessons that have no notes or no quiz yet
-- ---------------------------------------------------------------------------
-- Queues at most _n drafts in learn.drafts, counting drafts already waiting to be written, so the queue never holds
-- more than _n. A lesson gets a filler draft of a kind only once: if an admin rejected one, or one failed, it is not
-- queued again (an admin can still ask for one on Admin > Learning). Quiz lessons with no questions get a quiz draft;
-- every other lesson with no text gets notes. Drafts wait for an admin's review; nothing reaches the course without it.
-- Queues nothing while the Course builder assistant is paused or stopped on Admin > Agent team.
create or replace function learn.draft_fill(_n integer default 10)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _room integer;
  _made integer;
begin
  if not exists (select 1 from ops.agents a
                  where a.key = 'course-assistant' and a.built and a.enabled and a.stopped_at is null) then
    return 0;
  end if;
  _room := least(greatest(coalesce(_n, 0), 0), 50)
         - (select count(*)::int from learn.drafts d where d.status in ('queued', 'writing'));
  if _room <= 0 then
    return 0;
  end if;
  with wanted as (
    select l.course_id, l.id as lesson_id,
           case when l.kind = 'quiz' then 'quiz' else 'notes' end as kind,
           c.published_at, m.position as mpos, l.position as lpos
      from public.lessons l
      join public.courses c on c.id = l.course_id
      join public.course_modules m on m.id = l.module_id
      left join public.lesson_content lc on lc.lesson_id = l.id
     where c.status = 'published'
       and case when l.kind = 'quiz'
                then not exists (select 1 from public.quiz_questions q where q.lesson_id = l.id)
                else coalesce(btrim(lc.body_md), '') = '' end
  ), fresh as (
    select w.* from wanted w
     where not exists (select 1 from learn.drafts d where d.lesson_id = w.lesson_id and d.kind = w.kind)
     order by w.published_at nulls last, w.course_id, w.mpos, w.lpos
     limit _room
  ), ins as (
    insert into learn.drafts (course_id, lesson_id, kind, brief, requested_by)
    select f.course_id, f.lesson_id, f.kind, null, null from fresh f
    on conflict (lesson_id, kind) where status in ('queued', 'writing', 'review') do nothing
    returning 1
  )
  select count(*)::int into _made from ins;
  return _made;
end$$;

-- ---------------------------------------------------------------------------
-- Owner API (public, so the website can read and change it; superadmin only)
-- ---------------------------------------------------------------------------
create or replace function public.ops_llm_budget()
returns table (team text, label text, live boolean, daily_calls integer, used_today integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can see the model budget.' using errcode = '42501';
  end if;
  return query
    select b.team, b.label, b.live, b.daily_calls,
           coalesce((select s.calls from ops.llm_spend s where s.day = ops.llm_today() and s.team = b.team), 0)
      from ops.llm_budgets b
     order by b.live desc, b.daily_calls desc, b.team;
end$$;

create or replace function public.ops_llm_budget_set(_team text, _calls integer)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before integer;
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change the model budget.' using errcode = '42501';
  end if;
  if _calls is null or _calls < 0 or _calls > 5000 then
    raise exception 'Daily calls must be between 0 and 5000' using errcode = '22023';
  end if;
  select b.daily_calls into _before from ops.llm_budgets b where b.team = _team for update;
  if _before is null then
    raise exception 'unknown team' using errcode = 'P0002';
  end if;
  update ops.llm_budgets set daily_calls = _calls, updated_at = now(), updated_by = auth.uid() where team = _team;
  perform public.write_audit('ops.llm_budget_set', 'ops_llm_budget', _team,
    jsonb_build_object('daily_calls', _before), jsonb_build_object('daily_calls', _calls));
end$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function ops.llm_today(), ops.llm_used(text, integer), ops.llm_left(text), learn.draft_fill(integer)
  from public, anon, authenticated;
grant execute on function ops.llm_today(), ops.llm_used(text, integer), ops.llm_left(text), learn.draft_fill(integer)
  to content_service;
revoke execute on function public.ops_llm_budget(), public.ops_llm_budget_set(text, integer) from public, anon;
grant execute on function public.ops_llm_budget(), public.ops_llm_budget_set(text, integer) to authenticated;
