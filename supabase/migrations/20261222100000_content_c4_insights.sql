-- =============================================================================
-- Track C (content engine), stage C4: how posted videos do, trial Reels, and
-- a public "AI news" page.
--   * Insights: once a day the worker (role content_service) reads views,
--     reach, likes, comments, saves and shares for videos posted in the last
--     30 days from Instagram and YouTube, through content.insights_*.
--     Admins read them through public.content_admin_video_metrics /
--     content_admin_video_insights (role re-checked).
--   * AI news page: public.news_feed lists the stories whose video went out
--     publicly, for /news on the academy site. Off until an admin turns it on.
-- Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists content.video_metrics (
  video_id      uuid not null references content.videos (id) on delete cascade,
  platform      text not null check (platform in ('instagram', 'youtube')),
  views         bigint check (views >= 0),
  reach         bigint check (reach >= 0),
  likes         bigint check (likes >= 0),
  comments      bigint check (comments >= 0),
  saves         bigint check (saves >= 0),
  shares        bigint check (shares >= 0),
  avg_watch_ms  integer check (avg_watch_ms >= 0),
  measured_at   timestamptz not null default now(),
  last_error    text,
  primary key (video_id, platform)
);

alter table content.video_settings
  add column if not exists news_page_enabled boolean not null default false,
  -- Trial Reels are shown to non-followers first. null = normal Reels. MANUAL = you share it to followers in the
  -- Instagram app; SS_PERFORMANCE = Instagram shares it to followers by itself if it does well.
  add column if not exists reels_trial text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'video_settings_reels_trial_check') then
    alter table content.video_settings add constraint video_settings_reels_trial_check
      check (reels_trial is null or reels_trial in ('MANUAL', 'SS_PERFORMANCE'));
  end if;
end$$;

-- Who could see each YouTube upload when it went up, so the public page links only public ones.
alter table content.video_youtube add column if not exists privacy text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'video_youtube_privacy_check') then
    alter table content.video_youtube add constraint video_youtube_privacy_check
      check (privacy is null or privacy in ('public', 'unlisted', 'private'));
  end if;
end$$;

