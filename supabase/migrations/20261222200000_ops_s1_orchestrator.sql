-- =============================================================================
-- Agent team, stage S1: the orchestrator. Plan: docs/automation/agent-team.md.
--
-- * ops.agents lists every agent of the team (built or not yet built), with an
--   on/off switch. The worker (role content_service) asks ops.run_start before
--   each job and reports back with ops.run_finish; a paused or stopped agent's
--   jobs don't run. After 3 failed runs in a row an agent stops itself and
--   shows up in the inbox and the daily digest.
-- * ops.inbox_items() is the one list of everything that waits for the owner:
--   posts and videos to approve, payout requests, assignments to grade, failed
--   posts and uploads, channel problems, tokens about to end, stopped agents.
-- * ops.send_digest() emails every admin one summary a day (notify.outbox),
--   and, when the owner wants it, replaces the separate review emails.
--
-- Admins use public.ops_admin_*, which re-check has_role('admin') and write
-- audit_log. The digest starts switched off. Idempotent: safe to re-run.
-- =============================================================================

create schema if not exists ops;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists ops.settings (
  id                          boolean primary key default true check (id),
  -- One email to every admin at about 08:00 IST listing what waits in the inbox.
  digest_enabled              boolean not null default false,
  -- While the digest is on, skip the separate "posts/videos ready for review" emails.
  digest_replaces_review_mail boolean not null default true,
  last_digest_on              date,
  updated_by                  uuid,
  updated_at                  timestamptz not null default now()
);
insert into ops.settings default values on conflict do nothing;

