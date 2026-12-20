-- =============================================================================
-- Agent team, stage S2: the Planner and the Analyst's weekly numbers.
-- Plan: docs/automation/agent-team.md; this stage: docs/automation/s2-planner.md.
--
-- * Every Sunday the Planner (worker job plan-week) drafts next week's plan:
--   one work item per LinkedIn and Instagram posting slot (academy fact, AI
--   news or learning tip, with the fact chosen) and one per video slot.
--   The plan also carries the Analyst's numbers for the week before.
-- * The owner approves the week once on Admin > Weekly plan, after dropping
--   slots or adding a short brief to any of them.
-- * Once a week is approved, the existing agents follow it: the Writer drafts
--   each slot with the planned kind, fact and brief and skips dropped slots;
--   the video maker queues only as many videos a day as the plan keeps.
--   Without an approved plan everything works exactly as before.
--
-- Admins use public.ops_admin_plan*, which re-check has_role('admin') and
-- write audit_log. Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists ops.plans (
  id          uuid primary key default gen_random_uuid(),
  week_start  date not null unique check (extract(isodow from week_start) = 1),
  status      text not null default 'review' check (status in ('review', 'approved')),
  -- The Analyst's numbers for the week before this one, saved when the plan is made.
  report      jsonb not null default '{}'::jsonb,
  created_by  uuid,
  decided_by  uuid,
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- One planned piece of work. Its live state is read from the post or video that fills the slot.
create table if not exists ops.work_items (
  id        bigint generated always as identity primary key,
  plan_id   uuid not null references ops.plans (id) on delete cascade,
  channel   text not null check (channel in ('linkedin', 'instagram', 'video')),
  slot_at   timestamptz not null,
  kind      text not null check (kind in ('fact', 'news', 'tip', 'video')),
  fact_id   bigint references content.brand_facts (id) on delete set null,
  -- The owner's note for the writer, for example "mention the 8 Feb cohort".
  brief     text check (char_length(brief) <= 300),
  dropped   boolean not null default false,
  position  smallint not null default 0,
  unique (plan_id, channel, slot_at),
  check ((channel = 'video') = (kind = 'video')),
  check (fact_id is null or kind = 'fact')
);
create index if not exists work_items_slot_idx on ops.work_items (channel, slot_at);

-- ---------------------------------------------------------------------------
-- The Analyst: last week's numbers
-- ---------------------------------------------------------------------------
create or replace function ops.week_report(_from date)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with w as (
    select (_from::timestamp at time zone 'Asia/Kolkata') as a, ((_from + 7)::timestamp at time zone 'Asia/Kolkata') as b
  ), posts as (
    select p.platform, count(*)::int as n
      from content.brand_posts p, w
     where p.status = 'published' and p.published_at >= w.a and p.published_at < w.b
     group by p.platform
  ), vids as (
    select v.id, v.headline, v.published_at,
           coalesce((select sum(m.views) from content.video_metrics m where m.video_id = v.id), 0)::bigint as views
      from content.videos v, w
     where v.status = 'published' and v.published_at >= w.a and v.published_at < w.b
  )
  select jsonb_build_object(
    'from', _from,
    'linkedin_posts', coalesce((select n from posts where platform = 'linkedin'), 0),
    'instagram_posts', coalesce((select n from posts where platform = 'instagram'), 0),
    'videos', (select count(*) from vids),
    'video_views', coalesce((select sum(views) from vids), 0),
    'top_video', (select jsonb_build_object('headline', left(coalesce(headline, ''), 90), 'views', views)
                    from vids where views > 0 order by views desc limit 1),
    'best_hour_ist', (select extract(hour from published_at at time zone 'Asia/Kolkata')::int
                        from vids where views > 0
                       group by 1 order by avg(views) desc limit 1));
$$;

-- ---------------------------------------------------------------------------
-- The Planner
-- ---------------------------------------------------------------------------

-- Makes (or, while in review, remakes) the plan for the week starting _week_start (a Monday, IST).
-- Slots already in the past are left out. Returns the plan id.
create or replace function ops.plan_build(_week_start date, _by uuid default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _plan uuid;
  _status text;
  _c record;
  _d date;
  _i integer;
  _offset integer;
  _kind text;
  _fact bigint;
  _vs content.video_settings;
  _slot time;
  _n integer;
  _at timestamptz;
begin
  if _week_start is null or extract(isodow from _week_start) <> 1 then
    raise exception 'A plan starts on a Monday' using errcode = '22023';
  end if;
  if _week_start < ((now() at time zone 'Asia/Kolkata')::date - 6) then
    raise exception 'That week is over' using errcode = '22023';
  end if;
  select p.id, p.status into _plan, _status from ops.plans p where p.week_start = _week_start for update;
  if _status = 'approved' then
    raise exception 'This week''s plan is approved: reopen it before making it again' using errcode = '55000';
  end if;
  if _plan is null then
    insert into ops.plans (week_start, created_by) values (_week_start, _by) returning id into _plan;
  else
    delete from ops.work_items where plan_id = _plan;
  end if;

  -- Posts: each network keeps the writer's cycle (fact, news, fact, tip) and gets its facts chosen now.
  for _c in select ch.platform, ch.post_days, ch.post_time from content.brand_channels ch order by ch.platform loop
    select count(*) into _offset from content.brand_posts p where p.platform = _c.platform;
    _i := 0;
    for _d in select (_week_start + g)::date from generate_series(0, 6) g loop
      continue when not (extract(isodow from _d)::smallint = any (_c.post_days));
      _at := (_d + _c.post_time) at time zone 'Asia/Kolkata';
      continue when _at <= now();
      _kind := (array['fact', 'news', 'fact', 'tip'])[1 + ((_offset + _i) % 4)];
      _fact := null;
      if _kind = 'fact' then
        select f.id into _fact from content.brand_facts f
         where f.active and (f.use_until is null or f.use_until >= _d)
           and not exists (select 1 from ops.work_items w
                            where w.plan_id = _plan and w.channel = _c.platform and w.fact_id = f.id)
         order by f.times_used, f.last_used_at nulls first, f.id
         limit 1;
        if _fact is null then
          _kind := 'news';
        end if;
      end if;
      insert into ops.work_items (plan_id, channel, slot_at, kind, fact_id, position)
      values (_plan, _c.platform, _at, _kind, _fact, _i);
      _i := _i + 1;
    end loop;
  end loop;

  -- Videos: one item per posting time, up to the daily number in the video settings.
  select * into _vs from content.video_settings;
  if found then
    for _d in select (_week_start + g)::date from generate_series(0, 6) g loop
      _n := 0;
      for _slot in select s from unnest(_vs.slots) s order by s loop
        exit when _n >= _vs.per_day;
        _at := (_d + _slot) at time zone 'Asia/Kolkata';
        if _at > now() then
          insert into ops.work_items (plan_id, channel, slot_at, kind, position) values (_plan, 'video', _at, 'video', _n);
        end if;
        _n := _n + 1;
      end loop;
    end loop;
  end if;

  update ops.plans
     set status = 'review', report = ops.week_report(_week_start - 7), decided_by = null, decided_at = null,
         updated_at = now()
   where id = _plan;
  return _plan;
end$$;

-- Worker job plan-week: next week's plan, unless one exists already (the owner's edits are kept).
-- Returns the number of planned items, or 0 when there was nothing to do.
create or replace function ops.plan_week()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _today date := (now() at time zone 'Asia/Kolkata')::date;
  _monday date;
  _plan uuid;
begin
  _monday := _today + (8 - extract(isodow from _today)::int);
  if exists (select 1 from ops.plans where week_start = _monday) then
    return 0;
  end if;
  _plan := ops.plan_build(_monday, null);
  return (select count(*)::int from ops.work_items where plan_id = _plan);
end$$;

-- What the approved plan says about one posting slot (nothing when the week has no approved plan).
create or replace function ops.plan_slot(_channel text, _slot_at timestamptz)
returns table (item_id bigint, kind text, fact_id bigint, brief text, dropped boolean)
language sql stable security definer
set search_path = ''
as $$
  select w.id, w.kind, w.fact_id, w.brief, w.dropped
    from ops.work_items w join ops.plans p on p.id = w.plan_id
   where p.status = 'approved' and w.channel = _channel and w.slot_at = _slot_at
   limit 1;
$$;

-- ---------------------------------------------------------------------------
-- The existing agents follow an approved plan (same bodies as in 20261219100000 and
-- 20261220100000, plus the plan checks marked "S2").
-- ---------------------------------------------------------------------------
create or replace function content.brand_open_slots(_days integer default 3)
returns table (platform text, slot_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date as d),
  days as (
    select (t.d + g)::date as d
      from today t, generate_series(0, greatest(1, least(coalesce(_days, 3), 14))) as g
  )
  select c.platform, ((d.d + c.post_time) at time zone 'Asia/Kolkata') as slot_at
    from content.brand_channels c
    cross join days d
   where c.enabled
     and extract(isodow from d.d)::smallint = any (c.post_days)
     and ((d.d + c.post_time) at time zone 'Asia/Kolkata') > now() + interval '2 hours'
     and not exists (
       select 1 from content.brand_posts p
        where p.platform = c.platform and p.slot_at = ((d.d + c.post_time) at time zone 'Asia/Kolkata'))
     -- S2: a slot the owner dropped from an approved weekly plan stays empty.
     and not exists (
       select 1 from ops.work_items w join ops.plans pl on pl.id = w.plan_id
        where pl.status = 'approved' and w.dropped and w.channel = c.platform
          and w.slot_at = ((d.d + c.post_time) at time zone 'Asia/Kolkata'))
   order by 2, 1;
$$;

create or replace function content.video_queue_picked()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _s content.video_settings;
  _today integer;
  _n integer;
  _cap integer;
  _planned integer;
  _kept integer;
begin
  select * into _s from content.video_settings;
  if not _s.auto_render then
    return 0;
  end if;
  -- S2: with an approved weekly plan for today, make only as many videos as the plan keeps.
  select count(*), count(*) filter (where not w.dropped) into _planned, _kept
    from ops.work_items w join ops.plans pl on pl.id = w.plan_id
   where pl.status = 'approved' and w.channel = 'video'
     and (w.slot_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date;
  _cap := case when _planned > 0 then _kept else _s.per_day end;
  select count(*) into _today from content.videos
   where (created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date;
  if _today >= _cap then
    return 0;
  end if;
  with picked as (
    select st.id from content.stories st
     where st.status = 'picked' and st.summary is not null and st.script is not null
       and st.created_at > now() - interval '2 days'
       and not exists (select 1 from content.videos v where v.story_id = st.id)
     order by st.score desc, st.created_at desc
     limit _cap - _today
  ), ins as (
    insert into content.videos (story_id) select id from picked
    on conflict (story_id) do nothing
    returning id
  )
  insert into content.events (video_id, kind, detail)
  select id, 'video_queued', jsonb_build_object('by', 'auto') from ins;
  get diagnostics _n = row_count;
  return _n;
end$$;

-- ---------------------------------------------------------------------------
-- Inbox: same as S1 plus a week plan waiting for approval.
-- ---------------------------------------------------------------------------
create or replace function ops.inbox_items()
returns table (key text, kind text, label text, count integer, oldest_at timestamptz, href text)
language sql stable security definer
set search_path = ''
as $$
  select * from (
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

update ops.agents
   set built = true,
       job = 'Every Sunday drafts next week''s plan for LinkedIn, Instagram and videos; you approve it once.'
 where key = 'planner';
update ops.agents
   set job = 'Reads views and reach of posted videos every morning (C4) and adds last week''s numbers to the weekly plan.'
 where key = 'analyst';

-- ---------------------------------------------------------------------------
-- Admin API (public, so PostgREST exposes it; each call re-checks the admin role)
-- ---------------------------------------------------------------------------
create or replace function public.ops_admin_plans(_limit integer default 8)
returns table (id uuid, week_start date, status text, items integer, dropped integer, report jsonb,
               decided_at timestamptz, created_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, p.week_start, p.status,
           (select count(*)::int from ops.work_items w where w.plan_id = p.id),
           (select count(*)::int from ops.work_items w where w.plan_id = p.id and w.dropped),
           p.report, p.decided_at, p.created_at
      from ops.plans p
     order by p.week_start desc
     limit least(greatest(coalesce(_limit, 8), 1), 52);
end$$;

-- The items of one plan, each with the state of the post or video now filling its slot.
create or replace function public.ops_admin_plan_items(_plan uuid)
returns table (id bigint, channel text, slot_at timestamptz, kind text, fact_id bigint, fact_title text, brief text,
               dropped boolean, live_status text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select w.id, w.channel, w.slot_at, w.kind, w.fact_id, f.title, w.brief, w.dropped,
           case when w.channel = 'video'
                then (select v.status from content.videos v where v.scheduled_for = w.slot_at order by v.created_at desc limit 1)
                else (select bp.status from content.brand_posts bp where bp.platform = w.channel and bp.slot_at = w.slot_at)
           end
      from ops.work_items w
      left join content.brand_facts f on f.id = w.fact_id
     where w.plan_id = _plan
     order by w.slot_at, w.channel;
end$$;

create or replace function public.ops_admin_plan_make(_week_start date)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _plan uuid;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  _plan := ops.plan_build(_week_start, auth.uid());
  perform public.write_audit('ops.plan_made', 'ops_plan', _plan::text, null, jsonb_build_object('week_start', _week_start));
  return _plan;
end$$;

create or replace function public.ops_admin_plan_decide(_plan uuid, _action text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _status text;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if _action not in ('approve', 'reopen') then
    raise exception 'unknown action' using errcode = '22023';
  end if;
  select status into _status from ops.plans where id = _plan for update;
  if _status is null then
    raise exception 'plan not found' using errcode = 'P0002';
  end if;
  if (_action = 'approve' and _status <> 'review') or (_action = 'reopen' and _status <> 'approved') then
    raise exception 'The plan is already %', case _status when 'approved' then 'approved' else 'open for changes' end
      using errcode = '55000';
  end if;
  update ops.plans
     set status = case _action when 'approve' then 'approved' else 'review' end,
         decided_by = auth.uid(), decided_at = now(), updated_at = now()
   where id = _plan;
  perform public.write_audit('ops.plan_' || case _action when 'approve' then 'approved' else 'reopened' end,
    'ops_plan', _plan::text, jsonb_build_object('status', _status), null);
end$$;

-- Drop or keep a slot, and set its brief, while the plan is open for changes.
create or replace function public.ops_admin_plan_item_update(_item bigint, _dropped boolean, _brief text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before jsonb;
  _status text;
  _brief_clean text := nullif(btrim(coalesce(_brief, '')), '');
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object('dropped', w.dropped, 'brief', w.brief), p.status into _before, _status
    from ops.work_items w join ops.plans p on p.id = w.plan_id
   where w.id = _item
   for update of w;
  if _before is null then
    raise exception 'item not found' using errcode = 'P0002';
  end if;
  if _status <> 'review' then
    raise exception 'Reopen the plan to change it' using errcode = '55000';
  end if;
  if char_length(_brief_clean) > 300 then
    raise exception 'Keep the brief to 300 characters' using errcode = '23514';
  end if;
  update ops.work_items set dropped = coalesce(_dropped, false), brief = _brief_clean where id = _item;
  perform public.write_audit('ops.plan_item_changed', 'ops_work_item', _item::text, _before,
    jsonb_build_object('dropped', coalesce(_dropped, false), 'brief', _brief_clean));
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table ops.plans enable row level security;
alter table ops.work_items enable row level security;
revoke all on ops.plans, ops.work_items from public, anon, authenticated;

revoke execute on all functions in schema ops from public, anon, authenticated;
grant execute on function
  ops.run_start(text, text),
  ops.run_finish(bigint, boolean, integer, text),
  ops.send_digest(),
  ops.plan_week(),
  ops.plan_slot(text, timestamptz)
  to content_service;

revoke execute on function
  public.ops_admin_plans(integer),
  public.ops_admin_plan_items(uuid),
  public.ops_admin_plan_make(date),
  public.ops_admin_plan_decide(uuid, text),
  public.ops_admin_plan_item_update(bigint, boolean, text)
  from public, anon;
grant execute on function
  public.ops_admin_plans(integer),
  public.ops_admin_plan_items(uuid),
  public.ops_admin_plan_make(date),
  public.ops_admin_plan_decide(uuid, text),
  public.ops_admin_plan_item_update(bigint, boolean, text)
  to authenticated;
