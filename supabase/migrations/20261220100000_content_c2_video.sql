-- =============================================================================
-- Track C (content engine), stage C2: picked news stories become 9:16 videos
-- (voice, word captions, branded cards) and, once an admin approves them,
-- Instagram Reels. The worker (role content_service) renders and publishes
-- through content.video_* functions; admins review, edit, approve, reject or
-- remake every video through public.content_admin_video_*, which re-check
-- has_role('admin') and write audit_log. Nothing is posted without an approved
-- row. Rendering and posting both start switched off.
-- Tokens never live in the database (masked CI secrets, see
-- docs/content-engine/c2-video.md). Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists content.video_settings (
  id                  boolean primary key default true check (id),
  -- Turn on to make videos from picked stories automatically. "Make video" on a story works either way.
  auto_render         boolean not null default false,
  per_day             smallint not null default 2 check (per_day between 1 and 6),
  -- Posting times, IST. Approving a video takes the next free one.
  slots               time[] not null default '{09:00,19:00}'
                        check (cardinality(slots) between 1 and 6),
  language            text not null default 'en' check (language in ('en')),  -- Hindi voices come later
  voice               text not null default 'af_heart' check (voice ~ '^[a-z]{2}_[a-z]{2,20}$'),
  speed               real not null default 1.0 check (speed between 0.8 and 1.3),
  cta                 text not null default 'Learn this at AI Academy. Link in bio.'
                        check (char_length(cta) between 5 and 120),
  hashtags            text[] not null default '{AI,AINews,LearnAI,AIIndia}'
                        check (cardinality(hashtags) <= 10 and content.valid_hashtags(hashtags)),
  instagram_enabled   boolean not null default false,
  last_published_at   timestamptz,
  last_error          text,
  updated_by          uuid,
  updated_at          timestamptz not null default now()
);
insert into content.video_settings default values on conflict do nothing;

create table if not exists content.videos (
  id                     uuid primary key default gen_random_uuid(),
  story_id               uuid not null unique references content.stories (id) on delete cascade,
  status                 text not null default 'queued'
                           check (status in ('queued', 'rendering', 'review', 'approved', 'publishing', 'published',
                                             'rejected', 'failed')),
  headline               text check (char_length(headline) <= 90),
  points                 text[] not null default '{}' check (cardinality(points) <= 3),
  narration              text check (char_length(narration) <= 2500),
  caption                text check (char_length(caption) <= 2200),
  hashtags               text[] not null default '{}' check (cardinality(hashtags) <= 10 and content.valid_hashtags(hashtags)),
  duration_s             numeric(6, 2) check (duration_s > 0),
  size_bytes             integer check (size_bytes > 0),
  video_path             text check (video_path ~ '^videos/[0-9a-f-]{36}/[a-z0-9._-]+$'),
  cover_path             text check (cover_path ~ '^videos/[0-9a-f-]{36}/[a-z0-9._-]+$'),
  voice                  text,
  llm_model              text,
  render_attempts        smallint not null default 0,
  render_started_at      timestamptz,
  rendered_at            timestamptz,
  scheduled_for          timestamptz,
  admin_note             text check (char_length(admin_note) <= 300),
  decided_by             uuid,
  decided_at             timestamptz,
  external_container_id  text check (char_length(external_container_id) <= 200),
  external_id            text check (char_length(external_id) <= 200),
  permalink              text check (permalink ~ '^https://' and char_length(permalink) <= 500),
  publish_started_at     timestamptz,
  published_at           timestamptz,
  attempts               smallint not null default 0,
  files_removed_at       timestamptz,
  last_error             text,
  created_by             uuid,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists videos_status_idx on content.videos (status, scheduled_for);

alter table content.events add column if not exists video_id uuid references content.videos (id) on delete cascade;
create index if not exists events_video_idx on content.events (video_id, at desc) where video_id is not null;

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

-- The next posting slot (IST) at least 15 minutes away that no other video holds.
create or replace function content.video_next_slot(_after timestamptz default now())
returns timestamptz
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _slots time[];
  _day date;
  _t time;
  _at timestamptz;
begin
  select slots into _slots from content.video_settings;
  _day := (greatest(_after, now()) at time zone 'Asia/Kolkata')::date;
  for _i in 0..30 loop
    foreach _t in array (select array_agg(s order by s) from unnest(_slots) s) loop
      _at := ((_day + _i) + _t) at time zone 'Asia/Kolkata';
      if _at >= greatest(_after, now()) + interval '15 minutes'
         and not exists (select 1 from content.videos v
                          where v.scheduled_for = _at and v.status in ('approved', 'publishing', 'published')) then
        return _at;
      end if;
    end loop;
  end loop;
  return greatest(_after, now()) + interval '15 minutes';
end$$;

-- ---------------------------------------------------------------------------
-- Worker API (content_service)
-- ---------------------------------------------------------------------------

-- With auto_render on, queues today's best picked stories (summary and script
-- ready, last 2 days) up to per_day videos a day (IST). Returns how many it queued.
create or replace function content.video_queue_picked()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _s content.video_settings;
  _today integer;
  _n integer;