create table if not exists ops.agents (
  key                  text primary key check (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  name                 text not null check (char_length(name) between 2 and 60),
  squad                text not null check (squad in ('control', 'marketing', 'learning', 'business')),
  job                  text not null check (char_length(job) between 5 and 300),
  -- false = planned in a later stage; listed so the owner sees the whole team.
  built                boolean not null default false,
  enabled              boolean not null default true,
  -- Set when the agent stops itself after repeated failures; cleared when the owner turns it back on.
  stopped_at           timestamptz,
  consecutive_failures smallint not null default 0 check (consecutive_failures >= 0),
  last_run_at          timestamptz,
  last_ok_at           timestamptz,
  last_error           text check (char_length(last_error) <= 500),
  position             smallint not null default 0,
  updated_at           timestamptz not null default now()
);

create table if not exists ops.agent_runs (
  id          bigint generated always as identity primary key,
  agent_key   text not null references ops.agents (key) on delete cascade,
  job         text not null check (job ~ '^[a-z][a-z0-9-]{1,39}$'),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  ok          boolean,
  items       integer check (items >= 0),
  error       text check (char_length(error) <= 500)
);
create index if not exists agent_runs_agent_idx on ops.agent_runs (agent_key, started_at desc);

-- The whole team. Text is shown on the Agent team page; keep it in step with
-- packages/shared/src/agents.ts (which maps worker jobs to these keys).
insert into ops.agents (key, name, squad, job, built, position) values
  ('orchestrator',     'Orchestrator',            'control',   'Keeps the inbox, sends the daily digest, stops agents that keep failing.', true, 10),
  ('scout',            'Scout',                   'marketing', 'Collects AI news every 4 hours, groups the same story, ranks it.', true, 20),
  ('planner',          'Planner',                 'marketing', 'Writes next week''s content calendar for every channel.', false, 30),
  ('writer',           'Writer',                  'marketing', 'Summaries, video scripts, LinkedIn and Instagram posts.', true, 40),
  -- Image cards are drawn inside the Publisher's run today, so the Designer gets its own run (and switch) with carousels.
  ('designer',         'Designer',                'marketing', 'Branded image cards (drawn in the Publisher''s run today); later carousels, thumbnails, covers.', false, 50),
  ('video-producer',   'Video producer',          'marketing', 'Makes 9:16 news videos with AI voice, captions and a quality check.', true, 60),
  ('publisher',        'Publisher',               'marketing', 'Posts approved items to LinkedIn, Instagram and YouTube at their time.', true, 70),
  ('community',        'Community manager',       'marketing', 'Sorts comments and drafts replies for approval.', false, 80),
  ('analyst',          'Analyst',                 'marketing', 'Reads views and reach of posted videos every morning (C4); later sign-ups from tracked links and a weekly report.', true, 90),
  ('email-marketer',   'Email marketer',          'marketing', 'Welcome, nurture and reminder emails, newsletter.', false, 100),
  ('course-assistant', 'Course builder assistant','learning',  'Turns an outline into lesson, slide and quiz drafts; captions recordings.', false, 110),
  ('tutor',            'Tutor',                   'learning',  'Answers learners from course material and hands the rest to the owner.', false, 120),
  ('learner-success',  'Learner success',         'learning',  'Nudges quiet learners, exam reminders, certificate share cards.', false, 130),
  ('finance-clerk',    'Sales and finance clerk', 'business',  'Suggests payment matches, prepares GST exports and payout batches.', false, 140),
  ('reliability',      'Ops and reliability',     'business',  'Weekly health check: failed jobs, token dates, backups.', false, 150)
on conflict (key) do update
  set name = excluded.name, squad = excluded.squad, job = excluded.job, built = excluded.built, position = excluded.position;

-- ---------------------------------------------------------------------------
-- Worker API (content_service only)
-- ---------------------------------------------------------------------------

-- Returns a run id, or null when the agent is switched off or stopped (the job is skipped).
create or replace function ops.run_start(_agent text, _job text)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  _id bigint;
begin
  if not exists (select 1 from ops.agents a where a.key = _agent and a.built and a.enabled and a.stopped_at is null) then
    if not exists (select 1 from ops.agents a where a.key = _agent) then
      raise exception 'unknown agent %', _agent using errcode = '22023';
    end if;
    return null;
  end if;
  insert into ops.agent_runs (agent_key, job) values (_agent, _job) returning id into _id;
  update ops.agents set last_run_at = now(), updated_at = now() where key = _agent;
  -- Keep 60 days of runs.
  delete from ops.agent_runs where agent_key = _agent and started_at < now() - interval '60 days';
  return _id;
end$$;

create or replace function ops.run_finish(_run bigint, _ok boolean, _items integer default null, _error text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _agent text;
  _fails smallint;
begin
  update ops.agent_runs
     set finished_at = now(), ok = _ok, items = greatest(_items, 0),
         error = case when _ok then null else left(coalesce(_error, 'failed'), 500) end
   where id = _run and finished_at is null
  returning agent_key into _agent;
  if _agent is null then
    return;
  end if;
  if _ok then
    update ops.agents set consecutive_failures = 0, last_ok_at = now(), last_error = null, updated_at = now()
     where key = _agent;
  else
    update ops.agents
       set consecutive_failures = least(consecutive_failures + 1, 1000),
           last_error = left(coalesce(_error, 'failed'), 500),
           updated_at = now()
     where key = _agent
    returning consecutive_failures into _fails;
    if _fails >= 3 then
      update ops.agents set stopped_at = coalesce(stopped_at, now()) where key = _agent;
    end if;
  end if;
end$$;

-- Everything that waits for the owner, one row per kind, only kinds with something in them.
-- kind: approve = needs a yes or no; todo = work only a person does; problem = something is wrong.
create or replace function ops.inbox_items()
returns table (key text, kind text, label text, count integer, oldest_at timestamptz, href text)
language sql stable security definer
set search_path = ''
as $$
  select * from (
    select 'brand-review', 'approve', 'LinkedIn and Instagram posts to approve', count(*)::int, min(p.created_at), '/admin/content/brand'
      from content.brand_posts p where p.status = 'review' and p.scheduled_for > now()
    union all
    select 'video-review', 'approve', 'News videos to approve (Reels and Shorts)', count(*)::int, min(v.updated_at), '/admin/content/videos'
      from content.videos v where v.status = 'review'
    union all
    select 'payouts', 'approve', 'Affiliate payout requests', count(*)::int, min(p.requested_at), '/admin/referrals'
      from public.payouts p where p.status = 'requested'
    union all
    select 'grading', 'todo', 'Assignments waiting for a grade', count(*)::int, min(s.submitted_at), '/instructor'
      from public.assignment_submissions s where s.status = 'submitted'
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

-- Emails every admin one summary of the inbox, once per IST day. Returns emails queued.
create or replace function ops.send_digest()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _today date := (now() at time zone 'Asia/Kolkata')::date;
  _items jsonb;
  _stopped jsonb;
  _sent integer := 0;
  _r record;
begin
  if not (select s.digest_enabled from ops.settings s) or to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is null then
    return 0;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'label', i.label, 'count', i.count)), '[]'::jsonb)
    into _items from ops.inbox_items() i;
  select coalesce(jsonb_agg(a.name order by a.position), '[]'::jsonb)
    into _stopped from ops.agents a where a.stopped_at is not null;
  for _r in
    select distinct u.id, u.email
      from auth.users u join public.user_roles r on r.user_id = u.id
     where r.role = 'admin' and u.email is not null
  loop
    perform notify.enqueue(
      'ops-digest:' || _today || ':' || _r.id,
      'ops.daily_digest', 'email', _r.email, 'ops_daily_digest',
      jsonb_build_object('items', _items, 'stopped', _stopped, 'date', _today));
    _sent := _sent + 1;
  end loop;
  update ops.settings set last_digest_on = _today;
  return _sent;
