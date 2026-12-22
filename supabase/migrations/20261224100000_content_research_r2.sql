-- =============================================================================
-- Research Shorts, phase R2 (docs/content-engine/research-shorts-plan.md):
-- recent AI papers by topic become animated videos in the C2 review queue.
-- The research job (role content_service) stores papers it finds on arXiv,
-- writes a checked plan through the LLM hub and queues one story + video per
-- paper through content.research_* functions. The C2 render job makes the
-- video; review, approval and posting are C2's and C3's, unchanged.
-- Admins edit topics and the daily number through public.content_admin_research_*,
-- which re-check has_role('admin') and write audit_log. Starts switched off.
-- Only paper metadata is stored (arXiv metadata is CC0), never the PDF.
-- Idempotent: safe to re-run.
-- =============================================================================

-- A research video hangs off a story like a news video does, so the review page, posting, YouTube and the /news
-- page work as they are. Research stories never get news items, so news clustering never touches them.
alter table content.stories drop constraint if exists stories_origin_check;
alter table content.stories add constraint stories_origin_check
  check (origin in ('feed', 'manual', 'external', 'research'));

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists content.research_settings (
  id            boolean primary key default true check (id),
  enabled       boolean not null default false,
  per_day       smallint not null default 1 check (per_day between 1 and 3),
  max_age_days  smallint not null default 10 check (max_age_days between 2 and 30),
  updated_by    uuid,
  updated_at    timestamptz not null default now()
);
insert into content.research_settings (id) values (true) on conflict (id) do nothing;

create table if not exists content.research_topics (
  id            text primary key check (id ~ '^[a-z][a-z0-9-]{1,30}$'),
  label         text not null check (char_length(label) between 2 and 40),
  categories    text[] not null check (cardinality(categories) between 1 and 8),
  keywords      text[] not null check (cardinality(keywords) between 1 and 12),
  enabled       boolean not null default true,
  sort          smallint not null default 100,
  last_used_at  timestamptz,
  updated_by    uuid,
  updated_at    timestamptz not null default now()
);

insert into content.research_topics (id, label, categories, keywords, sort) values
  ('agents', 'LLM agents', '{cs.AI,cs.CL,cs.LG}', '{agent,agentic,"tool use",multi-agent}', 10),
  ('rag', 'RAG and retrieval', '{cs.CL,cs.IR,cs.AI}', '{retrieval-augmented,RAG,retrieval}', 20),
  ('safety', 'AI safety', '{cs.AI,cs.CL,cs.CR,cs.LG}', '{safety,alignment,jailbreak,"red teaming"}', 30),
  ('small-models', 'Small and efficient models', '{cs.CL,cs.LG}', '{"small language model",quantization,distillation,"efficient inference"}', 40),
  ('fraud', 'Fraud and risk', '{cs.LG,cs.CR,cs.AI,q-fin.RM}', '{fraud,scam,"anomaly detection",risk}', 50),
  ('multimodal', 'Vision and multimodal', '{cs.CV,cs.CL}', '{vision-language,multimodal,image,video}', 60),
  ('education', 'AI in education', '{cs.CY,cs.AI,cs.CL,cs.HC}', '{education,tutor,student,"learning outcomes"}', 70),
  ('rl', 'Reinforcement learning', '{cs.LG,cs.AI}', '{"reinforcement learning",RLHF,GRPO,reward}', 80)
on conflict (id) do nothing;

create table if not exists content.papers (
  id          uuid primary key default gen_random_uuid(),
  arxiv_id    text not null unique check (arxiv_id ~ '^[0-9]{4}\.[0-9]{4,5}$'),
  topic_id    text not null references content.research_topics (id) on update cascade,
  title       text not null check (char_length(title) between 3 and 400),
  abstract    text not null check (char_length(abstract) between 20 and 5000),
  authors     text[] not null default '{}' check (cardinality(authors) <= 50),
  published   date not null,
  url         text not null check (url ~ '^https://arxiv\.org/abs/[0-9]{4}\.[0-9]{4,5}$'),
  upvotes     integer not null default 0 check (upvotes >= 0),
  score       numeric(10, 3) not null default 0,
  status      text not null default 'found' check (status in ('found', 'queued', 'failed')),
  plan        jsonb,
  llm_model   text,
  story_id    uuid unique references content.stories (id) on delete set null,
  last_error  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists papers_created_idx on content.papers (created_at desc);

-- ---------------------------------------------------------------------------
-- Worker API (content_service)
-- ---------------------------------------------------------------------------

-- Settings, how many research videos were queued today (IST) and the enabled topics, least recently used first.
create or replace function content.research_config()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', s.enabled,
    'per_day', s.per_day,
    'max_age_days', s.max_age_days,
    'queued_today', (select count(*) from content.papers p
                      where p.status = 'queued'
                        and (p.updated_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
    'topics', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label, 'categories', t.categories,
                                                            'keywords', t.keywords)
                                         order by t.last_used_at nulls first, t.sort, t.id)
                          from content.research_topics t where t.enabled), '[]'::jsonb))
  from content.research_settings s;