begin
  select * into _s from content.video_settings;
  if not _s.auto_render then
    return 0;
  end if;
  select count(*) into _today from content.videos
   where (created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date;
  if _today >= _s.per_day then
    return 0;
  end if;
  with picked as (
    select st.id from content.stories st
     where st.status = 'picked' and st.summary is not null and st.script is not null
       and st.created_at > now() - interval '2 days'
       and not exists (select 1 from content.videos v where v.story_id = st.id)
     order by st.score desc, st.created_at desc
     limit _s.per_day - _today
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

-- Claims videos to render: queued ones, and ones whose render stopped part-way
-- an hour ago. Each claim counts as an attempt.
create or replace function content.video_claim_render(_limit integer default 2)
returns table (id uuid, story_id uuid, title text, summary text, script text, source_urls text[], outlets text[],
               language text, voice text, speed real, cta text, hashtags text[], attempt smallint)
language plpgsql security definer
set search_path = ''
as $$
begin
  return query
  with claim as (
    select v.id from content.videos v
     where v.status = 'queued'
        or (v.status = 'rendering' and v.render_started_at < now() - interval '60 minutes')
     order by v.created_at
     limit greatest(1, least(coalesce(_limit, 2), 10))
     for update skip locked
  ), upd as (
    update content.videos v
       set status = 'rendering', render_started_at = now(), render_attempts = v.render_attempts + 1, updated_at = now()
      from claim where v.id = claim.id
    returning v.id, v.story_id, v.render_attempts
  )
  select u.id, u.story_id, st.title, st.summary, st.script, st.source_urls,
         coalesce((select array_agg(distinct coalesce(src.name, 'manual')) from content.news_items n
                    left join content.sources src on src.id = n.source_id where n.story_id = st.id), '{}'),
         s.language, s.voice, s.speed, s.cta, s.hashtags, u.render_attempts
    from upd u
    join content.stories st on st.id = u.story_id
    cross join content.video_settings s;
end$$;

create or replace function content.video_save_render(
  _id uuid, _headline text, _points text[], _narration text, _caption text, _hashtags text[],
  _duration_s numeric, _size_bytes integer, _video_path text, _cover_path text, _voice text, _model text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  update content.videos
     set status = 'review', headline = left(btrim(_headline), 90), points = _points[1:3],
         narration = left(_narration, 2500), caption = left(_caption, 2200), hashtags = coalesce(_hashtags[1:10], '{}'),
         duration_s = _duration_s, size_bytes = _size_bytes, video_path = _video_path, cover_path = _cover_path,
         voice = left(_voice, 40), llm_model = left(_model, 100), rendered_at = now(), files_removed_at = null,
         last_error = null, updated_at = now()
   where id = _id and status = 'rendering';
  if not found then
    raise exception 'video is not being rendered' using errcode = 'P0002';
  end if;
  insert into content.events (video_id, kind, detail)
  values (_id, 'video_rendered', jsonb_build_object('duration_s', _duration_s, 'size_bytes', _size_bytes));
end$$;

-- A failed render goes back to the queue until it has had 3 tries.
create or replace function content.video_render_failed(_id uuid, _error text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _status text;
begin
  update content.videos
     set status = case when render_attempts < 3 then 'queued' else 'failed' end,
         last_error = left(_error, 500), render_started_at = null, updated_at = now()
   where id = _id and status = 'rendering'
  returning status into _status;
  if _status is null then
    raise exception 'video is not being rendered' using errcode = 'P0002';
  end if;
  insert into content.events (video_id, kind, detail)
  values (_id, 'video_render_failed', jsonb_build_object('error', left(_error, 500), 'now', _status));
  return _status;
end$$;

-- Emails every admin once a day when videos wait for review (through notify.outbox).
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

-- Work for the publisher: approved videos that are due, and ones whose Instagram
-- container is still processing. Nothing while Instagram posting is switched off.
create or replace function content.video_due(_limit integer default 5)
returns table (id uuid, status text, caption text, hashtags text[], headline text, video_path text, cover_path text,
               external_container_id text, publish_started_at timestamptz, attempts smallint)
language sql stable security definer
set search_path = ''
as $$
  select v.id, v.status, v.caption, v.hashtags, v.headline, v.video_path, v.cover_path,
         v.external_container_id, v.publish_started_at, v.attempts
    from content.videos v
    cross join content.video_settings s
   where s.instagram_enabled
     and ((v.status = 'approved' and v.scheduled_for <= now()) or v.status = 'publishing')
   order by v.scheduled_for
   limit greatest(1, least(coalesce(_limit, 5), 20));
$$;

-- Claims a video for publishing. Returns false if another run got there first.
create or replace function content.video_mark_publishing(_id uuid, _container_id text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  update content.videos
     set status = 'publishing', external_container_id = coalesce(_container_id, external_container_id),
         publish_started_at = coalesce(publish_started_at, now()), updated_at = now()
   where id = _id and status in ('approved', 'publishing');
  if not found then
    return false;
  end if;
  insert into content.events (video_id, kind, detail)
  values (_id, 'video_publishing', jsonb_build_object('container', left(_container_id, 200)));
  return true;
end$$;

create or replace function content.video_mark_published(_id uuid, _external_id text, _permalink text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  update content.videos
     set status = 'published', external_id = left(_external_id, 200),
         permalink = case when _permalink ~ '^https://' then left(_permalink, 500) end,
         published_at = now(), last_error = null, updated_at = now()
   where id = _id and status in ('approved', 'publishing');
  if not found then
    raise exception 'video is not being published' using errcode = 'P0002';
  end if;
  update content.video_settings set last_published_at = now(), last_error = null;
  insert into content.events (video_id, kind, detail)
  values (_id, 'video_published', jsonb_build_object('external_id', left(_external_id, 200)));
end$$;

-- A failed publish. Retryable errors (rate limits, network, an expired container)
-- go back to approved and try again later, up to 3 attempts.
create or replace function content.video_mark_failed(_id uuid, _error text, _retryable boolean)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _status text;
begin
  update content.videos
     set attempts = attempts + 1, last_error = left(_error, 500),
         status = case when _retryable and attempts + 1 < 3 then 'approved' else 'failed' end,
         scheduled_for = case when _retryable and attempts + 1 < 3
                              then now() + make_interval(mins => 15 * (attempts + 1)) else scheduled_for end,
         external_container_id = null, publish_started_at = null, updated_at = now()
   where id = _id and status in ('approved', 'publishing')
  returning status into _status;
  if _status is null then
    raise exception 'video is not being published' using errcode = 'P0002';
  end if;
  update content.video_settings set last_error = left(_error, 500);
  insert into content.events (video_id, kind, detail)
  values (_id, 'video_publish_failed', jsonb_build_object('error', left(_error, 500), 'now', _status));
  return _status;
end$$;

-- A problem with the Instagram connection itself (for example an expired token).
create or replace function content.video_channel_error(_error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.video_settings set last_error = left(_error, 500);
$$;

-- Files to delete from storage: 7 days after posting, 2 days after a rejection,
-- 7 days after a final failure. Keeps the free storage plan free.
create or replace function content.video_files_to_remove(_limit integer default 20)
returns table (id uuid, video_path text, cover_path text)
language sql stable security definer
set search_path = ''
as $$
  select v.id, v.video_path, v.cover_path
    from content.videos v
   where v.files_removed_at is null and (v.video_path is not null or v.cover_path is not null)
     and ((v.status = 'published' and v.published_at < now() - interval '7 days')
       or (v.status = 'rejected' and v.updated_at < now() - interval '2 days')
       or (v.status = 'failed' and v.updated_at < now() - interval '7 days'))
   order by v.updated_at
   limit greatest(1, least(coalesce(_limit, 20), 100));
$$;

create or replace function content.video_files_removed(_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  update content.videos set files_removed_at = now(), video_path = null, cover_path = null, updated_at = now()
   where id = _id and status in ('published', 'rejected', 'failed');
  insert into content.events (video_id, kind) values (_id, 'video_files_removed');
end$$;

-- ---------------------------------------------------------------------------
-- Admin API (public, so PostgREST exposes it; each call re-checks the admin role)
-- ---------------------------------------------------------------------------
create or replace function public.content_admin_videos(_view text default 'review', _limit integer default 50)
returns table (
  id uuid, story_id uuid, story_title text, source_urls text[], status text, headline text, points text[],
  narration text, caption text, hashtags text[], duration_s numeric, size_bytes integer, video_path text,
  cover_path text, voice text, scheduled_for timestamptz, admin_note text, permalink text, attempts smallint,
  render_attempts smallint, last_error text, rendered_at timestamptz, published_at timestamptz, created_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _statuses text[];
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  _statuses := case _view
    when 'review' then array['review']
    when 'making' then array['queued', 'rendering']
    when 'scheduled' then array['approved', 'publishing']
    when 'published' then array['published']
    when 'closed' then array['rejected', 'failed']
    else null end;
  if _statuses is null then
    raise exception 'invalid view' using errcode = '23514';
  end if;
  return query
    select v.id, v.story_id, st.title, st.source_urls, v.status, v.headline, v.points, v.narration, v.caption,
           v.hashtags, v.duration_s, v.size_bytes, v.video_path, v.cover_path, v.voice, v.scheduled_for, v.admin_note,
           v.permalink, v.attempts, v.render_attempts, v.last_error, v.rendered_at, v.published_at, v.created_at
      from content.videos v
      join content.stories st on st.id = v.story_id
     where v.status = any (_statuses)
     order by case when _view in ('published', 'closed') then coalesce(v.published_at, v.updated_at) end desc nulls last,
              v.scheduled_for nulls last, v.created_at
     limit greatest(1, least(coalesce(_limit, 50), 200));
end$$;

-- Queues a video for one picked story by hand (works with auto_render off).
create or replace function public.content_admin_video_make(_story uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _id uuid;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from content.stories where id = _story and status = 'picked' and summary is not null
                                                  and script is not null) then
    raise exception 'Only a picked story with a summary and script can become a video' using errcode = '55000';
  end if;
  insert into content.videos (story_id, created_by) values (_story, auth.uid())
  on conflict (story_id) do nothing
  returning id into _id;
  if _id is null then
    raise exception 'This story already has a video' using errcode = '23505';
  end if;
  insert into content.events (video_id, kind, detail) values (_id, 'video_queued', jsonb_build_object('by', auth.uid()));
  perform public.write_audit('content.video_queued', 'content_video', _id::text, null, jsonb_build_object('story_id', _story));
  return _id;
end$$;

-- Edits the caption and hashtags of a video that hasn't gone out.
create or replace function public.content_admin_video_update(_id uuid, _caption text, _hashtags text[])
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
  select jsonb_build_object('caption', caption, 'hashtags', hashtags, 'status', status)
    into _before from content.videos where id = _id for update;
  if _before is null then
    raise exception 'video not found' using errcode = 'P0002';
  end if;
  if _before ->> 'status' in ('publishing', 'published') then
    raise exception 'This video already went out, so it can''t be changed' using errcode = '55000';
  end if;
  update content.videos set caption = btrim(_caption), hashtags = coalesce(_hashtags, '{}'), updated_at = now()
   where id = _id;
  insert into content.events (video_id, kind, detail) values (_id, 'video_edited', jsonb_build_object('by', auth.uid()));
  perform public.write_audit('content.video_edited', 'content_video', _id::text, _before - 'status',
    jsonb_build_object('caption', btrim(_caption), 'hashtags', coalesce(_hashtags, '{}')));
end$$;

-- approve (optional time, else the next free slot) | unapprove | reject | remake (with an optional note).
create or replace function public.content_admin_video_decide(
  _id uuid, _action text, _note text default null, _when timestamptz default null)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _before text;
  _after text;
  _at timestamptz;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select status into _before from content.videos where id = _id for update;
  if not found then
    raise exception 'video not found' using errcode = 'P0002';
  end if;
  _after := case
    when _action = 'approve'   and _before in ('review', 'failed', 'rejected') then 'approved'
    when _action = 'unapprove' and _before = 'approved' then 'review'
    when _action = 'reject'    and _before in ('review', 'approved', 'failed', 'queued') then 'rejected'
    when _action = 'remake'    and _before in ('review', 'rejected', 'failed') then 'queued'
    else null end;
  if _after is null then
    raise exception 'A video that is % can''t take that action', _before using errcode = '55000';
  end if;
  if _action = 'approve' then
    if exists (select 1 from content.videos where id = _id and video_path is null) then
      raise exception 'This video has no file yet: remake it first' using errcode = '55000';
    end if;
    if _when is not null and _when < now() - interval '1 minute' then
      raise exception 'Pick a time in the future' using errcode = '23514';
    end if;
    _at := coalesce(_when, content.video_next_slot());
  end if;
  update content.videos
     set status = _after, decided_by = auth.uid(), decided_at = now(), updated_at = now(),
         scheduled_for = case when _action = 'approve' then _at
                              when _action in ('unapprove', 'remake') then null else scheduled_for end,
         admin_note = case when _action in ('remake', 'reject') then nullif(left(btrim(_note), 300), '') else admin_note end,
         render_attempts = case when _action = 'remake' then 0 else render_attempts end,
         attempts = case when _action = 'approve' and _before = 'failed' then 0 else attempts end,
         last_error = case when _action in ('approve', 'remake') then null else last_error end
   where id = _id;
  insert into content.events (video_id, kind, detail)
  values (_id, 'video_' || _action, jsonb_build_object('from', _before, 'to', _after, 'by', auth.uid(), 'at', _at));
  perform public.write_audit('content.video_' || _action, 'content_video', _id::text,
    jsonb_build_object('status', _before), jsonb_build_object('status', _after, 'scheduled_for', _at));
  return _after;
end$$;

create or replace function public.content_admin_video_settings()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'settings', to_jsonb(s) - 'id' - 'updated_by',
      'counts', (select jsonb_object_agg(status, n) from (select status, count(*) n from content.videos group by status) c),
      'next_slot', content.video_next_slot())
      from content.video_settings s);
end$$;

create or replace function public.content_admin_video_save_settings(
  _auto_render boolean, _per_day smallint, _slots time[], _language text, _voice text, _speed real,
  _cta text, _hashtags text[], _instagram_enabled boolean)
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
  select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' - 'last_error' - 'last_published_at'
    into _before from content.video_settings s for update;
  update content.video_settings
     set auto_render = _auto_render, per_day = _per_day,
         slots = (select array_agg(distinct t order by t) from unnest(_slots) t),
         language = _language, voice = _voice, speed = _speed, cta = btrim(_cta),
         hashtags = coalesce(_hashtags, '{}'), instagram_enabled = _instagram_enabled,
         last_error = case when _instagram_enabled then last_error end,
         updated_by = auth.uid(), updated_at = now();
  perform public.write_audit('content.video_settings_saved', 'content_video_settings', 'video_settings', _before,
    (select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' - 'last_error' - 'last_published_at' from content.video_settings s));
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table content.video_settings enable row level security;
alter table content.videos         enable row level security;
revoke all on content.video_settings, content.videos from public, anon, authenticated;
grant select on content.video_settings, content.videos to content_service;
drop policy if exists video_settings_service_read on content.video_settings;
create policy video_settings_service_read on content.video_settings for select to content_service using (true);
drop policy if exists videos_service_read on content.videos;
create policy videos_service_read on content.videos for select to content_service using (true);

revoke execute on function
  content.video_next_slot(timestamptz),
  content.video_queue_picked(),
  content.video_claim_render(integer),
  content.video_save_render(uuid, text, text[], text, text, text[], numeric, integer, text, text, text, text),
  content.video_render_failed(uuid, text),
  content.video_notify_review(),
  content.video_due(integer),
  content.video_mark_publishing(uuid, text),
  content.video_mark_published(uuid, text, text),
  content.video_mark_failed(uuid, text, boolean),
  content.video_channel_error(text),
  content.video_files_to_remove(integer),
  content.video_files_removed(uuid)
  from public, anon, authenticated;
grant execute on function
  content.video_next_slot(timestamptz),
  content.video_queue_picked(),
  content.video_claim_render(integer),
  content.video_save_render(uuid, text, text[], text, text, text[], numeric, integer, text, text, text, text),
  content.video_render_failed(uuid, text),
  content.video_notify_review(),
  content.video_due(integer),
  content.video_mark_publishing(uuid, text),
  content.video_mark_published(uuid, text, text),
  content.video_mark_failed(uuid, text, boolean),
  content.video_channel_error(text),
  content.video_files_to_remove(integer),
  content.video_files_removed(uuid)
  to content_service;

revoke execute on function
  public.content_admin_videos(text, integer),
  public.content_admin_video_make(uuid),
  public.content_admin_video_update(uuid, text, text[]),
  public.content_admin_video_decide(uuid, text, text, timestamptz),
  public.content_admin_video_settings(),
  public.content_admin_video_save_settings(boolean, smallint, time[], text, text, real, text, text[], boolean)
  from public, anon;
grant execute on function
  public.content_admin_videos(text, integer),
  public.content_admin_video_make(uuid),
  public.content_admin_video_update(uuid, text, text[]),
  public.content_admin_video_decide(uuid, text, text, timestamptz),
  public.content_admin_video_settings(),
  public.content_admin_video_save_settings(boolean, smallint, time[], text, text, real, text, text[], boolean)
  to authenticated;
