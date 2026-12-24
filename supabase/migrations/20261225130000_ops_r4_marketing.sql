-- =============================================================================
-- Agent team step R4, marketing group (docs/automation/r4-agents.md):
--
-- * Designer (designer)            design.card     a branded image card preview and design checks for each social post
--                                                  waiting for review. Internal: the preview and findings are saved on
--                                                  the post (content.brand_posts.preview_*). Nothing leaves the academy.
-- * Community manager (community)  community.pull  every half hour: new comments on the academy's YouTube videos and
--                                                  Instagram posts of the last 30 days
--                                  community.sort  rules, then a model label; questions and complaints get a reply
--                                                  draft in the brand voice
--                                  community.reply (outward) the superadmin approves the reply
--                                  community.post  posts the approved reply, once (max_attempts 1)
--                                  Comments are never hidden or deleted automatically.
-- * Email marketer (email-marketer) email.draft    Fridays (IST): the weekly newsletter draft from the week's picked
--                                                  stories and approved posts
--                                  email.campaign  (outward) the superadmin approves; one email per confirmed
--                                                  subscriber, at most 90 a day (IST)
--   notify.subscribers with double opt-in: public.newsletter_subscribe / _confirm / _unsubscribe.
--
-- The three agents are marked built but stay switched off (an agent that was on while unbuilt is switched off), so
-- nothing starts without the owner's yes. Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Agents
-- ---------------------------------------------------------------------------
update ops.agents
   set enabled = case when built then enabled else false end, built = true
 where key in ('designer', 'community', 'email-marketer');
update ops.agents a
   set job = d.job, route = d.route
  from (values
    ('designer',       'Draws a preview of each social post''s image card and checks it (text fit, banned words, colour contrast) before you review it.', null),
    ('community',      'Every half hour: new YouTube and Instagram comments, sorted into questions, praise, spam and complaints; reply drafts wait for your approval.', 'hub-fast'),
    ('email-marketer', 'Fridays: the weekly newsletter from the week''s stories and posts; it goes to confirmed subscribers only after you approve it.', 'hub-json')
  ) as d (key, job, route)
 where a.key = d.key;

-- ---------------------------------------------------------------------------
-- Designer: previews on social posts
-- ---------------------------------------------------------------------------
alter table content.brand_posts
  -- A link to the rendered card as it was when drawn (signed, it expires); the page signs a fresh one from preview_path.
  add column if not exists preview_url text check (preview_url ~ '^https://[^\s<>]+$' and char_length(preview_url) <= 2000),
  add column if not exists preview_path text check (preview_path ~ '^previews/[0-9a-f-]{36}\.jpg$'),
  -- ["finding", ...] from the Designer's checks; [] = all fine.
  add column if not exists design_findings jsonb check (design_findings is null or jsonb_typeof(design_findings) = 'array'),
  add column if not exists previewed_at timestamptz,
  -- The post's updated_at the preview was drawn for: an edit after it makes the preview out of date.
  add column if not exists preview_for timestamptz;

