-- Phase 0 of the agent-run academy (docs/automation/clock-and-health.md): a clock outside GitHub, and health checks
-- that look at results instead of "the job ran".
--   ops.clock_jobs     which GitHub workflow is due, and when; the clock claims due jobs in one transaction
--   ops.beats          the last result of things the database can't see itself (clock, model route, backup, restore)
--   ops.health_checks  alert state per check; the checks themselves are computed live by ops.health_eval()
--   public.ops_svc_*   what the website's server may do for the clock (service_role only)
-- No agent gains autonomy here: the same agents do the same work, and outward work still waits for the superadmin.

create table if not exists ops.beats (
  key        text primary key check (key ~ '^[a-z][a-z0-9:-]{1,39}$'),
  ok         boolean not null,
  detail     text check (char_length(detail) <= 300),
  value      bigint,
  last_at    timestamptz not null default now(),
  last_ok_at timestamptz
);

create table if not exists ops.clock_jobs (
  key             text primary key check (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  workflow        text not null check (workflow ~ '^[a-z][a-z0-9-]{1,60}\.yml$'),
  inputs          jsonb not null default '{}'::jsonb check (jsonb_typeof(inputs) = 'object'),
  -- Either every N minutes, or daily at an IST time (on one weekday if set, 0 = Sunday).
  every_minutes   integer check (every_minutes between 5 and 10080),
  daily_at        time,
  weekday         smallint check (weekday between 0 and 6),
  -- Start only while this kind of work waits (ops.clock_waiting). Null = always.
  needs           text check (needs in ('email', 'posts', 'videos', 'drafts')),
  enabled         boolean not null default true,
  -- A new job waits for its next slot instead of starting at once.
  last_started_at timestamptz not null default now(),
  prev_started_at timestamptz,
  retry_at        timestamptz,
  last_error      text check (char_length(last_error) <= 300),
  check ((every_minutes is null) <> (daily_at is null)),
  check (weekday is null or daily_at is not null)
);

insert into ops.clock_jobs (key, workflow, inputs, every_minutes, daily_at, weekday, needs) values
  ('email',          'notify-email.yml',   '{}',                           5,    null,    null, 'email'),
  ('news',           'content-ingest.yml', '{"job":"all"}',                240,  null,    null, null),
  ('posts-draft',    'content-brand.yml',  '{"job":"brand-draft"}',        null, '05:30', null, null),
  ('posts-publish',  'content-brand.yml',  '{"job":"brand-publish"}',      15,   null,    null, 'posts'),
  ('video-render',   'content-video.yml',  '{"job":"video-render"}',       240,  null,    null, null),
  ('video-publish',  'content-video.yml',  '{"job":"video-publish"}',      15,   null,    null, 'videos'),
  ('video-cleanup',  'content-video.yml',  '{"job":"video-cleanup"}',      null, '03:00', null, null),
  ('research-find',  'content-video.yml',  '{"job":"research-find"}',      null, '05:50', null, null),
  ('video-insights', 'content-video.yml',  '{"job":"video-insights"}',     null, '06:10', null, null),
  ('course-drafts',  'ops-learning.yml',   '{"job":"drafts-and-tutor"}',   15,   null,    null, 'drafts'),
  ('nudges',         'ops-learning.yml',   '{"job":"learner-nudges"}',     null, '10:30', null, null),
  ('digest',         'ops-digest.yml',     '{}',                           null, '08:00', null, null),
  ('audit',          'ops-agents.yml',     '{"job":"audit"}',              null, '09:00', null, null),
  ('plan-week',      'ops-plan.yml',       '{}',                           null, '18:00', 0,    null),
  ('backup',         'db-backup.yml',      '{}',                           null, '02:00', null, null)
on conflict (key) do nothing;

create table if not exists ops.health_checks (
  key           text primary key,
  ok            boolean not null,
  detail        text,
  failing_since timestamptz,
  alerted_at    timestamptz,
  checked_at    timestamptz not null default now()
);

alter table ops.beats enable row level security;
alter table ops.clock_jobs enable row level security;
alter table ops.health_checks enable row level security;
revoke all on ops.beats, ops.clock_jobs, ops.health_checks from public, anon, authenticated;

create or replace function ops.beat(_key text, _ok boolean, _detail text default null, _value bigint default null)
returns void
language sql security definer
set search_path = ''
as $$
  insert into ops.beats as b (key, ok, detail, value, last_at, last_ok_at)
  values (_key, _ok, left(_detail, 300), _value, now(), case when _ok then now() end)
  on conflict (key) do update
    set ok = excluded.ok, detail = excluded.detail, last_at = excluded.last_at,
        -- The value of the last good result (for a backup, its size: the next one is compared with it).
        value = case when excluded.ok then coalesce(excluded.value, b.value) else b.value end,
        last_ok_at = coalesce(excluded.last_ok_at, b.last_ok_at);
$$;

-- What waits for a job, so the clock starts a runner only when there is something to do.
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
    else false end;
$$;

-- Is this job due now? Daily jobs that were missed (clock down) run once when the clock is back.
create or replace function ops.clock_due(_j ops.clock_jobs)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _local timestamp := now() at time zone 'Asia/Kolkata';
  _slot timestamp;
begin
  if not _j.enabled or _j.retry_at > now() then
    return false;
  end if;
  if _j.every_minutes is not null then
    -- One minute of slack, so a tick that lands a few seconds early doesn't skip a whole round.
    if _j.last_started_at > now() - make_interval(mins => _j.every_minutes) + interval '1 minute' then
      return false;
    end if;
  else
    _slot := date_trunc('day', _local) + _j.daily_at;
    if _j.weekday is not null then
      _slot := _slot - make_interval(days => ((extract(dow from _slot)::int - _j.weekday + 7) % 7));
      if _slot > _local then _slot := _slot - interval '7 days'; end if;
    elsif _slot > _local then
      _slot := _slot - interval '1 day';
    end if;
    if _j.last_started_at >= (_slot at time zone 'Asia/Kolkata') then
      return false;
    end if;
  end if;
  return _j.needs is null or ops.clock_waiting(_j.needs);
end$$;

-- The checks. Each looks at a result a person would notice, never at whether a job ran.
create or replace function ops.health_eval()
returns table (key text, label text, ok boolean, detail text)
language sql stable security definer
set search_path = ''
as $$
  with b as (select * from ops.beats),
  help as (select count(*)::int n, min(t.created_at) oldest from ops.tasks t
            where t.state in ('queued', 'running') and t.created_at < now() - interval '1 hour'),
  tutor as (select count(*)::int n from learn.questions q
             where q.status in ('queued', 'thinking') and q.created_at < now() - interval '1 hour'),
  mail as (select count(*)::int n from notify.outbox o
            where o.status in ('pending', 'processing') and o.available_at < now() - interval '30 minutes'),
  dead as (select count(*)::int n from notify.outbox o
            where o.status = 'dead' and o.created_at > now() - interval '7 days'),
  news as (select (select max(i.fetched_at) from content.news_items i) as newest,
                  exists (select 1 from content.sources s where s.enabled)
                  and exists (select 1 from ops.agents a where a.key = 'scout' and a.enabled) as wanted),
  bad as (select count(*)::int n, string_agg(a.name, ', ' order by a.position) names from ops.agents a
           where a.built and a.enabled and (a.stopped_at is not null or a.consecutive_failures >= 2)),
  starts as (select count(*)::int n, min(j.last_error) err from ops.clock_jobs j where j.enabled and j.last_error is not null)
  select 'clock', 'The clock is ticking',
         coalesce((select b.last_at > now() - interval '15 minutes' from b where b.key = 'clock'), false),
         coalesce((select 'last tick ' || to_char(b.last_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST' from b where b.key = 'clock'),
                  'not set up yet')
  union all
  select 'starts', 'The clock can start GitHub jobs', n = 0,
         case when n = 0 then null else n || ' job(s) could not start: ' || err end from starts
  union all
  select 'private-model', 'The private model route answers',
         coalesce((select b.ok and b.last_ok_at > now() - interval '7 hours' from b where b.key = 'route:hub-private'), false),
         coalesce((select coalesce(b.detail, case when b.last_ok_at > now() - interval '7 hours' then null else 'no recent test' end)
                     from b where b.key = 'route:hub-private'), 'not tested yet')
  union all
  select 'help', 'Help requests are picked up within an hour', n = 0,
         case when n = 0 then null else n || ' waiting for an agent' end from help
  union all
  select 'tutor', 'Tutor questions are answered within an hour', n = 0,
         case when n = 0 then null else n || ' waiting' end from tutor
  union all
  select 'email', 'Emails go out within 30 minutes', mail.n = 0 and dead.n = 0,
         nullif(concat_ws(', ', case when mail.n > 0 then mail.n || ' waiting' end,
                                case when dead.n > 0 then dead.n || ' gave up this week' end), '') from mail, dead
  union all
  select 'news', 'New AI news arrives', not wanted or coalesce(newest > now() - interval '8 hours', false),
         case when not wanted then 'switched off'
              when newest is null then 'none yet'
              when newest > now() - interval '8 hours' then null
              else 'newest is from ' || to_char(newest at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST' end from news
  union all
  select 'agents', 'No agent keeps failing', n = 0, names from bad
  union all
  select 'backup', 'A backup was saved in the last day',
         coalesce((select b.ok and b.last_ok_at > now() - interval '26 hours' from b where b.key = 'backup'), false),
         coalesce((select coalesce(b.detail, 'last good backup ' || to_char(b.last_ok_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST')
                     from b where b.key = 'backup'), 'no backup yet')
  union all
  select 'restore', 'A backup was restored and checked this month',
         coalesce((select b.ok and b.last_ok_at > now() - interval '35 days' from b where b.key = 'restore'), false),
         coalesce((select coalesce(b.detail, 'last good restore ' || to_char(b.last_ok_at at time zone 'Asia/Kolkata', 'DD Mon'))
                     from b where b.key = 'restore'), 'never tried');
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

-- GitHub refused to start these jobs: give the claim back and try again in 10 minutes.
create or replace function ops.clock_undo(_keys text[], _error text)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer;
begin
  update ops.clock_jobs j
     set last_started_at = coalesce(j.prev_started_at, j.last_started_at),
         retry_at = now() + interval '10 minutes', last_error = left(coalesce(nullif(_error, ''), 'failed'), 300)
   where j.key = any (_keys);
  get diagnostics _n = row_count;
  return _n;
end$$;

-- ---------------------------------------------------------------------------
-- The website's server (service_role) for the clock: ticks, and the text agents' work.
-- The same ops.* and learn.* functions the GitHub worker uses, limited to the agents that run in the website.
-- ---------------------------------------------------------------------------
create or replace function ops.web_agent(_agent text)
returns text
language plpgsql immutable
set search_path = ''
as $$
begin
  if _agent is null or _agent not in ('dispatcher', 'support-desk', 'quality-gate', 'tutor') then
    raise exception 'agent % does not run in the website', _agent using errcode = '42501';
  end if;
  return _agent;
end$$;

create or replace function public.ops_svc_tick(_dispatch boolean, _alert boolean)
returns jsonb language sql security definer set search_path = ''
as $$ select ops.clock_tick(_dispatch, _alert) $$;

create or replace function public.ops_svc_clock_undo(_keys text[], _error text)
returns integer language sql security definer set search_path = ''
as $$ select ops.clock_undo(_keys, _error) $$;

create or replace function public.ops_svc_clock_ok()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select b.last_at > now() - interval '15 minutes' from ops.beats b where b.key = 'clock'), false) $$;

create or replace function public.ops_svc_route_result(_ok boolean, _detail text)
returns void language sql security definer set search_path = ''
as $$ select ops.beat('route:hub-private', _ok, _detail) $$;

create or replace function public.ops_svc_run_start(_agent text, _job text)
returns bigint language sql security definer set search_path = ''
as $$ select ops.run_start(ops.web_agent(_agent), _job) $$;

create or replace function public.ops_svc_run_finish(_run bigint, _ok boolean, _items integer, _error text)
returns void language sql security definer set search_path = ''
as $$ select ops.run_finish(_run, _ok, _items, _error) $$;

create or replace function public.ops_svc_task_claim(_agent text, _limit integer)
returns table (id bigint, type text, input jsonb, attempts smallint, parent_id bigint, root_id bigint)
language sql security definer set search_path = ''
as $$ select * from ops.task_claim(ops.web_agent(_agent), _limit) $$;

create or replace function public.ops_svc_task_context(_task bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$ select ops.task_context(_task) $$;

create or replace function public.ops_svc_task_finish(_task bigint, _output jsonb, _handoffs jsonb, _memory jsonb)
returns bigint[] language sql security definer set search_path = ''
as $$ select ops.task_finish(_task, _output, _handoffs, _memory) $$;

create or replace function public.ops_svc_task_fail(_task bigint, _error text)
returns text language sql security definer set search_path = ''
as $$ select ops.task_fail(_task, _error) $$;

create or replace function public.ops_svc_question_claim(_limit integer)
returns table (id uuid, question text, course_title text, lesson_title text, context jsonb, attempt smallint)
language sql security definer set search_path = ''
as $$ select * from learn.question_claim(_limit) $$;

create or replace function public.ops_svc_question_save(_id uuid, _answer text, _confident boolean, _sources uuid[])
returns text language sql security definer set search_path = ''
as $$ select learn.question_save(_id, _answer, _confident, _sources) $$;

create or replace function public.ops_svc_question_failed(_id uuid, _error text)
returns text language sql security definer set search_path = ''
as $$ select learn.question_failed(_id, _error) $$;

-- Admin > Agent team: every check with its state.
create or replace function public.ops_admin_health()
returns table (key text, label text, ok boolean, detail text, failing_since timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.key, e.label, e.ok, e.detail, case when e.ok then null else h.failing_since end
    from ops.health_eval() e left join ops.health_checks h on h.key = e.key
   order by e.ok, e.label;
end$$;

-- The inbox gains one line: health checks that fail (computed live, so it works even when the clock has stopped).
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
    select 'help-open', 'todo', 'Help requests waiting for an answer', count(*)::int, min(h.created_at), '/admin/help'
      from ops.tickets h where h.status = 'open'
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
    select 'health', 'problem', 'Health checks failing', count(*)::int, null::timestamptz, '/admin/team'
      from ops.health_eval() e where not e.ok
    union all
    select 'agents-stopped', 'problem', 'Agents that stopped after failing', count(*)::int, min(a.stopped_at), '/admin/team'
      from ops.agents a where a.stopped_at is not null
  ) i (key, kind, label, count, oldest_at, href)
  where i.count > 0
  order by case i.kind when 'approve' then 1 when 'todo' then 2 else 3 end, i.key;
$$;

revoke execute on all functions in schema ops from public, anon, authenticated;
revoke execute on function
  public.ops_svc_tick(boolean, boolean),
  public.ops_svc_clock_undo(text[], text),
  public.ops_svc_clock_ok(),
  public.ops_svc_route_result(boolean, text),
  public.ops_svc_run_start(text, text),
  public.ops_svc_run_finish(bigint, boolean, integer, text),
  public.ops_svc_task_claim(text, integer),
  public.ops_svc_task_context(bigint),
  public.ops_svc_task_finish(bigint, jsonb, jsonb, jsonb),
  public.ops_svc_task_fail(bigint, text),
  public.ops_svc_question_claim(integer),
  public.ops_svc_question_save(uuid, text, boolean, uuid[]),
  public.ops_svc_question_failed(uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.ops_svc_tick(boolean, boolean),
  public.ops_svc_clock_undo(text[], text),
  public.ops_svc_clock_ok(),
  public.ops_svc_route_result(boolean, text),
  public.ops_svc_run_start(text, text),
  public.ops_svc_run_finish(bigint, boolean, integer, text),
  public.ops_svc_task_claim(text, integer),
  public.ops_svc_task_context(bigint),
  public.ops_svc_task_finish(bigint, jsonb, jsonb, jsonb),
  public.ops_svc_task_fail(bigint, text),
  public.ops_svc_question_claim(integer),
  public.ops_svc_question_save(uuid, text, boolean, uuid[]),
  public.ops_svc_question_failed(uuid, text)
  to service_role;
revoke execute on function public.ops_admin_health() from public, anon;
grant execute on function public.ops_admin_health() to authenticated;