$$;

-- Which of these arXiv ids are already stored (any status), so the job never plans the same paper twice.
create or replace function content.research_seen(_ids text[])
returns setof text
language sql stable security definer
set search_path = ''
as $$
  select p.arxiv_id from content.papers p where p.arxiv_id = any (coalesce(_ids, '{}'));
$$;

-- Stores a paper the job found. Returns its id, or null when it was already stored.
create or replace function content.research_add_paper(
  _arxiv_id text, _topic text, _title text, _abstract text, _authors text[], _published date, _upvotes integer,
  _score numeric)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _id uuid;
begin
  insert into content.papers (arxiv_id, topic_id, title, abstract, authors, published, url, upvotes, score)
  values (_arxiv_id, _topic, left(btrim(_title), 400), left(btrim(_abstract), 5000), coalesce(_authors[1:50], '{}'),
          _published, 'https://arxiv.org/abs/' || _arxiv_id, greatest(coalesce(_upvotes, 0), 0), coalesce(_score, 0))
  on conflict (arxiv_id) do nothing
  returning id into _id;
  if _id is not null then
    insert into content.events (kind, detail) values ('paper_found', jsonb_build_object('arxiv_id', _arxiv_id, 'topic', _topic));
  end if;
  return _id;
end$$;

-- A checked plan becomes a picked research story and a queued video in one step.
create or replace function content.research_queue(_paper uuid, _plan jsonb, _caption text, _narration text, _model text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _p content.papers;
  _story uuid;
  _video uuid;
begin
  select * into _p from content.papers where id = _paper for update;
  if _p.id is null then
    raise exception 'paper not found' using errcode = 'P0002';
  end if;
  if _p.status = 'queued' then
    raise exception 'paper already queued' using errcode = '23505';
  end if;
  if jsonb_typeof(_plan) is distinct from 'object' or jsonb_typeof(_plan -> 'scenes') is distinct from 'array'
     or octet_length(_plan::text) > 20000 then
    raise exception 'invalid plan' using errcode = '23514';
  end if;
  insert into content.stories (external_id, title, summary, script, source_urls, origin, status, summarised_at, llm_model)
  values ('arxiv:' || _p.arxiv_id, left(_p.title, 300), left(btrim(_caption), 1500), left(btrim(_narration), 2500),
          array[_p.url], 'research', 'picked', now(), left(_model, 100))
  returning id into _story;
  insert into content.videos (story_id) values (_story) returning id into _video;
  update content.papers
     set status = 'queued', plan = _plan, llm_model = left(_model, 100), story_id = _story, last_error = null,
         updated_at = now()
   where id = _paper;
  update content.research_topics set last_used_at = now() where id = _p.topic_id;
  insert into content.events (story_id, video_id, kind, detail)
  values (_story, _video, 'video_queued', jsonb_build_object('by', 'research', 'arxiv_id', _p.arxiv_id));
  return _video;
end$$;

create or replace function content.research_failed(_paper uuid, _error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.papers set status = 'failed', last_error = left(_error, 500), updated_at = now()
   where id = _paper and status = 'found';
$$;

-- What the render job needs to animate a research video: the paper's facts and its checked plan.
create or replace function content.research_for_story(_story uuid)
returns table (arxiv_id text, title text, published date, authors text[], url text, topic_id text, topic_label text,
               plan jsonb)
language sql stable security definer
set search_path = ''
as $$
  select p.arxiv_id, p.title, p.published, p.authors, p.url, p.topic_id, t.label, p.plan
    from content.papers p
    join content.research_topics t on t.id = p.topic_id
   where p.story_id = _story and p.plan is not null;
$$;

-- ---------------------------------------------------------------------------
-- Admin API (public, so PostgREST exposes it; each call re-checks the admin role)
-- ---------------------------------------------------------------------------
create or replace function public.content_admin_research()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' - 'updated_by' from content.research_settings s),
    'topics', coalesce((select jsonb_agg(to_jsonb(t) - 'updated_by' order by t.sort, t.id) from content.research_topics t), '[]'::jsonb),
    'papers', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select p.id, p.arxiv_id, p.topic_id, p.title, p.published, p.url, p.upvotes, p.status, p.last_error, p.created_at,
               v.id as video_id, v.status as video_status
          from content.papers p
          left join content.videos v on v.story_id = p.story_id
         order by p.created_at desc
         limit 30) x), '[]'::jsonb));
