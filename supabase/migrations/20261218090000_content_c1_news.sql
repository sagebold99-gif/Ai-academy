-- =============================================================================
-- Track C (content engine), stage C1: AI news intake.
-- Schema `content` is owned by services/content. Not exposed through PostgREST.
-- The worker (role content_service) writes only through the content.* functions;
-- admins read and act only through the public.content_admin_* RPCs, which re-check
-- has_role('admin') and write audit_log. Idempotent: safe to re-run.
-- Plan: docs/content-engine/instagram-reels-plan.md (sections 2 and 6).
-- =============================================================================

create extension if not exists pg_trgm with schema extensions;

create schema if not exists content;
revoke all on schema content from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists content.sources (
  id              bigint generated always as identity primary key,
  name            text not null check (char_length(name) between 2 and 80),
  url             text not null unique check (url ~ '^https://' and char_length(url) <= 500),
  kind            text not null check (kind in ('rss', 'hn')),
  weight          smallint not null default 5 check (weight between 1 and 10),
  enabled         boolean not null default true,
  last_fetched_at timestamptz,
  last_error      text,
  created_at      timestamptz not null default now()
);

create table if not exists content.stories (
  id                uuid primary key default gen_random_uuid(),
  external_id       text not null unique check (char_length(external_id) between 3 and 200),
  title             text not null check (char_length(title) between 3 and 300),
  summary           text check (char_length(summary) <= 1500),
  script            text check (char_length(script) <= 2500),
  source_urls       text[] not null default '{}',
  language          text not null default 'en' check (language in ('en', 'hi', 'hinglish')),
  status            text not null default 'candidate' check (status in ('candidate', 'picked', 'dropped')),
  origin            text not null default 'feed' check (origin in ('feed', 'manual', 'external')),
  score             numeric(10, 3) not null default 0,
  relevance         smallint check (relevance between 0 and 10),
  llm_model         text,
  summary_attempts  smallint not null default 0,
  summarised_at     timestamptz,
  decided_by        uuid,
  decided_at        timestamptz,
  last_error        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists stories_status_score_idx on content.stories (status, score desc);
create index if not exists stories_created_at_idx on content.stories (created_at desc);

create table if not exists content.news_items (
  id             bigint generated always as identity primary key,
  source_id      bigint references content.sources (id) on delete set null,
  story_id       uuid not null references content.stories (id) on delete cascade,
  url            text not null check (url ~ '^https?://' and char_length(url) <= 2000),
  canonical_url  text not null unique check (char_length(canonical_url) <= 2000),
  title          text not null check (char_length(title) between 3 and 300),
  excerpt        text check (char_length(excerpt) <= 1000),
  published_at   timestamptz not null,
  fetched_at     timestamptz not null default now()
);
create index if not exists news_items_story_idx on content.news_items (story_id);
create index if not exists news_items_source_idx on content.news_items (source_id);
create index if not exists news_items_published_idx on content.news_items (published_at desc);

-- Append-only history per story (what the worker and admins did).
create table if not exists content.events (
  id        bigint generated always as identity primary key,
  story_id  uuid references content.stories (id) on delete cascade,
  kind      text not null check (kind ~ '^[a-z_]+$'),
  detail    jsonb not null default '{}'::jsonb,
  at        timestamptz not null default now()
);
create index if not exists events_story_idx on content.events (story_id, at desc);

create table if not exists content.settings (
  id                  boolean primary key default true check (id),
  stories_per_day     smallint not null default 3 check (stories_per_day between 1 and 20),
  min_relevance       smallint not null default 5 check (min_relevance between 0 and 10),
  cluster_similarity  real not null default 0.45 check (cluster_similarity between 0.2 and 0.95),
  updated_at          timestamptz not null default now()
);
insert into content.settings default values on conflict do nothing;

-- Starter sources (admin-editable on /admin/content/sources). The first worker run
-- shows any feed that fails in last_error. arXiv is off by default: very high volume.
insert into content.sources (name, url, kind, weight, enabled) values
  ('OpenAI News',           'https://openai.com/news/rss.xml',                 'rss', 9, true),
  ('Google DeepMind Blog',  'https://deepmind.google/blog/rss.xml',            'rss', 8, true),
  ('Google AI Blog',        'https://blog.google/technology/ai/rss/',          'rss', 7, true),
  ('Microsoft Research',    'https://www.microsoft.com/en-us/research/feed/',  'rss', 6, true),
  ('NVIDIA Blog',           'https://blogs.nvidia.com/feed/',                  'rss', 6, true),
  ('Hugging Face Blog',     'https://huggingface.co/blog/feed.xml',            'rss', 7, true),
  ('Hacker News front page','https://hn.algolia.com/api/v1/search?tags=front_page', 'hn', 5, true),
  ('arXiv cs.AI',           'https://rss.arxiv.org/rss/cs.AI',                 'rss', 2, false)
on conflict (url) do nothing;

-- ---------------------------------------------------------------------------
-- Worker API (content_service). One function per state change.
-- ---------------------------------------------------------------------------

-- Stores one feed entry. Returns 'duplicate' (same canonical URL seen before),
-- 'clustered' (joined an existing story with a similar title within 3 days) or 'new'.
create or replace function content.ingest_item(
  _source_id bigint, _url text, _canonical_url text, _title text, _excerpt text, _published_at timestamptz)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _story uuid;
  _sim real;
  _when timestamptz := least(coalesce(_published_at, now()), now());
  _t text := left(btrim(_title), 300);
  _result text;
begin
  if exists (select 1 from content.news_items where canonical_url = _canonical_url) then
    return 'duplicate';
  end if;

  select cluster_similarity into _sim from content.settings;

  select n.story_id into _story
    from content.news_items n
   where n.published_at between _when - interval '3 days' and _when + interval '3 days'
     and extensions.similarity(lower(n.title), lower(_t)) >= coalesce(_sim, 0.45)
   order by extensions.similarity(lower(n.title), lower(_t)) desc, n.published_at desc
   limit 1;

  if _story is null then
    insert into content.stories (external_id, title, source_urls, origin)
    values ('feed:' || md5(_canonical_url), _t, array[_url], 'feed')
    returning id into _story;
    _result := 'new';
  else
    -- A dropped story stays dropped: later copies of the same news don't bring it back.
    update content.stories
       set source_urls = case when _url = any (source_urls) or cardinality(source_urls) >= 10
                              then source_urls else source_urls || _url end,
           updated_at = now()
     where id = _story;
    _result := 'clustered';
  end if;

  insert into content.news_items (source_id, story_id, url, canonical_url, title, excerpt, published_at)
  values (_source_id, _story, _url, _canonical_url, _t, nullif(left(btrim(coalesce(_excerpt, '')), 1000), ''), _when)
  on conflict (canonical_url) do nothing;

  return _result;
end$$;

create or replace function content.mark_source(_source_id bigint, _error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.sources
     set last_fetched_at = now(), last_error = nullif(left(_error, 500), '')
   where id = _source_id;
$$;

-- score = (sum of distinct source weights + 2 x LLM relevance) halved every 24 hours since first seen.
create or replace function content.refresh_scores()
returns integer
language sql security definer
set search_path = ''
as $$
  with s as (
    select st.id,
           (coalesce((select sum(src.weight) from content.sources src
                       where src.id in (select distinct n.source_id from content.news_items n where n.story_id = st.id)), 0)
            + 2 * coalesce(st.relevance, 0))
           * power(0.5, extract(epoch from now() - coalesce(
               (select min(n.published_at) from content.news_items n where n.story_id = st.id), st.created_at)) / 86400.0)
             as score
      from content.stories st
     where st.status <> 'dropped' and st.created_at > now() - interval '7 days'
  ), u as (
    update content.stories st set score = round(s.score::numeric, 3)
      from s where s.id = st.id and st.score is distinct from round(s.score::numeric, 3)
    returning 1
  )
  select count(*)::integer from u;
$$;

-- Stories that need a summary now: picked ones without one first (an admin picked or
-- added them), then the best recent candidates up to the daily budget.
create or replace function content.next_to_summarise(_limit integer default 10)
returns table (id uuid, title text, source_urls text[], items jsonb)
language sql stable security definer
set search_path = ''
as $$
  with budget as (
    select greatest(0, st.stories_per_day - (select count(*) from content.stories
                                               where summarised_at > now() - interval '24 hours'))::int as n
      from content.settings st
  ), picked as (
    select s.id, 0 as grp, s.score from content.stories s
     where s.status = 'picked' and s.summary is null and s.summary_attempts < 3
  ), candidates as (
    select s.id, 1 as grp, s.score from content.stories s
     where s.status = 'candidate' and s.summary is null and s.summary_attempts < 3
       and s.created_at > now() - interval '36 hours'
     order by s.score desc
     limit (select n from budget)
  ), chosen as (
    select * from picked union all select * from candidates
     order by grp, score desc
     limit greatest(0, least(_limit, 50))
  )
  select s.id, s.title, s.source_urls,
         coalesce((select jsonb_agg(jsonb_build_object(
                      'title', n.title, 'excerpt', n.excerpt, 'url', n.url,
                      'source', coalesce(src.name, 'manual'), 'published_at', n.published_at)
                    order by n.published_at)
                     from content.news_items n left join content.sources src on src.id = n.source_id
                    where n.story_id = s.id), '[]'::jsonb)
    from chosen c join content.stories s on s.id = c.id
   order by c.grp, c.score desc;
$$;

create or replace function content.save_summary(
  _story uuid, _summary text, _script text, _relevance smallint, _model text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _min smallint;
begin
  select min_relevance into _min from content.settings;
  update content.stories
     set summary = btrim(_summary), script = btrim(_script), relevance = _relevance, llm_model = left(_model, 100),
         summarised_at = now(), last_error = null, summary_attempts = summary_attempts + 1,
         status = case when status = 'candidate' and _relevance >= coalesce(_min, 5) then 'picked' else status end,
         updated_at = now()
   where id = _story;
  if not found then
    raise exception 'story not found' using errcode = 'P0002';
  end if;
  insert into content.events (story_id, kind, detail)
  values (_story, 'summarised', jsonb_build_object('model', left(_model, 100), 'relevance', _relevance));
end$$;

create or replace function content.record_summary_error(_story uuid, _error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.stories
     set summary_attempts = summary_attempts + 1, last_error = left(_error, 500), updated_at = now()
   where id = _story;
  insert into content.events (story_id, kind, detail)
  select _story, 'summary_failed', jsonb_build_object('error', left(_error, 500))
   where exists (select 1 from content.stories where id = _story);
$$;

-- ---------------------------------------------------------------------------
-- Admin API (public, so PostgREST exposes it; each call re-checks the admin role)
-- ---------------------------------------------------------------------------
create or replace function public.content_admin_stories(_status text default 'picked', _limit integer default 50)
returns table (
  id uuid, title text, summary text, script text, source_urls text[], status text, origin text,
  score numeric, relevance smallint, item_count integer, first_published_at timestamptz,
  summarised_at timestamptz, last_error text, created_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select s.id, s.title, s.summary, s.script, s.source_urls, s.status, s.origin, s.score, s.relevance,
           (select count(*)::integer from content.news_items n where n.story_id = s.id),
           (select min(n.published_at) from content.news_items n where n.story_id = s.id),
           s.summarised_at, s.last_error, s.created_at
      from content.stories s
     where s.status = _status
     order by case when _status = 'candidate' then s.score end desc nulls last,
              coalesce(s.summarised_at, s.created_at) desc
     limit greatest(1, least(coalesce(_limit, 50), 200));
end$$;

create or replace function public.content_admin_set_story_status(_story uuid, _status text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before text;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if _status not in ('candidate', 'picked', 'dropped') then
    raise exception 'invalid status' using errcode = '23514';
  end if;
  select status into _before from content.stories where id = _story for update;
  if not found then
    raise exception 'story not found' using errcode = 'P0002';
  end if;
  if _before = _status then
    return;
  end if;
  update content.stories
     set status = _status, decided_by = auth.uid(), decided_at = now(), updated_at = now()
   where id = _story;
  insert into content.events (story_id, kind, detail)
  values (_story, 'status_changed', jsonb_build_object('from', _before, 'to', _status, 'by', auth.uid()));
  perform public.write_audit('content.story_status_changed', 'content_story', _story::text,
    jsonb_build_object('status', _before), jsonb_build_object('status', _status));
end$$;

-- Adds a story by hand from 1 to 5 article links. It is picked at once, so the
-- worker summarises it on its next run outside the daily budget.
create or replace function public.content_admin_add_story(_title text, _urls text[])
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _id uuid;
  _u text;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(_title, ''))) not between 3 and 300 then
    raise exception 'title must be 3 to 300 characters' using errcode = '23514';
  end if;
  if coalesce(cardinality(_urls), 0) not between 1 and 5 then
    raise exception 'give 1 to 5 links' using errcode = '23514';
  end if;
  foreach _u in array _urls loop
    if _u !~ '^https?://[^\s/]+\.[^\s]+$' or char_length(_u) > 2000 then
      raise exception 'invalid link' using errcode = '23514';
    end if;
  end loop;

  insert into content.stories (external_id, title, source_urls, origin, status, decided_by, decided_at)
  values ('manual:' || gen_random_uuid()::text, btrim(_title), _urls, 'manual', 'picked', auth.uid(), now())
  returning id into _id;
  insert into content.events (story_id, kind, detail)
  values (_id, 'added_by_admin', jsonb_build_object('by', auth.uid()));
  perform public.write_audit('content.story_added', 'content_story', _id::text, null,
    jsonb_build_object('title', btrim(_title), 'urls', to_jsonb(_urls)));
  return _id;
end$$;

create or replace function public.content_admin_sources()
returns table (
  id bigint, name text, url text, kind text, weight smallint, enabled boolean,
  last_fetched_at timestamptz, last_error text, item_count integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select s.id, s.name, s.url, s.kind, s.weight, s.enabled, s.last_fetched_at, s.last_error,
           (select count(*)::integer from content.news_items n where n.source_id = s.id)
      from content.sources s
     order by s.enabled desc, s.weight desc, s.name;
end$$;

-- Creates a source when _id is null, otherwise updates it.
create or replace function public.content_admin_save_source(
  _id bigint, _name text, _url text, _kind text, _weight smallint, _enabled boolean)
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
    insert into content.sources (name, url, kind, weight, enabled)
    values (btrim(_name), btrim(_url), _kind, _weight, coalesce(_enabled, true))
    returning id into _new_id;
  else
    select to_jsonb(s) - 'last_error' - 'last_fetched_at' into _before from content.sources s where s.id = _id for update;
    if _before is null then
      raise exception 'source not found' using errcode = 'P0002';
    end if;
    update content.sources
       set name = btrim(_name), url = btrim(_url), kind = _kind, weight = _weight, enabled = coalesce(_enabled, enabled)
     where id = _id
    returning id into _new_id;
  end if;
  perform public.write_audit('content.source_saved', 'content_source', _new_id::text, _before,
    (select to_jsonb(s) - 'last_error' - 'last_fetched_at' from content.sources s where s.id = _new_id));
  return _new_id;
end$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
-- Least-privilege role for services/content. Create a LOGIN user out of band
-- (never in a migration) and `grant content_service to <that user>`.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'content_service') then
    create role content_service nologin;
  end if;
end$$;

alter table content.sources    enable row level security;
alter table content.stories    enable row level security;
alter table content.news_items enable row level security;
alter table content.events     enable row level security;
alter table content.settings   enable row level security;
revoke all on all tables in schema content from public, anon, authenticated;

grant usage on schema content to content_service;
grant select on content.sources, content.stories, content.news_items, content.events, content.settings to content_service;
do $$
declare
  _t text;
begin
  foreach _t in array array['sources', 'stories', 'news_items', 'events', 'settings'] loop
    execute format('drop policy if exists %I on content.%I', _t || '_service_read', _t);
    execute format('create policy %I on content.%I for select to content_service using (true)', _t || '_service_read', _t);
  end loop;
end$$;

revoke execute on function
  content.ingest_item(bigint, text, text, text, text, timestamptz),
  content.mark_source(bigint, text),
  content.refresh_scores(),
  content.next_to_summarise(integer),
  content.save_summary(uuid, text, text, smallint, text),
  content.record_summary_error(uuid, text)
  from public, anon, authenticated;
grant execute on function
  content.ingest_item(bigint, text, text, text, text, timestamptz),
  content.mark_source(bigint, text),
  content.refresh_scores(),
  content.next_to_summarise(integer),
  content.save_summary(uuid, text, text, smallint, text),
  content.record_summary_error(uuid, text)
  to content_service;

revoke execute on function
  public.content_admin_stories(text, integer),
  public.content_admin_set_story_status(uuid, text),
  public.content_admin_add_story(text, text[]),
  public.content_admin_sources(),
  public.content_admin_save_source(bigint, text, text, text, smallint, boolean)
  from public, anon;
grant execute on function
  public.content_admin_stories(text, integer),
  public.content_admin_set_story_status(uuid, text),
  public.content_admin_add_story(text, text[]),
  public.content_admin_sources(),
  public.content_admin_save_source(bigint, text, text, text, smallint, boolean)
  to authenticated;
