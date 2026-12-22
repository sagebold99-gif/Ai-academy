-- Supabase loads the pg-safeupdate guard for the website's database connection (the "authenticator" role), which
-- refuses any UPDATE or DELETE without a WHERE clause. Seventeen functions updated a one-row settings table with a
-- bare UPDATE, so "Make me the superadmin", the daily digest, Learning team, brand, video, YouTube, news-page,
-- trial-reel and research-video settings all failed on production with "UPDATE requires a WHERE clause" (test results, bug B10).
-- Each function below is the latest definition, unchanged except that its singleton UPDATE now ends in
-- "where id" (every settings table has the single row id = true). Worker-side functions get the same change so
-- they keep working if the guard is ever loaded for the worker role too. create or replace keeps owners and grants.
-- supabase/tests/48_safeupdate_test.sql fails if any function adds a bare UPDATE or DELETE again.

-- public.ops_admin_claim_superadmin: 1 UPDATE(s) given a WHERE (from 20261223100000_ops_v2_runtime.sql)
create or replace function public.ops_admin_claim_superadmin()
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _current uuid;
begin
  if not public.has_role('admin', _uid) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select superadmin_id into _current from ops.settings for update;
  if _current is not null and public.has_role('admin', _current) then
    raise exception 'There is a superadmin already. Only they can hand it on.' using errcode = '55000';
  end if;
  update ops.settings set superadmin_id = _uid, updated_by = _uid, updated_at = now() where id;
  perform public.write_audit('ops.superadmin_set', 'ops_settings', 'superadmin',
    jsonb_build_object('superadmin_id', _current), jsonb_build_object('superadmin_id', _uid));
end$$;