end$$;

-- True while the digest is on and replaces the separate review emails.
create or replace function ops.review_mail_paused()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select s.digest_enabled and s.digest_replaces_review_mail from ops.settings s), false);
$$;

-- ---------------------------------------------------------------------------
-- The two review emails from track C now step aside while the digest covers them.
-- Same bodies as in 20261219100000 and 20261220100000, plus the first check.
-- ---------------------------------------------------------------------------
create or replace function content.brand_notify_review()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer;
  _sent integer := 0;
  _r record;
begin
  if to_regprocedure('ops.review_mail_paused()') is not null and ops.review_mail_paused() then
    return 0;
  end if;
  select count(*) into _n from content.brand_posts where status = 'review' and scheduled_for > now();
  if _n = 0 or to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is null then
    return 0;
  end if;
  for _r in
    select distinct u.id, u.email
      from auth.users u join public.user_roles r on r.user_id = u.id
     where r.role = 'admin' and u.email is not null
  loop
    perform notify.enqueue(
      'brand-review:' || (now() at time zone 'Asia/Kolkata')::date || ':' || _r.id,
      'content.brand_review_ready', 'email', _r.email, 'brand_review_ready', jsonb_build_object('count', _n));
    _sent := _sent + 1;
  end loop;
  return _sent;
end$$;

create or replace function content.video_notify_review()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer;
  _sent integer := 0;
  _r record;
begin
  if to_regprocedure('ops.review_mail_paused()') is not null and ops.review_mail_paused() then
    return 0;
  end if;
  select count(*) into _n from content.videos where status = 'review';
  if _n = 0 or to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is null then
    return 0;
  end if;
  for _r in
    select distinct u.id, u.email
      from auth.users u join public.user_roles r on r.user_id = u.id
     where r.role = 'admin' and u.email is not null
  loop
    perform notify.enqueue(
      'video-review:' || (now() at time zone 'Asia/Kolkata')::date || ':' || _r.id,
      'content.video_review_ready', 'email', _r.email, 'video_review_ready', jsonb_build_object('count', _n));
    _sent := _sent + 1;
  end loop;
  return _sent;
end$$;