-- Saves the Designer's preview and findings on the post, only if the post wasn't changed since the task was made.
create or replace function ops.done_design_card(_task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _path text;
  _url text;
  _findings jsonb;
begin
  select * into _t from ops.tasks where id = _task;
  _path := case when (_t.output ->> 'preview_path') ~ '^previews/[0-9a-f-]{36}\.jpg$' then _t.output ->> 'preview_path' end;
  _url := case when (_t.output ->> 'preview_url') ~ '^https://[^\s<>]+$' and char_length(_t.output ->> 'preview_url') <= 2000
               then _t.output ->> 'preview_url' end;
  _findings := coalesce((select jsonb_agg(left(f, 300)) from (
                 select jsonb_array_elements_text(case when jsonb_typeof(_t.output -> 'findings') = 'array'
                                                       then _t.output -> 'findings' else '[]'::jsonb end) as f
                  limit 20) x), '[]'::jsonb);
  update content.brand_posts p
     set preview_path = _path, preview_url = case when _path is not null then _url end,
         design_findings = _findings, previewed_at = now(), preview_for = p.updated_at
   where p.id = (_t.input ->> 'post_id')::uuid
     and p.updated_at = (_t.input ->> 'updated_at')::timestamptz;
end$$;

-- Posts waiting for review that get an image card (Instagram always, LinkedIn when its channel has images on) and have
-- no preview for their latest text.
create or replace function ops.scan_design_cards()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _p record;
  _key text;
  _n integer := 0;
begin
  for _p in
    select p.id, p.platform, p.kind, p.body, p.image_headline, p.image_subline, p.updated_at, f.kind as fact_kind,
           b.academy_name, b.brand_color, b.website_url, b.banned_words
      from content.brand_posts p
      join content.brand_channels c on c.platform = p.platform
      left join content.brand_facts f on f.id = p.fact_id
      cross join content.brand_profile b
     where p.status = 'review'
       and (c.with_image or p.platform = 'instagram')
       and (p.preview_for is null or p.preview_for < p.updated_at)
     order by p.scheduled_for, p.id
     limit 20
  loop
    _key := 'design:' || _p.id || ':' || extract(epoch from _p.updated_at)::text;
    continue when exists (select 1 from ops.tasks t where t.idem_key = _key);
    perform ops.task_create('design.card', jsonb_build_object(
      'post_id', _p.id, 'platform', _p.platform, 'kind', _p.kind, 'fact_kind', _p.fact_kind,
      'body', left(_p.body, 2000), 'image_headline', _p.image_headline, 'image_subline', _p.image_subline,
      'updated_at', _p.updated_at,
      'profile', jsonb_build_object('academy_name', _p.academy_name, 'brand_color', _p.brand_color,
                                    'website_url', _p.website_url, 'banned_words', to_jsonb(_p.banned_words))
    ), null, _key);
    _n := _n + 1;
  end loop;
  return _n;
end$$;

-- Admin > Content > Social posts: the Designer's preview and findings for posts that haven't gone out.
create or replace function public.content_admin_brand_previews()
returns table (post_id uuid, preview_path text, design_findings jsonb, previewed_at timestamptz, current boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, p.preview_path, p.design_findings, p.previewed_at, p.preview_for = p.updated_at
      from content.brand_posts p
     where p.previewed_at is not null and p.status in ('review', 'redraft', 'approved', 'rejected', 'failed')
     order by p.scheduled_for
     limit 300;
end$$;

-- ---------------------------------------------------------------------------
-- Community manager: comments
-- ---------------------------------------------------------------------------
create table if not exists content.comments (
  id                bigint generated always as identity primary key,
  platform          text not null check (platform in ('youtube', 'instagram')),
  external_id       text not null check (external_id ~ '^[A-Za-z0-9_.-]{3,120}$'),
  media_external_id text not null check (media_external_id ~ '^[A-Za-z0-9_.-]{3,120}$'),
  -- The commenter's public handle only (no name, no profile link).
  author            text check (char_length(author) <= 100),
  text              text not null check (char_length(text) between 1 and 2000),
  published_at      timestamptz,
  label             text check (label in ('question', 'praise', 'spam', 'complaint', 'other')),
  reply_draft       text check (char_length(reply_draft) <= 1000),
  reply_text        text check (char_length(reply_text) <= 1000),
  status            text not null default 'new'
                      check (status in ('new', 'sorted', 'awaiting', 'approved', 'posted', 'ignored', 'failed')),
  reply_external_id text check (char_length(reply_external_id) <= 200),
  last_error        text check (char_length(last_error) <= 300),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint comments_platform_external_key unique (platform, external_id)
);
create index if not exists comments_media_idx on content.comments (platform, media_external_id, published_at desc);
create index if not exists comments_status_idx on content.comments (status, updated_at);
alter table content.comments enable row level security;
revoke all on content.comments from public, anon, authenticated;

-- A pull stores the comments it handed to the sorter (from its own hand-offs), so the next pull skips them.
create or replace function ops.done_community_pull(_task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into content.comments (platform, external_id, media_external_id, author, text, published_at)
  select c.input ->> 'platform', c.input ->> 'external_id', c.input ->> 'media_id',
         nullif(left(c.input ->> 'author', 100), ''), left(c.input ->> 'text', 2000),
         case when (c.input ->> 'published_at') ~ '^\d{4}-\d{2}-\d{2}T' then (c.input ->> 'published_at')::timestamptz end
    from ops.tasks c
   where c.parent_id = _task and c.type = 'community.sort'
     and (c.input ->> 'platform') in ('youtube', 'instagram')
     and (c.input ->> 'external_id') ~ '^[A-Za-z0-9_.-]{3,120}$'
     and (c.input ->> 'media_id') ~ '^[A-Za-z0-9_.-]{3,120}$'
     and char_length(coalesce(c.input ->> 'text', '')) between 1 and 2000
  on conflict (platform, external_id) do nothing;
end$$;

-- The sorter's label: questions and complaints wait for a reply (its draft goes to the superadmin), spam is ignored
-- (never hidden or deleted), praise and other comments are sorted with no reply.
create or replace function ops.done_community_sort(_task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _label text;
  _draft text;
begin
  select * into _t from ops.tasks where id = _task;
  _label := _t.output ->> 'label';
  if _label is null or _label not in ('question', 'praise', 'spam', 'complaint', 'other') then
    return;
  end if;
  _draft := nullif(left(btrim(coalesce(_t.output ->> 'reply_draft', '')), 1000), '');
  update content.comments c
     set label = _label,
         reply_draft = coalesce(_draft, c.reply_draft),
         status = case when _label in ('question', 'complaint') and _draft is not null then 'awaiting'
                       when _label = 'spam' then 'ignored' else 'sorted' end,
         updated_at = now()
   where c.platform = _t.input ->> 'platform' and c.external_id = _t.input ->> 'external_id'
     and c.status in ('new', 'sorted', 'awaiting');
end$$;

-- Approved reply: recorded on the comment (the edited draft wins) and one community.post task posts it. A comment
-- whose reply was already approved or posted can't get a second one.
create or replace function ops.effect_community_reply(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _c content.comments;
  _reply text;
  _post bigint;
begin
  select * into _t from ops.tasks where id = _task;
  _reply := btrim(coalesce(nullif(btrim(_edited ->> 'draft'), ''), _t.input ->> 'draft', ''));
  if char_length(_reply) not between 2 and 1000 then
    raise exception 'The reply must be 2 to 1,000 characters.' using errcode = '22023';
  end if;
  select * into _c from content.comments c
   where c.platform = _t.input ->> 'platform' and c.external_id = _t.input ->> 'external_id'
   for update;
  if _c.id is null then
    raise exception 'That comment is no longer stored. Reject this draft.' using errcode = 'P0002';
  end if;
  if _c.status in ('approved', 'posted') then
    raise exception 'A reply to this comment was already approved. Reject this draft.' using errcode = '55000';
  end if;
  update content.comments c
     set reply_text = _reply, status = 'approved', last_error = null, updated_at = now()
   where c.id = _c.id;
  _post := ops.task_create('community.post',
    jsonb_build_object('platform', _c.platform, 'external_id', _c.external_id, 'media_id', _c.media_external_id,
                       'reply', _reply),
    _task, 'community-post:' || _c.platform || ':' || _c.external_id);
  return jsonb_build_object('reply_approved', _reply, 'post_task', _post,
                            'edited', _reply is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

-- The reply is on the network: the comment is marked posted with the reply's id.
create or replace function ops.done_community_post(_task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
begin
  select * into _t from ops.tasks where id = _task;
  update content.comments c
     set status = 'posted', reply_external_id = left(_t.output ->> 'reply_id', 200), last_error = null, updated_at = now()
   where c.platform = _t.input ->> 'platform' and c.external_id = _t.input ->> 'external_id'
     and c.status in ('approved', 'failed');
end$$;

-- Every half hour, one pull per slot, only when YouTube or Instagram is connected and something was posted there in
-- the last 30 days, and never while an earlier pull is still open (so a comment is handed on once). Also tidies:
-- a rejected reply leaves its comment ignored; a post that failed marks its comment failed.
create or replace function ops.scan_community()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _yt_on boolean;
  _ig_on boolean;
  _yt jsonb;
  _ig jsonb;
  _slot text;
  _key text;
begin
  update content.comments c
     set status = 'ignored', updated_at = now()
   where c.status = 'awaiting'
     and exists (select 1 from ops.tasks t where t.type = 'community.reply' and t.state = 'rejected'
                    and t.input ->> 'platform' = c.platform and t.input ->> 'external_id' = c.external_id)
     and not exists (select 1 from ops.tasks t where t.type in ('community.reply', 'community.sort')
                        and t.state in ('awaiting_owner', 'queued', 'running')
                        and t.input ->> 'platform' = c.platform and t.input ->> 'external_id' = c.external_id);
  update content.comments c
     set status = 'failed', last_error = left(coalesce(t.error, 'posting failed'), 300), updated_at = now()
    from ops.tasks t
   where c.status = 'approved' and t.type = 'community.post' and t.state = 'failed'
     and t.idem_key = 'community-post:' || c.platform || ':' || c.external_id;

  if exists (select 1 from ops.tasks t where t.type = 'community.pull' and t.state in ('queued', 'running')) then
    return 0;
  end if;
  select coalesce(v.youtube_enabled, false), coalesce(v.instagram_enabled, false)
         or exists (select 1 from content.brand_channels b where b.platform = 'instagram' and b.enabled)
    into _yt_on, _ig_on
    from content.video_settings v;

  -- Per video or post: since = the newest stored comment's time; known = stored ids from an hour before it on.
  with media as (
    select y.youtube_id as media_id, y.posted_at as posted
      from content.video_youtube y
     where coalesce(_yt_on, false) and y.status = 'posted' and y.youtube_id is not null
       and y.posted_at > now() - interval '30 days'
     order by y.posted_at desc
     limit 15
  )
  select coalesce(jsonb_agg(jsonb_build_object('media_id', m.media_id, 'since', s.since, 'known', coalesce(k.ids, '[]'::jsonb))
                            order by m.posted desc), '[]'::jsonb)
    into _yt
    from media m
    left join lateral (select max(c.published_at) as since from content.comments c
                        where c.platform = 'youtube' and c.media_external_id = m.media_id) s on true
    left join lateral (select jsonb_agg(c.external_id) as ids from (
                         select c.external_id from content.comments c
                          where c.platform = 'youtube' and c.media_external_id = m.media_id
                            and (s.since is null or c.published_at is null or c.published_at >= s.since - interval '1 hour')
                          order by c.published_at desc nulls first limit 100) c) k on true;

  with media as (
    select x.media_id, max(x.posted) as posted from (
      select v.external_id as media_id, v.published_at as posted
        from content.videos v
       where v.status = 'published' and v.external_id ~ '^[0-9]{5,30}$' and v.published_at > now() - interval '30 days'
      union all
      select p.external_id, p.published_at
        from content.brand_posts p
       where p.platform = 'instagram' and p.status = 'published' and p.external_id ~ '^[0-9]{5,30}$'
         and p.published_at > now() - interval '30 days'
    ) x
     where coalesce(_ig_on, false)
     group by x.media_id
     order by max(x.posted) desc
     limit 15
  )
  select coalesce(jsonb_agg(jsonb_build_object('media_id', m.media_id, 'since', s.since, 'known', coalesce(k.ids, '[]'::jsonb))
                            order by m.posted desc), '[]'::jsonb)
    into _ig
    from media m
    left join lateral (select max(c.published_at) as since from content.comments c
                        where c.platform = 'instagram' and c.media_external_id = m.media_id) s on true
    left join lateral (select jsonb_agg(c.external_id) as ids from (
                         select c.external_id from content.comments c
                          where c.platform = 'instagram' and c.media_external_id = m.media_id
                            and (s.since is null or c.published_at is null or c.published_at >= s.since - interval '1 hour')
                          order by c.published_at desc nulls first limit 100) c) k on true;

  if jsonb_array_length(_yt) = 0 and jsonb_array_length(_ig) = 0 then
    return 0;
  end if;
  _slot := to_char(date_bin(interval '30 minutes', now(), timestamptz '2026-01-01 00:00+00') at time zone 'UTC',
                   'YYYY-MM-DD"T"HH24:MI');
  _key := 'community-pull:' || _slot;
  if exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  perform ops.task_create('community.pull', jsonb_build_object(
    'slot', _slot, 'youtube', _yt, 'instagram', _ig,
    'brand', (select jsonb_build_object('academy_name', b.academy_name, 'voice', b.voice, 'website_url', b.website_url,
                                        'banned_words', to_jsonb(b.banned_words))
                from content.brand_profile b)
  ), null, _key);
  return 1;
end$$;

-- ---------------------------------------------------------------------------
-- Email marketer: newsletter subscribers (double opt-in)
-- ---------------------------------------------------------------------------
create table if not exists notify.subscribers (
  id                uuid primary key default gen_random_uuid(),
  email             extensions.citext not null unique
                      check (char_length(email) between 6 and 254 and email ~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$'),
  source            text not null default 'site' check (source ~ '^[a-z][a-z0-9-]{1,29}$'),
  confirm_token     text unique check (confirm_token ~ '^[0-9a-f]{64}$'),
  confirm_sent_at   timestamptz,
  confirmed_at      timestamptz,
  unsubscribe_token text not null unique check (unsubscribe_token ~ '^[0-9a-f]{64}$'),
  unsubscribed_at   timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists subscribers_confirmed_idx on notify.subscribers (confirmed_at) where unsubscribed_at is null;
alter table notify.subscribers enable row level security;
revoke all on notify.subscribers from public, anon, authenticated;

-- 64 hex characters (two random UUIDs without dashes: 244 random bits).
create or replace function notify.new_token()
returns text
language sql volatile
set search_path = ''
as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

-- Counts one hit against a fixed window for any subject (signed out too) and says whether it is within _max.
create or replace function notify.hit(_bucket text, _subject uuid, _max integer, _window_seconds integer)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _start timestamptz := to_timestamp(floor(extract(epoch from now()) / _window_seconds) * _window_seconds);
  _hits integer;
begin
  insert into public.rate_limits as r (bucket, subject, window_start, hits) values (_bucket, _subject, _start, 1)
  on conflict (bucket, subject, window_start) do update set hits = r.hits + 1
  returning hits into _hits;
  return _hits <= _max;
end$$;

-- Signs an address up, or sends its confirmation again. The answer is the same whether or not the address was known.
-- Limits: 5 an hour for a signed-in person, 3 confirmation emails a day per address (more are silently skipped),
-- 300 sign-ups an hour for the whole site.
create or replace function public.newsletter_subscribe(_email text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _clean text := lower(btrim(coalesce(_email, '')));
  _s notify.subscribers;
  _token text;
begin
  if char_length(_clean) not between 6 and 254 or _clean !~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$' then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if auth.uid() is not null and not public.check_rate_limit('newsletter.signup', 5, 3600) then
    raise exception 'Too many sign-ups in a short time. Please try again later.' using errcode = '22023';
  end if;
  if not notify.hit('newsletter.all', '00000000-0000-0000-0000-000000000000', 300, 3600) then
    raise exception 'Too many sign-ups right now. Please try again later.' using errcode = '22023';
  end if;
  if not notify.hit('newsletter.address', md5('newsletter:' || _clean)::uuid, 3, 86400) then
    return;
  end if;

  select * into _s from notify.subscribers s where s.email = _clean::extensions.citext for update;
  if _s.id is not null and _s.confirmed_at is not null and _s.unsubscribed_at is null then
    return; -- already on the list: nothing to send
  end if;
  if _s.id is null then
    insert into notify.subscribers (email, confirm_token, confirm_sent_at, unsubscribe_token)
    values (_clean, notify.new_token(), now(), notify.new_token())
    on conflict (email) do nothing
    returning * into _s;
    if _s.id is null then
      return;
    end if;
  else
    -- Not confirmed yet, or unsubscribed and back: a fresh confirmation.
    update notify.subscribers s
       set confirm_token = notify.new_token(), confirm_sent_at = now(), confirmed_at = null, unsubscribed_at = null,
           updated_at = now()
     where s.id = _s.id
    returning * into _s;
  end if;
  perform notify.enqueue('newsletter-confirm:' || _s.id || ':' || floor(extract(epoch from now()))::bigint,
                         'marketing.newsletter_confirm', 'email', _s.email::text, 'newsletter_confirm',
                         jsonb_build_object('token', _s.confirm_token));
end$$;

-- The link in the confirmation email (valid 7 days). True when the address is (now) confirmed.
create or replace function public.newsletter_confirm(_token text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _id uuid;
begin
  if coalesce(_token, '') !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  update notify.subscribers s
     set confirmed_at = coalesce(s.confirmed_at, now()), updated_at = now()
   where s.confirm_token = _token and s.unsubscribed_at is null
     and (s.confirmed_at is not null or s.confirm_sent_at > now() - interval '7 days')
  returning s.id into _id;
  return _id is not null;
end$$;

-- The link in every newsletter. Also drops newsletter emails still waiting to go to that address.
create or replace function public.newsletter_unsubscribe(_token text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _email text;
begin
  if coalesce(_token, '') !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  update notify.subscribers s
     set unsubscribed_at = coalesce(s.unsubscribed_at, now()), updated_at = now()
   where s.unsubscribe_token = _token
  returning s.email::text into _email;
  if _email is null then
    return false;
  end if;
  delete from notify.outbox o
   where o.status = 'pending' and o.template = 'newsletter' and lower(o.recipient) = lower(_email);
  return true;
end$$;

-- ---------------------------------------------------------------------------
-- Email marketer: the weekly newsletter
-- ---------------------------------------------------------------------------

-- Fridays (IST) from 09:00: one email.draft per ISO week, with the week's picked stories and approved posts, when
-- someone has confirmed and there is at least one story.
create or replace function ops.scan_newsletter()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _ist timestamp := now() at time zone 'Asia/Kolkata';
  _week text := to_char(now() at time zone 'Asia/Kolkata', 'IYYY-"W"IW');
  _key text := 'newsletter:' || to_char(now() at time zone 'Asia/Kolkata', 'IYYY-"W"IW');
  _subs integer;
  _stories jsonb;
  _posts jsonb;
begin
  if extract(isodow from _ist) <> 5 or extract(hour from _ist) < 9 then
    return 0;
  end if;
  if exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  select count(*) into _subs from notify.subscribers s where s.confirmed_at is not null and s.unsubscribed_at is null;
  if _subs = 0 then
    return 0;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('title', left(x.title, 200), 'summary', left(x.summary, 700))
                            order by x.score desc), '[]'::jsonb)
    into _stories
    from (select s.title, s.summary, s.score from content.stories s
           where s.status = 'picked' and s.summary is not null
             and coalesce(s.decided_at, s.created_at) > now() - interval '7 days'
           order by s.score desc limit 8) x;
  if jsonb_array_length(_stories) = 0 then
    return 0;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('headline', x.headline, 'text', x.body) order by x.at), '[]'::jsonb)
    into _posts
    from (select left(coalesce(p.image_headline, split_part(p.body, E'\n', 1)), 120) as headline,
                 left(p.body, 500) as body, coalesce(p.published_at, p.scheduled_for) as at
            from content.brand_posts p
           where p.status in ('approved', 'publishing', 'published')
             and coalesce(p.published_at, p.scheduled_for) between now() - interval '7 days' and now() + interval '1 day'
           order by coalesce(p.published_at, p.scheduled_for) limit 5) x;
  perform ops.task_create('email.draft', jsonb_build_object(
    'week', _week, 'stories', _stories, 'posts', _posts, 'subscribers', _subs,
    'brand', (select jsonb_build_object('academy_name', b.academy_name, 'voice', b.voice, 'website_url', b.website_url,
                                        'banned_words', to_jsonb(b.banned_words))
                from content.brand_profile b)
  ), null, _key);
  return 1;
end$$;

-- Approved newsletter: one email per confirmed subscriber who hasn't left, at most 90 newsletter emails per IST day
-- (today first, then 09:00 IST on the days after). Unsubscribing drops the ones still waiting.
create or replace function ops.effect_email_campaign(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _body text;
  _subject text;
  _today date := (now() at time zone 'Asia/Kolkata')::date;
  _day integer := 0;
  _left integer;
  _at timestamptz;
  _n integer := 0;
  _s record;
begin
  select * into _t from ops.tasks where id = _task;
  _body := btrim(coalesce(nullif(btrim(_edited ->> 'draft'), ''), _t.input ->> 'draft', ''));
  _subject := btrim(coalesce(nullif(btrim(_edited ->> 'subject'), ''), _t.input ->> 'subject', ''));
  if char_length(_body) not between 50 and 6000 then
    raise exception 'The newsletter text must be 50 to 6,000 characters.' using errcode = '22023';
  end if;
  if char_length(_subject) not between 3 and 150 then
    raise exception 'The subject must be 3 to 150 characters.' using errcode = '22023';
  end if;
  if not exists (select 1 from notify.subscribers s where s.confirmed_at is not null and s.unsubscribed_at is null) then
    raise exception 'Nobody has confirmed a subscription yet. Reject this draft.' using errcode = '55000';
  end if;
  select 90 - count(*) into _left from notify.outbox o
   where o.template = 'newsletter' and (o.available_at at time zone 'Asia/Kolkata')::date = _today;
  for _s in
    select s.id, s.email::text as email, s.unsubscribe_token
      from notify.subscribers s
     where s.confirmed_at is not null and s.unsubscribed_at is null
     order by s.confirmed_at, s.id
  loop
    while _left <= 0 loop
      _day := _day + 1;
      select 90 - count(*) into _left from notify.outbox o
       where o.template = 'newsletter' and (o.available_at at time zone 'Asia/Kolkata')::date = _today + _day;
    end loop;
    _at := case when _day = 0 then now() else ((_today + _day) + time '09:00') at time zone 'Asia/Kolkata' end;
    insert into notify.outbox (idempotency_key, event_type, channel, recipient, template, payload, available_at)
    values ('newsletter:' || _task || ':' || _s.id, 'marketing.newsletter', 'email', _s.email, 'newsletter',
            jsonb_build_object('subject', _subject, 'body', _body, 'unsubscribeToken', _s.unsubscribe_token), _at)
    on conflict (idempotency_key) do nothing;
    _left := _left - 1;
    _n := _n + 1;
  end loop;
  return jsonb_build_object('subject', _subject, 'recipients', _n, 'days', _day + 1,
                            'edited', _body is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

-- ---------------------------------------------------------------------------
-- Task types and scanners
-- ---------------------------------------------------------------------------
insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds,
                            description, effect, on_done) values
  ('design.card',     'marketing', 'designer',       false, '{}',                '{}',                   '{}', 3, 600,
   'The Designer draws a social post''s image card and checks it; the preview and findings are saved on the post.',
   null, 'done_design_card'),
  ('community.pull',  'marketing', 'community',      false, '{community.sort}',  '{}',                   '{}', 3, 900,
   'The Community manager fetches new comments on recent YouTube videos and Instagram posts.',
   null, 'done_community_pull'),
  ('community.sort',  'marketing', 'community',      false, '{community.reply}', '{team,dept:marketing}', '{}', 3, 600,
   'The Community manager labels a comment; questions and complaints get a reply draft.',
   null, 'done_community_sort'),
  ('community.reply', 'marketing', null,             true,  '{}',                '{}',                   '{}', 1, 600,
   'A reply to a public comment waiting for the superadmin. Approving queues it to be posted once.',
   'effect_community_reply', null),
  ('community.post',  'marketing', 'community',      false, '{}',                '{}',                   '{}', 1, 600,
   'The Community manager posts an approved reply (one try: never posted twice).',
   null, 'done_community_post'),
  ('email.draft',     'marketing', 'email-marketer', false, '{email.campaign}',  '{}',                   '{}', 3, 900,
   'The Email marketer writes the weekly newsletter from the week''s stories and posts.',
   null, null),
  ('email.campaign',  'marketing', null,             true,  '{}',                '{}',                   '{}', 1, 600,
   'A newsletter waiting for the superadmin. Approving emails every confirmed subscriber, at most 90 a day.',
   'effect_email_campaign', null)
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      memory_read = excluded.memory_read, memory_write = excluded.memory_write, max_attempts = excluded.max_attempts,
      lease_seconds = excluded.lease_seconds, description = excluded.description, effect = excluded.effect,
      on_done = excluded.on_done;
update ops.task_types set revise_type = 'community.sort' where key = 'community.reply';
update ops.task_types set revise_type = 'email.draft' where key = 'email.campaign';

insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('design-cards',   'designer',       'scan_design_cards', 30,
   'Social posts waiting for review that get an image card and have no preview for their latest text.'),
  ('community-pull', 'community',      'scan_community',    30,
   'Every half hour: new comments on YouTube videos and Instagram posts of the last 30 days, when connected.'),
  ('newsletter',     'email-marketer', 'scan_newsletter',   60,
   'Fridays from 09:00 IST: the weekly newsletter draft, when someone has confirmed and the week has stories.')
on conflict (key) do update
  set agent = excluded.agent, fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema ops from public, anon, authenticated;
revoke execute on function notify.new_token(), notify.hit(text, uuid, integer, integer) from public, anon, authenticated;

revoke execute on function
  public.content_admin_brand_previews(),
  public.newsletter_subscribe(text),
  public.newsletter_confirm(text),
  public.newsletter_unsubscribe(text)
  from public, anon, authenticated;
grant execute on function public.content_admin_brand_previews() to authenticated;
grant execute on function
  public.newsletter_subscribe(text),
  public.newsletter_confirm(text),
  public.newsletter_unsubscribe(text)
  to anon, authenticated;