-- public.ops_owner_hand_superadmin: 1 UPDATE(s) given a WHERE (from 20261223100000_ops_v2_runtime.sql)
create or replace function public.ops_owner_hand_superadmin(_to uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
begin
  if not public.is_superadmin(_uid) then
    raise exception 'Only the superadmin can hand it on.' using errcode = '42501';
  end if;
  if _to is null or not public.has_role('admin', _to) then
    raise exception 'The new superadmin must be an admin.' using errcode = '22023';
  end if;
  update ops.settings set superadmin_id = _to, updated_by = _uid, updated_at = now() where id;
  perform public.write_audit('ops.superadmin_set', 'ops_settings', 'superadmin',
    jsonb_build_object('superadmin_id', _uid), jsonb_build_object('superadmin_id', _to));
end$$;

-- public.ops_admin_save_settings: 1 UPDATE(s) given a WHERE (from 20261222200000_ops_s1_orchestrator.sql)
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
         updated_by = auth.uid(), updated_at = now() where id;
  perform public.write_audit('ops.settings_saved', 'ops_settings', 'settings', _before,
    jsonb_build_object('digest_enabled', _digest_enabled, 'digest_replaces_review_mail', _replace_review_mail));
end$$;

-- public.learn_admin_save_settings: 1 UPDATE(s) given a WHERE (from 20261222400000_ops_s4_learning.sql)
create or replace function public.learn_admin_save_settings(
  _tutor_enabled boolean, _tutor_auto_answer boolean, _nudge_inactive boolean, _nudge_certificate boolean)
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
  select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' into _before from learn.settings s for update;
  update learn.settings
     set tutor_enabled = coalesce(_tutor_enabled, false), tutor_auto_answer = coalesce(_tutor_auto_answer, false),
         nudge_inactive = coalesce(_nudge_inactive, false), nudge_certificate = coalesce(_nudge_certificate, false),
         updated_by = auth.uid(), updated_at = now() where id;
  perform public.write_audit('learn.settings_saved', 'learn_settings', 'settings', _before,
    jsonb_build_object('tutor_enabled', coalesce(_tutor_enabled, false), 'tutor_auto_answer', coalesce(_tutor_auto_answer, false),
                       'nudge_inactive', coalesce(_nudge_inactive, false), 'nudge_certificate', coalesce(_nudge_certificate, false)));
end$$;

-- public.content_admin_brand_save_profile: 1 UPDATE(s) given a WHERE (from 20261219100000_content_branding_agents.sql)
create or replace function public.content_admin_brand_save_profile(
  _academy_name text, _tagline text, _audience text, _voice text, _key_messages text[], _website_url text,
  _linkedin_hashtags text[], _instagram_hashtags text[], _banned_words text[], _brand_color text, _auto_approve boolean)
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
  select to_jsonb(p) - 'id' - 'updated_at' - 'updated_by' into _before from content.brand_profile p for update;
  update content.brand_profile
     set academy_name = btrim(_academy_name), tagline = nullif(btrim(_tagline), ''), audience = btrim(_audience),
         voice = btrim(_voice), key_messages = coalesce(_key_messages, '{}'), website_url = nullif(btrim(_website_url), ''),
         linkedin_hashtags = coalesce(_linkedin_hashtags, '{}'), instagram_hashtags = coalesce(_instagram_hashtags, '{}'),
         banned_words = coalesce(_banned_words, '{}'), brand_color = _brand_color,
         auto_approve = coalesce(_auto_approve, false), updated_by = auth.uid(), updated_at = now() where id;
  perform public.write_audit('content.brand_profile_saved', 'content_brand_profile', 'profile', _before,
    (select to_jsonb(p) - 'id' - 'updated_at' - 'updated_by' from content.brand_profile p));
end$$;

-- public.content_admin_video_save_settings: 1 UPDATE(s) given a WHERE (from 20261220100000_content_c2_video.sql)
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
         updated_by = auth.uid(), updated_at = now() where id;
  perform public.write_audit('content.video_settings_saved', 'content_video_settings', 'video_settings', _before,
    (select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' - 'last_error' - 'last_published_at' from content.video_settings s));
end$$;

-- public.content_admin_youtube_save_settings: 1 UPDATE(s) given a WHERE (from 20261221100000_content_c3_youtube.sql)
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
         updated_by = auth.uid(), updated_at = now() where id;
  perform public.write_audit('content.youtube_settings_saved', 'content_video_settings', 'video_settings', _before,
    jsonb_build_object('youtube_enabled', _enabled, 'youtube_privacy', _privacy, 'youtube_category', btrim(_category),
                       'youtube_synthetic', _synthetic, 'youtube_link', _link_clean));
end$$;

-- public.content_admin_news_save_settings: 1 UPDATE(s) given a WHERE (from 20261222100000_content_c4_insights.sql)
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
  update content.video_settings set news_page_enabled = _enabled, updated_by = auth.uid(), updated_at = now() where id;
  perform public.write_audit('content.news_page_saved', 'content_video_settings', 'video_settings',
    jsonb_build_object('news_page_enabled', _before), jsonb_build_object('news_page_enabled', _enabled));
end$$;

-- public.content_admin_reels_trial_save: 1 UPDATE(s) given a WHERE (from 20261222100000_content_c4_insights.sql)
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
  update content.video_settings set reels_trial = _clean, updated_by = auth.uid(), updated_at = now() where id;
  perform public.write_audit('content.reels_trial_saved', 'content_video_settings', 'video_settings',
    jsonb_build_object('reels_trial', _before), jsonb_build_object('reels_trial', _clean));
end$$;

-- content.video_mark_published: 1 UPDATE(s) given a WHERE (from 20261220100000_content_c2_video.sql)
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
  update content.video_settings set last_published_at = now(), last_error = null where id;
  insert into content.events (video_id, kind, detail)
  values (_id, 'video_published', jsonb_build_object('external_id', left(_external_id, 200)));
end$$;

-- content.video_mark_failed: 1 UPDATE(s) given a WHERE (from 20261220100000_content_c2_video.sql)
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
  update content.video_settings set last_error = left(_error, 500) where id;
  insert into content.events (video_id, kind, detail)
  values (_id, 'video_publish_failed', jsonb_build_object('error', left(_error, 500), 'now', _status));
  return _status;
end$$;

-- content.video_channel_error: 1 UPDATE(s) given a WHERE (from 20261220100000_content_c2_video.sql)
create or replace function content.video_channel_error(_error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.video_settings set last_error = left(_error, 500) where id;
$$;

-- content.yt_posted: 1 UPDATE(s) given a WHERE (from 20261221100000_content_c3_youtube.sql)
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
  update content.video_settings set youtube_last_posted_at = now(), youtube_last_error = null where id;
  update content.videos v
     set status = 'published', published_at = coalesce(v.published_at, now()), updated_at = now()
   where v.id = _id and v.status = 'approved'
     and not (select s.instagram_enabled from content.video_settings s);
  insert into content.events (video_id, kind, detail)
  values (_id, 'youtube_posted', jsonb_build_object('youtube_id', _youtube_id));
end$$;

-- content.yt_channel_error: 1 UPDATE(s) given a WHERE (from 20261221100000_content_c3_youtube.sql)
create or replace function content.yt_channel_error(_error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.video_settings set youtube_last_error = left(_error, 500) where id;
$$;

-- ops.send_digest: 1 UPDATE(s) given a WHERE (from 20261222200000_ops_s1_orchestrator.sql)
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
  update ops.settings set last_digest_on = _today where id;
  return _sent;
end$$;

-- ops.audit_run: 1 UPDATE(s) given a WHERE (from 20261223100000_ops_v2_runtime.sql)
create or replace function ops.audit_run()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _r jsonb;
  _n integer;
begin
  select jsonb_build_object(
    -- An outward task that was carried out without the superadmin of the time (or with no decision at all).
    'outward_without_owner', (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                               where y.outward and t.state in ('approved', 'rejected', 'sent_back')
                                 and (t.decided_by is null or t.decided_at is null)),
    -- Running past the claim by more than an hour, or queued for over two days while the agent is on.
    'stuck_running', (select count(*)::int from ops.tasks t where t.state = 'running' and t.lease_until < now() - interval '1 hour'),
    'stuck_queued', (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                       join ops.agents a on a.key = y.agent
                      where t.state = 'queued' and t.created_at < now() - interval '2 days'
                        and a.enabled and a.stopped_at is null),
    -- Waiting for the owner for more than 7 days (reported, not a rule break).
    'waiting_long', (select count(*)::int from ops.tasks t where t.state = 'awaiting_owner' and t.created_at < now() - interval '7 days'),
    -- Agent memory with no source task.
    'memory_untraced', (select count(*)::int from ops.memory m where m.written_by <> 'owner' and m.source_task is null),
    -- A task with no history row.
    'tasks_without_history', (select count(*)::int from ops.tasks t
                               where not exists (select 1 from ops.task_events e where e.task_id = t.id))
  ) into _r;
  _n := (_r ->> 'outward_without_owner')::int + (_r ->> 'stuck_running')::int + (_r ->> 'stuck_queued')::int
      + (_r ->> 'memory_untraced')::int + (_r ->> 'tasks_without_history')::int;
  update ops.settings set last_audit = _r || jsonb_build_object('problems', _n), last_audit_at = now() where id;
  return _n;
end$$;

-- From 20261224100000_content_research_r2.sql
create or replace function public.content_admin_research_save_settings(_enabled boolean, _per_day smallint, _max_age_days smallint)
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
  if _enabled is null or _per_day is null or _per_day not between 1 and 3 or _max_age_days is null
     or _max_age_days not between 2 and 30 then
    raise exception 'Research videos: 1 to 3 a day, papers 2 to 30 days old' using errcode = '23514';
  end if;
  select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' into _before from content.research_settings s;
  update content.research_settings
     set enabled = _enabled, per_day = _per_day, max_age_days = _max_age_days, updated_by = auth.uid(), updated_at = now()
   where id;
  perform public.write_audit('content.research_settings_saved', 'content_research_settings', 'research_settings', _before,
    (select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' from content.research_settings s));
end$$;