-- ---------------------------------------------------------------------------
-- Admin API (public, so PostgREST exposes it; each call re-checks the admin role)
-- ---------------------------------------------------------------------------
create or replace function public.ops_admin_inbox()
returns table (key text, kind text, label text, count integer, oldest_at timestamptz, href text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select * from ops.inbox_items();
end$$;

create or replace function public.ops_admin_team()
returns table (key text, name text, squad text, job text, built boolean, enabled boolean, stopped_at timestamptz,
               consecutive_failures smallint, last_run_at timestamptz, last_ok_at timestamptz, last_error text,
               runs_7d integer, failed_7d integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select a.key, a.name, a.squad, a.job, a.built, a.enabled, a.stopped_at, a.consecutive_failures,
           a.last_run_at, a.last_ok_at, a.last_error,
           (select count(*)::int from ops.agent_runs r where r.agent_key = a.key and r.started_at > now() - interval '7 days'),
           (select count(*)::int from ops.agent_runs r where r.agent_key = a.key and r.started_at > now() - interval '7 days'
                                                          and r.ok is false)
      from ops.agents a
     order by a.position, a.key;
end$$;

create or replace function public.ops_admin_runs(_agent text default null, _limit integer default 50)
returns table (id bigint, agent_key text, job text, started_at timestamptz, finished_at timestamptz, ok boolean,
               items integer, error text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select r.id, r.agent_key, r.job, r.started_at, r.finished_at, r.ok, r.items, r.error
      from ops.agent_runs r
     where _agent is null or r.agent_key = _agent
     order by r.started_at desc
     limit least(greatest(coalesce(_limit, 50), 1), 200);
end$$;

-- Turn an agent on or off. Turning a stopped agent on clears the stop and its failure count.
create or replace function public.ops_admin_set_agent(_key text, _enabled boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before jsonb;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object('enabled', enabled, 'stopped_at', stopped_at, 'built', built)
    into _before from ops.agents where key = _key for update;
  if _before is null then
    raise exception 'agent not found' using errcode = 'P0002';
  end if;
  if not (_before ->> 'built')::boolean then
    raise exception 'This agent isn''t built yet' using errcode = '55000';
  end if;
  update ops.agents
     set enabled = _enabled,
         stopped_at = case when _enabled then null else stopped_at end,
         consecutive_failures = case when _enabled then 0 else consecutive_failures end,
         updated_at = now()
   where key = _key;
  perform public.write_audit('ops.agent_switched', 'ops_agent', _key, _before - 'built',
    jsonb_build_object('enabled', _enabled));
end$$;

create or replace function public.ops_admin_settings()
returns table (digest_enabled boolean, digest_replaces_review_mail boolean, last_digest_on date)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select s.digest_enabled, s.digest_replaces_review_mail, s.last_digest_on from ops.settings s;
end$$;

create or replace function public.ops_admin_save_settings(_digest_enabled boolean, _replace_review_mail boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before jsonb;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if _digest_enabled is null or _replace_review_mail is null then
    raise exception 'Both settings are needed' using errcode = '23502';
  end if;
  select jsonb_build_object('digest_enabled', digest_enabled, 'digest_replaces_review_mail', digest_replaces_review_mail)
    into _before from ops.settings for update;
  update ops.settings
     set digest_enabled = _digest_enabled, digest_replaces_review_mail = _replace_review_mail,
         updated_by = auth.uid(), updated_at = now();
  perform public.write_audit('ops.settings_saved', 'ops_settings', 'settings', _before,
    jsonb_build_object('digest_enabled', _digest_enabled, 'digest_replaces_review_mail', _replace_review_mail));
end$$;

-- ---------------------------------------------------------------------------
-- Access: nobody reads the ops tables directly; the worker and admins go through the functions above.
-- ---------------------------------------------------------------------------
alter table ops.settings enable row level security;
alter table ops.agents enable row level security;
alter table ops.agent_runs enable row level security;
revoke all on all tables in schema ops from public, anon, authenticated;
revoke all on schema ops from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'content_service') then
    create role content_service nologin;
  end if;
end$$;
grant usage on schema ops to content_service;

revoke execute on all functions in schema ops from public, anon, authenticated;
grant execute on function
  ops.run_start(text, text),
  ops.run_finish(bigint, boolean, integer, text),
  ops.send_digest()
  to content_service;

revoke execute on function
  public.ops_admin_inbox(),
  public.ops_admin_team(),
  public.ops_admin_runs(text, integer),
  public.ops_admin_set_agent(text, boolean),
  public.ops_admin_settings(),
  public.ops_admin_save_settings(boolean, boolean)
  from public, anon;
grant execute on function
  public.ops_admin_inbox(),
  public.ops_admin_team(),
  public.ops_admin_runs(text, integer),
  public.ops_admin_set_agent(text, boolean),
  public.ops_admin_settings(),
  public.ops_admin_save_settings(boolean, boolean)
  to authenticated;