end$$;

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

-- Adds or edits a topic. Categories are arXiv category codes; keywords are matched in the abstract.
create or replace function public.content_admin_research_save_topic(
  _id text, _label text, _categories text[], _keywords text[], _enabled boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before jsonb;
  _cats text[];
  _kws text[];
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select array_agg(distinct btrim(c)) into _cats from unnest(coalesce(_categories, '{}')) c where btrim(c) <> '';
  select array_agg(distinct btrim(k)) into _kws from unnest(coalesce(_keywords, '{}')) k where btrim(k) <> '';
  if _id !~ '^[a-z][a-z0-9-]{1,30}$' or char_length(btrim(coalesce(_label, ''))) not between 2 and 40
     or coalesce(cardinality(_cats), 0) not between 1 and 8 or coalesce(cardinality(_kws), 0) not between 1 and 12
     or _enabled is null
     or exists (select 1 from unnest(_cats) c where c !~ '^[a-z-]+(\.[A-Za-z-]+)?$')
     or exists (select 1 from unnest(_kws) k where char_length(k) > 40 or k ~ '["\\]') then
    raise exception 'Topic: an id like rag, a label, 1 to 8 arXiv categories like cs.CL and 1 to 12 keywords'
      using errcode = '23514';
  end if;
  select to_jsonb(t) - 'updated_by' - 'updated_at' - 'last_used_at' into _before from content.research_topics t where id = _id;
  insert into content.research_topics (id, label, categories, keywords, enabled, updated_by, updated_at)
  values (_id, btrim(_label), _cats, _kws, _enabled, auth.uid(), now())
  on conflict (id) do update
    set label = excluded.label, categories = excluded.categories, keywords = excluded.keywords,
        enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
  perform public.write_audit('content.research_topic_saved', 'content_research_topic', _id, _before,
    (select to_jsonb(t) - 'updated_by' - 'updated_at' - 'last_used_at' from content.research_topics t where id = _id));
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table content.research_settings enable row level security;
alter table content.research_topics   enable row level security;
alter table content.papers            enable row level security;
revoke all on content.research_settings, content.research_topics, content.papers from public, anon, authenticated;
grant select on content.research_settings, content.research_topics, content.papers to content_service;
drop policy if exists research_settings_service_read on content.research_settings;
create policy research_settings_service_read on content.research_settings for select to content_service using (true);
drop policy if exists research_topics_service_read on content.research_topics;
create policy research_topics_service_read on content.research_topics for select to content_service using (true);
drop policy if exists papers_service_read on content.papers;
create policy papers_service_read on content.papers for select to content_service using (true);

revoke execute on function
  content.research_config(),
  content.research_seen(text[]),
  content.research_add_paper(text, text, text, text, text[], date, integer, numeric),
  content.research_queue(uuid, jsonb, text, text, text),
  content.research_failed(uuid, text),
  content.research_for_story(uuid)
  from public, anon, authenticated;
grant execute on function
  content.research_config(),
  content.research_seen(text[]),
  content.research_add_paper(text, text, text, text, text[], date, integer, numeric),
  content.research_queue(uuid, jsonb, text, text, text),
  content.research_failed(uuid, text),
  content.research_for_story(uuid)
  to content_service;

revoke execute on function
  public.content_admin_research(),
  public.content_admin_research_save_settings(boolean, smallint, smallint),
  public.content_admin_research_save_topic(text, text, text[], text[], boolean)
  from public, anon;
grant execute on function
  public.content_admin_research(),
  public.content_admin_research_save_settings(boolean, smallint, smallint),
  public.content_admin_research_save_topic(text, text, text[], text[], boolean)
  to authenticated;
