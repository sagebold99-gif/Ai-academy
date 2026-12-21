-- =============================================================================
-- Track C (content engine), stage C3: approved videos also go to YouTube as
-- Shorts. One approval covers both channels and the same posting time. The
-- worker (role content_service) uploads through content.yt_* functions with a
-- resumable upload, so a run that stops part-way picks the same upload up
-- again instead of posting twice. Admins edit the YouTube title and
-- description and set YouTube up through public.content_admin_youtube_*,
-- which re-check has_role('admin') and write audit_log.
-- YouTube starts switched off, and only videos whose posting time is after it
-- was switched on are sent. The Google refresh token never lives in the
-- database (masked CI secret, see docs/content-engine/c3-youtube.md).
-- Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
alter table content.video_settings
  add column if not exists youtube_enabled      boolean not null default false,
  add column if not exists youtube_enabled_at   timestamptz,
  add column if not exists youtube_privacy      text not null default 'public',
  add column if not exists youtube_category     text not null default '28',
  -- YouTube asks channels to say when a video has realistic altered or synthetic content.
  -- On by default because the voice is AI-made; the admin can switch it off.
  add column if not exists youtube_synthetic    boolean not null default true,
  -- Where the description sends viewers; empty = the website in the brand profile.
  add column if not exists youtube_link         text,
  add column if not exists youtube_last_posted_at timestamptz,
  add column if not exists youtube_last_error   text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'video_settings_youtube_privacy_check') then
    alter table content.video_settings add constraint video_settings_youtube_privacy_check
      check (youtube_privacy in ('public', 'unlisted', 'private'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'video_settings_youtube_category_check') then
    alter table content.video_settings add constraint video_settings_youtube_category_check
      check (youtube_category ~ '^[0-9]{1,3}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'video_settings_youtube_link_check') then
    alter table content.video_settings add constraint video_settings_youtube_link_check
      check (youtube_link is null or (youtube_link ~ '^https://[^\s<>]+$' and char_length(youtube_link) <= 300));
  end if;
end$$;

-- YouTube's own limits: title 100 characters, description 5,000, neither may hold < or >.
alter table content.videos
  add column if not exists youtube_title        text,
  add column if not exists youtube_description  text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'videos_youtube_title_check') then
    alter table content.videos add constraint videos_youtube_title_check
      check (youtube_title is null or (char_length(youtube_title) between 1 and 100 and youtube_title !~ '[<>]'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'videos_youtube_description_check') then
    alter table content.videos add constraint videos_youtube_description_check
      check (youtube_description is null or (char_length(youtube_description) <= 4900 and youtube_description !~ '[<>]'));
  end if;
end$$;

-- One row per video that YouTube has been sent. No row = not sent yet.
create table if not exists content.video_youtube (
  video_id        uuid primary key references content.videos (id) on delete cascade,
  status          text not null default 'uploading' check (status in ('pending', 'uploading', 'posted', 'failed')),
  -- Google's resumable upload session (valid about a week). The worker asks it how far the upload
  -- got before sending anything again, which is what stops a second copy.
  upload_uri      text check (upload_uri ~ '^https://(www|youtube)\.googleapis\.com/upload/youtube/v3/videos\?'
                              and char_length(upload_uri) <= 2000),
  youtube_id      text check (youtube_id ~ '^[A-Za-z0-9_-]{6,20}$'),
  attempts        smallint not null default 0,
  next_attempt_at timestamptz,
  started_at      timestamptz not null default now(),
  posted_at       timestamptz,
  last_error      text,
  updated_at      timestamptz not null default now()
);
create index if not exists video_youtube_status_idx on content.video_youtube (status, next_attempt_at);

-- ---------------------------------------------------------------------------
-- A video that is already on YouTube can't go back to review, be rejected or
-- be remade here: the copy on YouTube would be left behind. One that is only
-- waiting for its YouTube turn is simply taken off the list.
-- ---------------------------------------------------------------------------
create or replace function content.video_youtube_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.status in ('review', 'rejected', 'queued') and old.status is distinct from new.status then
    if exists (select 1 from content.video_youtube y where y.video_id = new.id and y.status in ('uploading', 'posted')) then
      raise exception 'This video is already on YouTube: remove it there first' using errcode = '55000';
    end if;
    delete from content.video_youtube y where y.video_id = new.id;
    if new.status = 'queued' then
      new.youtube_title := null;
      new.youtube_description := null;
    end if;
  end if;
  return new;
end$$;

drop trigger if exists videos_youtube_guard on content.videos;
create trigger videos_youtube_guard
  before update of status on content.videos
  for each row execute function content.video_youtube_guard();

-- ---------------------------------------------------------------------------
-- Worker API (content_service only)
-- ---------------------------------------------------------------------------

-- The link the description points to, before tracking tags are added.
create or replace function content.yt_link()
returns text
language sql stable security definer
set search_path = ''
as $$
  select coalesce(s.youtube_link, b.website_url)
    from content.video_settings s
    left join content.brand_profile b on true;
$$;

-- The title and description made with the video. Overwrites: a remake starts over.
create or replace function content.yt_save_text(_id uuid, _title text, _description text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.videos
     set youtube_title = nullif(left(btrim(regexp_replace(_title, '[<>]', '', 'g')), 100), ''),
         youtube_description = left(btrim(regexp_replace(_description, '[<>]', '', 'g')), 4900),
         updated_at = now()
   where id = _id and status in ('rendering', 'review');
$$;

-- Videos whose time has come for YouTube: approved (or already gone to Instagram), with a file,
-- posting time after YouTube was switched on, and not yet sent or waiting to resume or retry.
create or replace function content.yt_due(_limit integer default 3)
returns table (
  id uuid, status text, yt_status text, upload_uri text, attempts smallint, started_at timestamptz,
  title text, description text, hashtags text[], headline text, caption text, video_path text, size_bytes integer,
  privacy text, category text, synthetic boolean)
language sql stable security definer
set search_path = ''
as $$
  select v.id, v.status, y.status, y.upload_uri, coalesce(y.attempts, 0::smallint), y.started_at,
         v.youtube_title, v.youtube_description, v.hashtags, v.headline, v.caption, v.video_path, v.size_bytes,
         s.youtube_privacy, s.youtube_category, s.youtube_synthetic
    from content.videos v
    cross join content.video_settings s
    left join content.video_youtube y on y.video_id = v.id
   where s.youtube_enabled
     and s.youtube_enabled_at is not null
     and v.status in ('approved', 'publishing', 'published', 'failed')
     and v.scheduled_for is not null and v.scheduled_for <= now()
     and v.scheduled_for >= s.youtube_enabled_at
     and v.video_path is not null and v.files_removed_at is null
     and (y.video_id is null
       or y.status = 'uploading'
       or (y.status = 'pending' and coalesce(y.next_attempt_at, now()) <= now()))
   order by v.scheduled_for
   limit greatest(1, least(coalesce(_limit, 3), 10));
$$;

-- Claims a video for upload and keeps the upload session. False = another run has it or it is done.
create or replace function content.yt_begin(_id uuid, _upload_uri text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer;
begin
  insert into content.video_youtube (video_id, status, upload_uri)
  values (_id, 'uploading', _upload_uri)
  on conflict (video_id) do update
     set status = 'uploading',
         upload_uri = coalesce(excluded.upload_uri, content.video_youtube.upload_uri),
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

-- The upload finished: YouTube gave the video an id. With Instagram off, the video counts as published.
create or replace function content.yt_posted(_id uuid, _youtube_id text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  update content.video_youtube
     set status = 'posted', youtube_id = _youtube_id, upload_uri = null, posted_at = now(), last_error = null,
         updated_at = now()
   where video_id = _id and status in ('pending', 'uploading');
  if not found then
    raise exception 'YouTube upload % is not in progress', _id using errcode = '55000';
  end if;
  update content.video_settings set youtube_last_posted_at = now(), youtube_last_error = null;
  update content.videos v
     set status = 'published', published_at = coalesce(v.published_at, now()), updated_at = now()
   where v.id = _id and v.status = 'approved'
     and not (select s.instagram_enabled from content.video_settings s);
  insert into content.events (video_id, kind, detail)
  values (_id, 'youtube_posted', jsonb_build_object('youtube_id', _youtube_id));
end$$;

-- A failed upload. Retryable and under 3 tries: waits 30 minutes per try, keeping the session to resume.
create or replace function content.yt_failed(_id uuid, _error text, _retryable boolean)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _status text;
begin
  insert into content.video_youtube (video_id, status) values (_id, 'pending') on conflict (video_id) do nothing;
  update content.video_youtube
     set attempts = attempts + 1,
         status = case when _retryable and attempts + 1 < 3 then 'pending' else 'failed' end,
         next_attempt_at = case when _retryable and attempts + 1 < 3
                                then now() + (attempts + 1) * interval '30 minutes' end,
         last_error = left(_error, 500), updated_at = now()
   where video_id = _id and status in ('pending', 'uploading')
  returning status into _status;
  if _status is null then
    raise exception 'YouTube upload % is not in progress', _id using errcode = '55000';
  end if;
  insert into content.events (video_id, kind, detail)
  values (_id, 'youtube_' || _status, jsonb_build_object('error', left(_error, 300)));
  return _status;
end$$;

-- A problem with the YouTube connection itself (sign-in, quota): shown on the admin page.
create or replace function content.yt_channel_error(_error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.video_settings set youtube_last_error = left(_error, 500);
$$;

-- Files stay while YouTube still needs them.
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
     and not exists (select 1 from content.video_youtube y where y.video_id = v.id and y.status in ('pending', 'uploading'))
   order by v.updated_at
   limit greatest(1, least(coalesce(_limit, 20), 100));
$$;

-- ---------------------------------------------------------------------------
-- Admin API
-- ---------------------------------------------------------------------------

-- The YouTube side of the videos on screen (the video list itself is unchanged from C2).
create or replace function public.content_admin_youtube_list(_ids uuid[])
returns table (
  video_id uuid, youtube_title text, youtube_description text, youtube_status text, youtube_id text,
  youtube_error text, youtube_posted_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select v.id, v.youtube_title, v.youtube_description, y.status, y.youtube_id, y.last_error, y.posted_at
      from content.videos v
      left join content.video_youtube y on y.video_id = v.id
     where v.id = any (coalesce(_ids[1:200], '{}'));
end$$;

-- Edits the YouTube title and description of a video YouTube hasn't been sent yet.
create or replace function public.content_admin_youtube_update(_id uuid, _title text, _description text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before jsonb;
  _title_clean text := btrim(coalesce(_title, ''));
  _desc_clean text := btrim(coalesce(_description, ''));
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object('youtube_title', youtube_title, 'youtube_description', youtube_description, 'status', status)
    into _before from content.videos where id = _id for update;
  if _before is null then
    raise exception 'video not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from content.video_youtube y where y.video_id = _id and y.status in ('uploading', 'posted')) then
    raise exception 'This video is already on YouTube, so change it there' using errcode = '55000';
  end if;
  if _before ->> 'status' not in ('review', 'approved', 'publishing', 'published', 'failed') then
    raise exception 'Wait until the video is made before editing its YouTube text' using errcode = '55000';
  end if;
  if char_length(_title_clean) not between 1 and 100 or char_length(_desc_clean) > 4900 then
    raise exception 'The title needs 1 to 100 characters and the description at most 4,900' using errcode = '23514';
  end if;
  if _title_clean ~ '[<>]' or _desc_clean ~ '[<>]' then
    raise exception 'YouTube doesn''t allow < or > in titles or descriptions' using errcode = '23514';
  end if;
  update content.videos set youtube_title = _title_clean, youtube_description = _desc_clean, updated_at = now()
   where id = _id;
  insert into content.events (video_id, kind, detail) values (_id, 'youtube_text_edited', jsonb_build_object('by', auth.uid()));
  perform public.write_audit('content.youtube_text_edited', 'content_video', _id::text, _before - 'status',
    jsonb_build_object('youtube_title', _title_clean, 'youtube_description', _desc_clean));
end$$;

-- Lets a failed YouTube upload try again (Instagram is unaffected).
create or replace function public.content_admin_youtube_retry(_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update content.video_youtube
     set status = 'pending', attempts = 0, next_attempt_at = null, last_error = null, updated_at = now()
   where video_id = _id and status = 'failed';
  if not found then
    raise exception 'Only a failed YouTube upload can be tried again' using errcode = '55000';
  end if;
  insert into content.events (video_id, kind, detail) values (_id, 'youtube_retry', jsonb_build_object('by', auth.uid()));
  perform public.write_audit('content.youtube_retry', 'content_video', _id::text, null, null);
end$$;

create or replace function public.content_admin_youtube_save_settings(
  _enabled boolean, _privacy text, _category text, _synthetic boolean, _link text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before jsonb;
  _link_clean text := nullif(btrim(coalesce(_link, '')), '');
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object('youtube_enabled', youtube_enabled, 'youtube_privacy', youtube_privacy,
                            'youtube_category', youtube_category, 'youtube_synthetic', youtube_synthetic,
                            'youtube_link', youtube_link)
    into _before from content.video_settings for update;
  update content.video_settings
     set youtube_enabled = _enabled,
         -- Only videos due after YouTube is switched on are sent, so old ones don't all go at once.
         youtube_enabled_at = case when _enabled and not youtube_enabled then now()
                                   when _enabled then youtube_enabled_at end,
         youtube_privacy = _privacy, youtube_category = btrim(_category), youtube_synthetic = _synthetic,
         youtube_link = _link_clean,
         youtube_last_error = case when _enabled then youtube_last_error end,
         updated_by = auth.uid(), updated_at = now();
  perform public.write_audit('content.youtube_settings_saved', 'content_video_settings', 'video_settings', _before,
    jsonb_build_object('youtube_enabled', _enabled, 'youtube_privacy', _privacy, 'youtube_category', btrim(_category),
                       'youtube_synthetic', _synthetic, 'youtube_link', _link_clean));
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table content.video_youtube enable row level security;
revoke all on content.video_youtube from public, anon, authenticated;
grant select on content.video_youtube to content_service;
drop policy if exists video_youtube_service_read on content.video_youtube;
create policy video_youtube_service_read on content.video_youtube for select to content_service using (true);

revoke execute on function
  content.video_youtube_guard(),
  content.yt_link(),
  content.yt_save_text(uuid, text, text),
  content.yt_due(integer),
  content.yt_begin(uuid, text),
  content.yt_posted(uuid, text),
  content.yt_failed(uuid, text, boolean),
  content.yt_channel_error(text),
  content.video_files_to_remove(integer)
  from public, anon, authenticated;
grant execute on function
  content.yt_link(),
  content.yt_save_text(uuid, text, text),
  content.yt_due(integer),
  content.yt_begin(uuid, text),
  content.yt_posted(uuid, text),
  content.yt_failed(uuid, text, boolean),
  content.yt_channel_error(text),
  content.video_files_to_remove(integer)
  to content_service;

revoke execute on function
  public.content_admin_youtube_list(uuid[]),
  public.content_admin_youtube_update(uuid, text, text),
  public.content_admin_youtube_retry(uuid),
  public.content_admin_youtube_save_settings(boolean, text, text, boolean, text)
  from public, anon;
grant execute on function
  public.content_admin_youtube_list(uuid[]),
  public.content_admin_youtube_update(uuid, text, text),
  public.content_admin_youtube_retry(uuid),
  public.content_admin_youtube_save_settings(boolean, text, text, boolean, text)
  to authenticated;
