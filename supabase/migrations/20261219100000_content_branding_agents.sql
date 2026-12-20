-- =============================================================================
-- Track C (content engine), stage CB: branding agents for LinkedIn and Instagram.
-- The worker (role content_service) drafts posts about the academy into fixed
-- weekly slots, and publishes approved ones. Admins review, edit, approve or
-- reject every post through the public.content_admin_brand_* RPCs, which re-check
-- has_role('admin') and write audit_log. Nothing is posted without an approved row
-- unless an admin turns on brand_profile.auto_approve (off by default).
-- Tokens never live in the database: they are masked CI secrets (see
-- docs/content-engine/branding-agents.md). Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create or replace function content.valid_hashtags(_tags text[])
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(bool_and(t ~ '^[A-Za-z0-9_]{1,60}$'), true) from unnest(_tags) as t;
$$;

-- What the agents may say about the academy, and how.
create table if not exists content.brand_profile (
  id                  boolean primary key default true check (id),
  academy_name        text not null default 'AI Academy' check (char_length(academy_name) between 2 and 80),
  tagline             text check (char_length(tagline) <= 160),
  audience            text not null default 'Working professionals and students in India who want practical AI skills'
                        check (char_length(audience) between 10 and 500),
  voice               text not null default 'Friendly, clear and practical. No hype. Explain any jargon.'
                        check (char_length(voice) between 10 and 500),
  key_messages        text[] not null default '{}' check (cardinality(key_messages) <= 10),
  website_url         text check (website_url ~ '^https://[^\s]+$' and char_length(website_url) <= 300),
  linkedin_hashtags   text[] not null default '{AI,Upskilling,MachineLearning}'
                        check (cardinality(linkedin_hashtags) <= 5 and content.valid_hashtags(linkedin_hashtags)),
  instagram_hashtags  text[] not null default '{AI,LearnAI,AIIndia,Upskilling}'
                        check (cardinality(instagram_hashtags) <= 10 and content.valid_hashtags(instagram_hashtags)),
  banned_words        text[] not null default '{guaranteed job,100% placement,get rich}'
                        check (cardinality(banned_words) <= 50),
  brand_color         text not null default '#4F46E5' check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  auto_approve        boolean not null default false,
  updated_by          uuid,
  updated_at          timestamptz not null default now()
);
insert into content.brand_profile default values on conflict do nothing;

-- One row per network: when to post (days are ISO weekdays, 1 = Monday; time is IST).
create table if not exists content.brand_channels (
  platform            text primary key check (platform in ('linkedin', 'instagram')),
  enabled             boolean not null default false,
  post_days           smallint[] not null default '{1,3,5}'
                        check (cardinality(post_days) between 1 and 7 and post_days <@ '{1,2,3,4,5,6,7}'::smallint[]),
  post_time           time not null default '10:00',
  with_image          boolean not null default true,
  account_label       text check (char_length(account_label) <= 100),
  token_expires_on    date,
  last_published_at   timestamptz,
  last_error          text,
  updated_at          timestamptz not null default now(),
  constraint instagram_needs_image check (platform <> 'instagram' or with_image)
);
insert into content.brand_channels (platform, post_days, post_time) values
  ('linkedin',  '{1,3,5}', '10:00'),
  ('instagram', '{2,4,6}', '19:00')
on conflict (platform) do nothing;