-- Same as C3, and now also keeps the privacy the upload session was opened with.
create or replace function content.yt_begin(_id uuid, _upload_uri text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer;
  _privacy text := (select youtube_privacy from content.video_settings);
begin
  insert into content.video_youtube (video_id, status, upload_uri, privacy)
  values (_id, 'uploading', _upload_uri, _privacy)
  on conflict (video_id) do update
     set status = 'uploading',
         upload_uri = coalesce(excluded.upload_uri, content.video_youtube.upload_uri),
         privacy = case when excluded.upload_uri is not null then excluded.privacy
                        else coalesce(content.video_youtube.privacy, excluded.privacy) end,
         started_at = case when content.video_youtube.status = 'pending' then now() else content.video_youtube.started_at end,
         updated_at = now()
   where content.video_youtube.status in ('pending', 'uploading');
  get diagnostics _n = row_count;
  if _n > 0 then
    insert into content.events (video_id, kind, detail)
    values (_id, 'youtube_upload_started', jsonb_build_object('resumable', _upload_uri is not null));
  end if;
  return _n > 0;
end$$;

-- ---------------------------------------------------------------------------
-- Worker API (content_service only)
-- ---------------------------------------------------------------------------

-- Posts from the last 30 days whose numbers are missing or a day old.
create or replace function content.insights_due(_limit integer default 50)
returns table (video_id uuid, platform text, external_id text)
language sql stable security definer
set search_path = ''
as $$
  select d.video_id, d.platform, d.external_id
    from (
      select v.id as video_id, 'instagram'::text as platform, v.external_id, v.published_at as posted_at
        from content.videos v
       where v.status = 'published' and v.external_id is not null and v.external_id ~ '^[0-9]{5,30}$'
         and v.published_at > now() - interval '30 days'
      union all
      select y.video_id, 'youtube', y.youtube_id, y.posted_at
        from content.video_youtube y
       where y.status = 'posted' and y.youtube_id is not null and y.posted_at > now() - interval '30 days'
    ) d
    left join content.video_metrics m on m.video_id = d.video_id and m.platform = d.platform
   where m.video_id is null or m.measured_at < now() - interval '20 hours'
   order by d.posted_at desc
   limit greatest(1, least(coalesce(_limit, 50), 200));
$$;

-- Numbers a network gave; a null keeps the last known value (networks leave out metrics they lack).
create or replace function content.insights_save(
  _id uuid, _platform text, _views bigint, _reach bigint, _likes bigint, _comments bigint, _saves bigint,
  _shares bigint, _avg_watch_ms integer)
returns void
language sql security definer
set search_path = ''
as $$
  insert into content.video_metrics as m (video_id, platform, views, reach, likes, comments, saves, shares, avg_watch_ms)
  values (_id, _platform, _views, _reach, _likes, _comments, _saves, _shares, _avg_watch_ms)
  on conflict (video_id, platform) do update
     set views = coalesce(excluded.views, m.views), reach = coalesce(excluded.reach, m.reach),
         likes = coalesce(excluded.likes, m.likes), comments = coalesce(excluded.comments, m.comments),
         saves = coalesce(excluded.saves, m.saves), shares = coalesce(excluded.shares, m.shares),
         avg_watch_ms = coalesce(excluded.avg_watch_ms, m.avg_watch_ms),
         measured_at = now(), last_error = null;
$$;

-- How new Reels go out (null = normal Reels).
create or replace function content.reels_trial_mode()
returns text
language sql stable security definer
set search_path = ''
as $$
  select reels_trial from content.video_settings;
$$;

-- A read that failed: tried again tomorrow, and the reason shows on the page.
create or replace function content.insights_failed(_id uuid, _platform text, _error text)
returns void
language sql security definer
set search_path = ''
as $$
  insert into content.video_metrics as m (video_id, platform, last_error) values (_id, _platform, left(_error, 300))
  on conflict (video_id, platform) do update set measured_at = now(), last_error = left(_error, 300);
$$;

-- ---------------------------------------------------------------------------
-- Admin API
-- ---------------------------------------------------------------------------
create or replace function public.content_admin_video_metrics(_ids uuid[])
returns table (
  video_id uuid, platform text, views bigint, reach bigint, likes bigint, comments bigint, saves bigint,
  shares bigint, avg_watch_ms integer, measured_at timestamptz, last_error text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select m.video_id, m.platform, m.views, m.reach, m.likes, m.comments, m.saves, m.shares, m.avg_watch_ms,
           m.measured_at, m.last_error
      from content.video_metrics m
     where m.video_id = any (coalesce(_ids[1:200], '{}'));
end$$;

-- Totals per network, average views by posting hour (IST) and the best videos, over the last _days days.
create or replace function public.content_admin_video_insights(_days integer default 30)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(_days, 30), 90)));
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'days', greatest(1, least(coalesce(_days, 30), 90)),
    'totals', coalesce((
      select jsonb_object_agg(platform, t) from (
        select m.platform, jsonb_build_object(
                 'videos', count(*), 'views', coalesce(sum(m.views), 0), 'reach', coalesce(sum(m.reach), 0),
                 'likes', coalesce(sum(m.likes), 0), 'comments', coalesce(sum(m.comments), 0),
                 'saves', coalesce(sum(m.saves), 0), 'shares', coalesce(sum(m.shares), 0)) as t
          from content.video_metrics m
          join content.videos v on v.id = m.video_id
         where v.scheduled_for >= _since and m.views is not null
         group by m.platform) x), '{}'::jsonb),
    'by_hour', coalesce((
      select jsonb_agg(h order by (h ->> 'hour')::int) from (
        select jsonb_build_object(
                 'hour', extract(hour from v.scheduled_for at time zone 'Asia/Kolkata')::int,
                 'videos', count(distinct v.id),
                 'avg_views', round(avg(per_video.views))) as h
          from content.videos v
          join (select video_id, sum(views) as views from content.video_metrics where views is not null group by video_id)
               per_video on per_video.video_id = v.id
         where v.scheduled_for >= _since
         group by extract(hour from v.scheduled_for at time zone 'Asia/Kolkata')) y), '[]'::jsonb),
    'top', coalesce((
      select jsonb_agg(t) from (
        select jsonb_build_object('video_id', v.id, 'headline', coalesce(v.headline, st.title),
                                  'posted_at', v.scheduled_for, 'views', sum(m.views)) as t
          from content.videos v
          join content.stories st on st.id = v.story_id
          join content.video_metrics m on m.video_id = v.id and m.views is not null
         where v.scheduled_for >= _since
         group by v.id, st.title
         order by sum(m.views) desc
         limit 5) z), '[]'::jsonb));
end$$;

create or replace function public.content_admin_news_save_settings(_enabled boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before boolean;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select news_page_enabled into _before from content.video_settings for update;
  update content.video_settings set news_page_enabled = _enabled, updated_by = auth.uid(), updated_at = now();
  perform public.write_audit('content.news_page_saved', 'content_video_settings', 'video_settings',
    jsonb_build_object('news_page_enabled', _before), jsonb_build_object('news_page_enabled', _enabled));
end$$;

create or replace function public.content_admin_reels_trial_save(_mode text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before text;
  _clean text := nullif(btrim(coalesce(_mode, '')), '');
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if _clean is not null and _clean not in ('MANUAL', 'SS_PERFORMANCE') then
    raise exception 'Pick off, share by hand or share when it does well' using errcode = '23514';
  end if;
  select reels_trial into _before from content.video_settings for update;
  update content.video_settings set reels_trial = _clean, updated_by = auth.uid(), updated_at = now();
  perform public.write_audit('content.reels_trial_saved', 'content_video_settings', 'video_settings',
    jsonb_build_object('reels_trial', _before), jsonb_build_object('reels_trial', _clean));
end$$;

-- ---------------------------------------------------------------------------
-- Public API: the AI news page. Only stories whose video went out publicly,
-- only while the page is on, and only fields meant for the public.
-- ---------------------------------------------------------------------------
create or replace function public.news_feed(_limit integer default 20, _before timestamptz default null)
returns table (
  id uuid, headline text, summary text, outlets text[], source_urls text[], posted_at timestamptz,
  youtube_id text, instagram_url text)
language sql stable security definer
set search_path = ''
as $$
  select v.id,
         coalesce(v.headline, st.title),
         st.summary,
         coalesce((select array_agg(distinct s.name order by s.name)
                     from content.news_items n join content.sources s on s.id = n.source_id
                    where n.story_id = st.id), '{}'),
         coalesce((select array_agg(u) from unnest(st.source_urls[1:3]) u where u ~ '^https://[^\s<>"]+$'), '{}'),
         p.posted_at,
         case when y.status = 'posted' and y.privacy = 'public' then y.youtube_id end,
         case when v.external_id is not null and v.permalink ~ '^https://(www\.)?instagram\.com/' then v.permalink end
    from content.videos v
    join content.stories st on st.id = v.story_id
    left join content.video_youtube y on y.video_id = v.id
    cross join lateral (
      select least(case when v.external_id is not null then v.published_at end,
                   case when y.status = 'posted' and y.privacy = 'public' then y.posted_at end) as posted_at) p
   where (select news_page_enabled from content.video_settings)
     and st.summary is not null
     and p.posted_at is not null
     and (_before is null or p.posted_at < _before)
   order by p.posted_at desc
   limit greatest(1, least(coalesce(_limit, 20), 50));
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table content.video_metrics enable row level security;
revoke all on content.video_metrics from public, anon, authenticated;
grant select on content.video_metrics to content_service;
drop policy if exists video_metrics_service_read on content.video_metrics;
create policy video_metrics_service_read on content.video_metrics for select to content_service using (true);

revoke execute on function
  content.yt_begin(uuid, text),
  content.insights_due(integer),
  content.insights_save(uuid, text, bigint, bigint, bigint, bigint, bigint, bigint, integer),
  content.insights_failed(uuid, text, text),
  content.reels_trial_mode()
  from public, anon, authenticated;
grant execute on function
  content.yt_begin(uuid, text),
  content.insights_due(integer),
  content.insights_save(uuid, text, bigint, bigint, bigint, bigint, bigint, bigint, integer),
  content.insights_failed(uuid, text, text),
  content.reels_trial_mode()
  to content_service;

revoke execute on function
  public.content_admin_video_metrics(uuid[]),
  public.content_admin_video_insights(integer),
  public.content_admin_news_save_settings(boolean),
  public.content_admin_reels_trial_save(text)
  from public, anon;
grant execute on function
  public.content_admin_video_metrics(uuid[]),
  public.content_admin_video_insights(integer),
  public.content_admin_news_save_settings(boolean),
  public.content_admin_reels_trial_save(text)
  to authenticated;

revoke execute on function public.news_feed(integer, timestamptz) from public;
grant execute on function public.news_feed(integer, timestamptz) to anon, authenticated;