-- Facts the agents may use: courses, offers, announcements, milestones. The agents
-- never invent prices, dates, numbers or results; they only restate these.
create table if not exists content.brand_facts (
  id            bigint generated always as identity primary key,
  kind          text not null check (kind in ('course', 'offer', 'announcement', 'achievement', 'tip', 'other')),
  title         text not null check (char_length(title) between 3 and 120),
  body          text not null check (char_length(body) between 10 and 1000),
  link_url      text check (link_url ~ '^https://[^\s]+$' and char_length(link_url) <= 500),
  active        boolean not null default true,
  use_until     date,
  times_used    integer not null default 0,
  last_used_at  timestamptz,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists content.brand_posts (
  id                     uuid primary key default gen_random_uuid(),
  platform               text not null check (platform in ('linkedin', 'instagram')),
  slot_at                timestamptz not null,
  scheduled_for          timestamptz not null,
  kind                   text not null check (kind in ('fact', 'news', 'tip')),
  fact_id                bigint references content.brand_facts (id) on delete set null,
  story_id               uuid references content.stories (id) on delete set null,
  body                   text not null check (char_length(body) between 10 and 2000),
  hashtags               text[] not null default '{}' check (cardinality(hashtags) <= 10 and content.valid_hashtags(hashtags)),
  image_headline         text check (char_length(image_headline) <= 90),
  image_subline          text check (char_length(image_subline) <= 140),
  status                 text not null default 'review'
                           check (status in ('review', 'redraft', 'approved', 'publishing', 'published', 'rejected', 'failed')),
  admin_note             text check (char_length(admin_note) <= 300),
  decided_by             uuid,
  decided_at             timestamptz,
  external_container_id  text check (char_length(external_container_id) <= 200),
  external_id            text check (char_length(external_id) <= 200),
  permalink              text check (permalink ~ '^https://' and char_length(permalink) <= 500),
  publish_started_at     timestamptz,
  published_at           timestamptz,
  attempts               smallint not null default 0,
  draft_attempts         smallint not null default 0,
  last_error             text,
  llm_model              text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  -- One post per network per slot. A rejected post keeps its slot, so a rejected
  -- idea isn't rewritten again and again; "Write another" reuses the row.
  constraint brand_posts_slot_key unique (platform, slot_at)
);
create index if not exists brand_posts_status_idx on content.brand_posts (status, scheduled_for);
create index if not exists brand_posts_story_idx on content.brand_posts (story_id);

alter table content.events add column if not exists brand_post_id uuid references content.brand_posts (id) on delete cascade;
create index if not exists events_brand_post_idx on content.events (brand_post_id, at desc) where brand_post_id is not null;

-- ---------------------------------------------------------------------------
-- Worker API (content_service)
-- ---------------------------------------------------------------------------

-- Future slots (next _days days, IST) on enabled networks that have no post yet.
-- A slot less than 2 hours away is skipped, so there is time to review it.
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
   order by 2, 1;
$$;

-- Every post kind cycles fact, news, fact, tip per network, falling back when
-- there is nothing to say (no active facts, no fresh news).
create or replace function content.brand_next_kind(_platform text)
returns text
language sql stable security definer
set search_path = ''
as $$
  select (array['fact', 'news', 'fact', 'tip'])[1 + (count(*) % 4)::int]
    from content.brand_posts where platform = _platform;
$$;

-- The fact to use next: least used, then least recently used.
create or replace function content.brand_pick_fact(_platform text, _on date)
returns table (id bigint, kind text, title text, body text, link_url text)
language sql stable security definer
set search_path = ''
as $$
  select f.id, f.kind, f.title, f.body, f.link_url
    from content.brand_facts f
   where f.active and (f.use_until is null or f.use_until >= _on)
     and not exists (select 1 from content.brand_posts p
                      where p.fact_id = f.id and p.platform = _platform and p.created_at > now() - interval '14 days')
   order by f.times_used, f.last_used_at nulls first, f.id
   limit 1;
$$;

-- The best summarised, picked AI news story of the last 3 days not yet used on this network.
create or replace function content.brand_pick_story(_platform text)
returns table (id uuid, title text, summary text, outlets text[])
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.title, s.summary,
         coalesce((select array_agg(distinct coalesce(src.name, 'manual'))
                     from content.news_items n left join content.sources src on src.id = n.source_id
                    where n.story_id = s.id), '{}')
    from content.stories s
   where s.status = 'picked' and s.summary is not null and s.created_at > now() - interval '3 days'
     and not exists (select 1 from content.brand_posts p where p.story_id = s.id and p.platform = _platform)
   order by s.score desc, s.created_at desc
   limit 1;
$$;

-- Saves a new draft into an open slot. Returns null when the slot was taken meanwhile.
create or replace function content.brand_save_draft(
  _platform text, _slot_at timestamptz, _kind text, _fact_id bigint, _story_id uuid,
  _body text, _hashtags text[], _image_headline text, _image_subline text, _model text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _id uuid;
  _auto boolean;
begin
  if _slot_at <= now() then
    raise exception 'slot is in the past' using errcode = '23514';
  end if;
  select auto_approve into _auto from content.brand_profile;
  insert into content.brand_posts (platform, slot_at, scheduled_for, kind, fact_id, story_id, body, hashtags,
                                   image_headline, image_subline, status, llm_model)
  values (_platform, _slot_at, _slot_at, _kind, _fact_id, _story_id, btrim(_body), coalesce(_hashtags, '{}'),
          nullif(btrim(_image_headline), ''), nullif(btrim(_image_subline), ''),
          case when coalesce(_auto, false) then 'approved' else 'review' end, left(_model, 100))
  on conflict on constraint brand_posts_slot_key do nothing
  returning id into _id;
  if _id is null then
    return null;
  end if;
  if _fact_id is not null then
    update content.brand_facts set times_used = times_used + 1, last_used_at = now() where id = _fact_id;
  end if;
  insert into content.events (brand_post_id, kind, detail)
  values (_id, 'brand_drafted', jsonb_build_object('model', left(_model, 100), 'auto_approved', coalesce(_auto, false)));
  return _id;
end$$;

-- Posts an admin sent back with "Write another", with what the rewrite needs.
create or replace function content.brand_redrafts(_limit integer default 10)
returns table (id uuid, platform text, kind text, slot_at timestamptz, body text, admin_note text,
               fact_id bigint, story_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.platform, p.kind, p.slot_at, p.body, p.admin_note, p.fact_id, p.story_id
    from content.brand_posts p
   where p.status = 'redraft' and p.draft_attempts < 3
   order by p.scheduled_for
   limit greatest(1, least(coalesce(_limit, 10), 50));
$$;

create or replace function content.brand_save_redraft(
  _id uuid, _body text, _hashtags text[], _image_headline text, _image_subline text, _model text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _auto boolean;
begin
  select auto_approve into _auto from content.brand_profile;
  update content.brand_posts
     set body = btrim(_body), hashtags = coalesce(_hashtags, '{}'),
         image_headline = nullif(btrim(_image_headline), ''), image_subline = nullif(btrim(_image_subline), ''),
         status = case when coalesce(_auto, false) then 'approved' else 'review' end,
         scheduled_for = greatest(scheduled_for, now() + interval '30 minutes'),
         llm_model = left(_model, 100), draft_attempts = draft_attempts + 1, last_error = null, updated_at = now()
   where id = _id and status = 'redraft';
  if not found then
    raise exception 'post is not waiting for a rewrite' using errcode = 'P0002';
  end if;
  insert into content.events (brand_post_id, kind, detail)
  values (_id, 'brand_redrafted', jsonb_build_object('model', left(_model, 100)));
end$$;

-- A rewrite that failed. After 3 failures the old text goes back to review with the error.
create or replace function content.brand_record_redraft_error(_id uuid, _error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.brand_posts
     set draft_attempts = draft_attempts + 1, last_error = left(_error, 500),
         status = case when draft_attempts + 1 >= 3 then 'review' else status end, updated_at = now()
   where id = _id and status = 'redraft';
  insert into content.events (brand_post_id, kind, detail)
  select _id, 'brand_redraft_failed', jsonb_build_object('error', left(_error, 500))
   where exists (select 1 from content.brand_posts where id = _id);
$$;

-- Work for the publisher: approved posts that are due, and Instagram posts whose
-- container is still processing. Disabled networks are left alone.
create or replace function content.brand_due(_limit integer default 10)
returns table (id uuid, platform text, kind text, status text, body text, hashtags text[],
               image_headline text, image_subline text, fact_kind text, with_image boolean,
               external_container_id text, publish_started_at timestamptz, attempts smallint)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.platform, p.kind, p.status, p.body, p.hashtags, p.image_headline, p.image_subline,
         f.kind, c.with_image, p.external_container_id, p.publish_started_at, p.attempts
    from content.brand_posts p
    join content.brand_channels c on c.platform = p.platform and c.enabled
    left join content.brand_facts f on f.id = p.fact_id
   where (p.status = 'approved' and p.scheduled_for <= now()) or p.status = 'publishing'
   order by p.scheduled_for
   limit greatest(1, least(coalesce(_limit, 10), 50));
$$;

-- Claims a post for publishing. Returns false if another run got there first.
create or replace function content.brand_mark_publishing(_id uuid, _container_id text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  update content.brand_posts
     set status = 'publishing', external_container_id = coalesce(_container_id, external_container_id),
         publish_started_at = coalesce(publish_started_at, now()), updated_at = now()
   where id = _id and status in ('approved', 'publishing');
  if not found then
    return false;
  end if;
  insert into content.events (brand_post_id, kind, detail)
  values (_id, 'brand_publishing', jsonb_build_object('container', left(_container_id, 200)));
  return true;
end$$;

create or replace function content.brand_mark_published(_id uuid, _external_id text, _permalink text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _platform text;
begin
  update content.brand_posts
     set status = 'published', external_id = left(_external_id, 200),
         permalink = case when _permalink ~ '^https://' then left(_permalink, 500) end,
         published_at = now(), last_error = null, updated_at = now()
   where id = _id and status in ('approved', 'publishing')
  returning platform into _platform;
  if _platform is null then
    raise exception 'post is not being published' using errcode = 'P0002';
  end if;
  update content.brand_channels set last_published_at = now(), last_error = null where platform = _platform;
  insert into content.events (brand_post_id, kind, detail)
  values (_id, 'brand_published', jsonb_build_object('external_id', left(_external_id, 200)));
end$$;

-- A failed publish. Retryable errors (rate limits, network, an expired Instagram
-- container) go back to approved and try again later, up to 3 attempts.
create or replace function content.brand_mark_failed(_id uuid, _error text, _retryable boolean)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _status text;
  _platform text;
begin
  update content.brand_posts
     set attempts = attempts + 1, last_error = left(_error, 500),
         status = case when _retryable and attempts + 1 < 3 then 'approved' else 'failed' end,
         scheduled_for = case when _retryable and attempts + 1 < 3
                              then now() + make_interval(mins => 15 * (attempts + 1)) else scheduled_for end,
         external_container_id = null, publish_started_at = null, updated_at = now()
   where id = _id and status in ('approved', 'publishing')
  returning status, platform into _status, _platform;
  if _status is null then
    raise exception 'post is not being published' using errcode = 'P0002';
  end if;
  update content.brand_channels set last_error = left(_error, 500) where platform = _platform;
  insert into content.events (brand_post_id, kind, detail)
  values (_id, 'brand_publish_failed', jsonb_build_object('error', left(_error, 500), 'now', _status));
  return _status;
end$$;

-- A problem with the network itself (for example an expired token).
create or replace function content.brand_channel_error(_platform text, _error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.brand_channels set last_error = left(_error, 500) where platform = _platform;
$$;

-- Emails every admin once a day when posts wait for review (through notify.outbox).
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

-- ---------------------------------------------------------------------------
-- Admin API (public, so PostgREST exposes it; each call re-checks the admin role)
-- ---------------------------------------------------------------------------
create or replace function public.content_admin_brand_posts(_view text default 'review', _limit integer default 50)
returns table (
  id uuid, platform text, kind text, status text, slot_at timestamptz, scheduled_for timestamptz,
  body text, hashtags text[], image_headline text, image_subline text, admin_note text,
  fact_id bigint, fact_kind text, fact_title text, story_id uuid, story_title text,
  permalink text, attempts smallint, last_error text, llm_model text, published_at timestamptz,
  created_at timestamptz)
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
    when 'review' then array['review', 'redraft']
    when 'scheduled' then array['approved', 'publishing']
    when 'published' then array['published']
    when 'closed' then array['rejected', 'failed']
    else null end;
  if _statuses is null then
    raise exception 'invalid view' using errcode = '23514';
  end if;
  return query
    select p.id, p.platform, p.kind, p.status, p.slot_at, p.scheduled_for, p.body, p.hashtags,
           p.image_headline, p.image_subline, p.admin_note, p.fact_id, f.kind, f.title, p.story_id, s.title,
           p.permalink, p.attempts, p.last_error, p.llm_model, p.published_at, p.created_at
      from content.brand_posts p
      left join content.brand_facts f on f.id = p.fact_id
      left join content.stories s on s.id = p.story_id
     where p.status = any (_statuses)
     order by case when _view in ('published', 'closed') then p.scheduled_for end desc nulls last, p.scheduled_for
     limit greatest(1, least(coalesce(_limit, 50), 200));
end$$;

-- Edits the text of a post that hasn't gone out. An approved post stays approved.
create or replace function public.content_admin_brand_update_post(
  _id uuid, _body text, _hashtags text[], _image_headline text, _image_subline text)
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
  select jsonb_build_object('body', body, 'hashtags', hashtags, 'image_headline', image_headline,
                            'image_subline', image_subline, 'status', status)
    into _before from content.brand_posts where id = _id for update;
  if _before is null then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  if _before ->> 'status' in ('publishing', 'published') then
    raise exception 'This post already went out, so it can''t be changed' using errcode = '55000';
  end if;
  update content.brand_posts
     set body = btrim(_body), hashtags = coalesce(_hashtags, '{}'),
         image_headline = nullif(btrim(_image_headline), ''), image_subline = nullif(btrim(_image_subline), ''),
         updated_at = now()
   where id = _id;
  insert into content.events (brand_post_id, kind, detail) values (_id, 'brand_edited', jsonb_build_object('by', auth.uid()));
  perform public.write_audit('content.brand_post_edited', 'content_brand_post', _id::text, _before - 'status',
    jsonb_build_object('body', btrim(_body), 'hashtags', coalesce(_hashtags, '{}'),
                       'image_headline', nullif(btrim(_image_headline), ''), 'image_subline', nullif(btrim(_image_subline), '')));
end$$;

-- approve | unapprove | reject | redraft (with an optional note for the rewrite).
create or replace function public.content_admin_brand_decide(_id uuid, _action text, _note text default null)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _before text;
  _after text;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select status into _before from content.brand_posts where id = _id for update;
  if not found then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  _after := case
    when _action = 'approve'   and _before in ('review', 'failed', 'rejected') then 'approved'
    when _action = 'unapprove' and _before = 'approved' then 'review'
    when _action = 'reject'    and _before in ('review', 'approved', 'failed', 'redraft') then 'rejected'
    when _action = 'redraft'   and _before in ('review', 'rejected', 'failed') then 'redraft'
    else null end;
  if _after is null then
    raise exception 'A post that is % can''t take that action', _before using errcode = '55000';
  end if;
  update content.brand_posts
     set status = _after, decided_by = auth.uid(), decided_at = now(), updated_at = now(),
         admin_note = case when _action = 'redraft' then nullif(left(btrim(_note), 300), '') else admin_note end,
         draft_attempts = case when _action = 'redraft' then 0 else draft_attempts end,
         attempts = case when _action = 'approve' and _before = 'failed' then 0 else attempts end,
         last_error = case when _action in ('approve', 'redraft') then null else last_error end,
         -- Approving a post whose slot has passed sends it on the next publisher run.
         scheduled_for = case when _action = 'approve' then greatest(scheduled_for, now()) else scheduled_for end
   where id = _id;
  insert into content.events (brand_post_id, kind, detail)
  values (_id, 'brand_' || _action, jsonb_build_object('from', _before, 'to', _after, 'by', auth.uid()));
  perform public.write_audit('content.brand_post_' || _action, 'content_brand_post', _id::text,
    jsonb_build_object('status', _before), jsonb_build_object('status', _after));
  return _after;
end$$;

create or replace function public.content_admin_brand_settings()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'profile', (select to_jsonb(p) - 'id' from content.brand_profile p),
    'channels', coalesce((select jsonb_agg(to_jsonb(c) order by c.platform) from content.brand_channels c), '[]'::jsonb),
    'facts', coalesce((select jsonb_agg(to_jsonb(f) order by f.active desc, f.created_at desc) from content.brand_facts f), '[]'::jsonb),
    'counts', (select jsonb_object_agg(s, n) from (select status as s, count(*) as n from content.brand_posts group by status) x)
  );
end$$;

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
         auto_approve = coalesce(_auto_approve, false), updated_by = auth.uid(), updated_at = now();
  perform public.write_audit('content.brand_profile_saved', 'content_brand_profile', 'profile', _before,
    (select to_jsonb(p) - 'id' - 'updated_at' - 'updated_by' from content.brand_profile p));
end$$;

create or replace function public.content_admin_brand_save_channel(
  _platform text, _enabled boolean, _post_days smallint[], _post_time time, _with_image boolean,
  _account_label text, _token_expires_on date)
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
  select to_jsonb(c) - 'last_error' - 'last_published_at' - 'updated_at' into _before
    from content.brand_channels c where c.platform = _platform for update;
  if _before is null then
    raise exception 'unknown network' using errcode = 'P0002';
  end if;
  update content.brand_channels
     set enabled = coalesce(_enabled, false),
         post_days = (select coalesce(array_agg(distinct d order by d), '{}') from unnest(_post_days) d),
         post_time = _post_time, with_image = coalesce(_with_image, true),
         account_label = nullif(btrim(_account_label), ''), token_expires_on = _token_expires_on,
         -- A re-connected or re-enabled network starts with a clean slate.
         last_error = case when _token_expires_on is distinct from token_expires_on or (_enabled and not enabled)
                           then null else last_error end,
         updated_at = now()
   where platform = _platform;
  perform public.write_audit('content.brand_channel_saved', 'content_brand_channel', _platform, _before,
    (select to_jsonb(c) - 'last_error' - 'last_published_at' - 'updated_at' from content.brand_channels c where c.platform = _platform));
end$$;

-- Creates a fact when _id is null, otherwise updates it.
create or replace function public.content_admin_brand_save_fact(
  _id bigint, _kind text, _title text, _body text, _link_url text, _active boolean, _use_until date)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  _before jsonb;
  _new_id bigint;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if _id is null then
    insert into content.brand_facts (kind, title, body, link_url, active, use_until, created_by)
    values (_kind, btrim(_title), btrim(_body), nullif(btrim(_link_url), ''), coalesce(_active, true), _use_until, auth.uid())
    returning id into _new_id;
  else
    select to_jsonb(f) - 'times_used' - 'last_used_at' - 'updated_at' into _before
      from content.brand_facts f where f.id = _id for update;
    if _before is null then
      raise exception 'fact not found' using errcode = 'P0002';
    end if;
    update content.brand_facts
       set kind = _kind, title = btrim(_title), body = btrim(_body), link_url = nullif(btrim(_link_url), ''),
           active = coalesce(_active, active), use_until = _use_until, updated_at = now()
     where id = _id
    returning id into _new_id;
  end if;
  perform public.write_audit('content.brand_fact_saved', 'content_brand_fact', _new_id::text, _before,
    (select to_jsonb(f) - 'times_used' - 'last_used_at' - 'updated_at' from content.brand_facts f where f.id = _new_id));
  return _new_id;
end$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
alter table content.brand_profile  enable row level security;
alter table content.brand_channels enable row level security;
alter table content.brand_facts    enable row level security;
alter table content.brand_posts    enable row level security;
revoke all on content.brand_profile, content.brand_channels, content.brand_facts, content.brand_posts
  from public, anon, authenticated;

grant select on content.brand_profile, content.brand_channels, content.brand_facts, content.brand_posts to content_service;
do $$
declare
  _t text;
begin
  foreach _t in array array['brand_profile', 'brand_channels', 'brand_facts', 'brand_posts'] loop
    execute format('drop policy if exists %I on content.%I', _t || '_service_read', _t);
    execute format('create policy %I on content.%I for select to content_service using (true)', _t || '_service_read', _t);
  end loop;
end$$;

revoke execute on function
  content.brand_open_slots(integer),
  content.brand_next_kind(text),
  content.brand_pick_fact(text, date),
  content.brand_pick_story(text),
  content.brand_save_draft(text, timestamptz, text, bigint, uuid, text, text[], text, text, text),
  content.brand_redrafts(integer),
  content.brand_save_redraft(uuid, text, text[], text, text, text),
  content.brand_record_redraft_error(uuid, text),
  content.brand_due(integer),
  content.brand_mark_publishing(uuid, text),
  content.brand_mark_published(uuid, text, text),
  content.brand_mark_failed(uuid, text, boolean),
  content.brand_channel_error(text, text),
  content.brand_notify_review()
  from public, anon, authenticated;
grant execute on function
  content.brand_open_slots(integer),
  content.brand_next_kind(text),
  content.brand_pick_fact(text, date),
  content.brand_pick_story(text),
  content.brand_save_draft(text, timestamptz, text, bigint, uuid, text, text[], text, text, text),
  content.brand_redrafts(integer),
  content.brand_save_redraft(uuid, text, text[], text, text, text),
  content.brand_record_redraft_error(uuid, text),
  content.brand_due(integer),
  content.brand_mark_publishing(uuid, text),
  content.brand_mark_published(uuid, text, text),
  content.brand_mark_failed(uuid, text, boolean),
  content.brand_channel_error(text, text),
  content.brand_notify_review()
  to content_service;

revoke execute on function
  public.content_admin_brand_posts(text, integer),
  public.content_admin_brand_update_post(uuid, text, text[], text, text),
  public.content_admin_brand_decide(uuid, text, text),
  public.content_admin_brand_settings(),
  public.content_admin_brand_save_profile(text, text, text, text, text[], text, text[], text[], text[], text, boolean),
  public.content_admin_brand_save_channel(text, boolean, smallint[], time, boolean, text, date),
  public.content_admin_brand_save_fact(bigint, text, text, text, text, boolean, date)
  from public, anon;
grant execute on function
  public.content_admin_brand_posts(text, integer),
  public.content_admin_brand_update_post(uuid, text, text[], text, text),
  public.content_admin_brand_decide(uuid, text, text),
  public.content_admin_brand_settings(),
  public.content_admin_brand_save_profile(text, text, text, text, text[], text, text[], text[], text[], text, boolean),
  public.content_admin_brand_save_channel(text, boolean, smallint[], time, boolean, text, date),
  public.content_admin_brand_save_fact(bigint, text, text, text, text, boolean, date)
  to authenticated;
