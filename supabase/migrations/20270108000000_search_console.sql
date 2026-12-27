-- =============================================================================
-- Weekly Google Search Console read (docs/search-numbers.md). Rishi, 2026-12-27:
-- "utilise google serch free tier", then "Build it".
--   * Once a week the worker (role content_service) reads the last complete
--     weeks from the Search Console API with a read-only sign-in and saves, per
--     week: total clicks and impressions, the average position, and the top
--     search words, pages, countries and devices. Through content.search_*.
--   * Admins read them on Admin > Search numbers through
--     public.content_admin_search (role re-checked).
-- Only totals from Google are kept. Nothing here is about a person, and nothing
-- is sent to Google. Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
-- One row per week. Weeks run Monday to Sunday on Google's calendar (Pacific Time).
create table if not exists content.search_weeks (
  week_start   date primary key check (extract(isodow from week_start) = 1),
  clicks       integer not null check (clicks >= 0),
  impressions  integer not null check (impressions >= 0),
  -- Average position over the week. null when the site was never shown.
  position     numeric(7, 2) check (position is null or position >= 1),
  fetched_at   timestamptz not null default now()
);

-- The top rows of a week, for each way of splitting it.
create table if not exists content.search_rows (
  week_start   date not null references content.search_weeks (week_start) on delete cascade,
  kind         text not null check (kind in ('query', 'page', 'country', 'device')),
  key          text not null check (char_length(key) between 1 and 300),
  clicks       integer not null check (clicks >= 0),
  impressions  integer not null check (impressions >= 0),
  position     numeric(7, 2) check (position is null or position >= 1),
  primary key (week_start, kind, key)
);

-- When the read last ran, and why it failed if it did.
create table if not exists content.search_state (
  id           boolean primary key default true check (id),
  last_run_at  timestamptz,
  last_ok_at   timestamptz,
  last_error   text
);
insert into content.search_state (id) values (true) on conflict (id) do nothing;

alter table content.search_weeks enable row level security;
alter table content.search_rows enable row level security;
alter table content.search_state enable row level security;
revoke all on content.search_weeks, content.search_rows, content.search_state from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Worker API (content_service only)
-- ---------------------------------------------------------------------------

-- One week as Google gave it. Saving a week again replaces it, because Google corrects recent days.
-- _rows: [{"kind": "query", "key": "...", "clicks": 1, "impressions": 3, "position": 4.2}, ...], at most 200 kept.
create or replace function content.search_save(_week date, _clicks integer, _impressions integer, _position numeric, _rows jsonb)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer;
begin
  if _week is null or extract(isodow from _week) <> 1 then
    raise exception 'A week starts on a Monday' using errcode = '22023';
  end if;
  if _week > current_date or _week < current_date - 500 then
    raise exception 'That week is out of range' using errcode = '22023';
  end if;
  insert into content.search_weeks as w (week_start, clicks, impressions, position)
  values (_week, greatest(coalesce(_clicks, 0), 0), greatest(coalesce(_impressions, 0), 0),
          case when _position >= 1 and coalesce(_impressions, 0) > 0 then round(_position, 2) end)
  on conflict (week_start) do update
     set clicks = excluded.clicks, impressions = excluded.impressions, position = excluded.position, fetched_at = now();

  delete from content.search_rows r where r.week_start = _week;
  insert into content.search_rows (week_start, kind, key, clicks, impressions, position)
  select _week, x.kind, left(x.key, 300), greatest(coalesce(x.clicks, 0), 0), greatest(coalesce(x.impressions, 0), 0),
         case when x.position >= 1 then round(x.position, 2) end
    from (
      select e ->> 'kind' as kind, btrim(e ->> 'key') as key,
             round((e ->> 'clicks')::numeric)::integer as clicks,
             round((e ->> 'impressions')::numeric)::integer as impressions,
             (e ->> 'position')::numeric as position
        from jsonb_array_elements(case when jsonb_typeof(_rows) = 'array' then _rows else '[]'::jsonb end) e
       where jsonb_typeof(e) = 'object'
       limit 200
    ) x
   where x.kind in ('query', 'page', 'country', 'device') and x.key <> ''
  on conflict (week_start, kind, key) do nothing;
  get diagnostics _n = row_count;

  update content.search_state s set last_run_at = now(), last_ok_at = now(), last_error = null where s.id;
  return _n;
end$$;

-- A run that failed: the reason shows on the admin page, and next week's run tries again.
create or replace function content.search_failed(_error text)
returns void
language sql security definer
set search_path = ''
as $$
  update content.search_state s set last_run_at = now(), last_error = left(coalesce(nullif(btrim(_error), ''), 'failed'), 300) where s.id;
$$;

-- ---------------------------------------------------------------------------
-- Admin API
-- ---------------------------------------------------------------------------
-- The last _weeks weeks of totals, and the newest week's top rows.
create or replace function public.content_admin_search(_weeks integer default 8)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _n integer := greatest(1, least(coalesce(_weeks, 8), 26));
  _latest date;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select max(w.week_start) into _latest from content.search_weeks w;
  return jsonb_build_object(
    'state', (select jsonb_build_object('last_run_at', s.last_run_at, 'last_ok_at', s.last_ok_at, 'last_error', s.last_error)
                from content.search_state s),
    'weeks', coalesce((
      select jsonb_agg(jsonb_build_object('week_start', x.week_start, 'clicks', x.clicks, 'impressions', x.impressions,
                                          'position', x.position) order by x.week_start desc)
        from (select w.* from content.search_weeks w order by w.week_start desc limit _n) x), '[]'::jsonb),
    'latest', _latest,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('kind', r.kind, 'key', r.key, 'clicks', r.clicks, 'impressions', r.impressions,
                                          'position', r.position)
                       order by r.kind, r.clicks desc, r.impressions desc, r.key)
        from content.search_rows r where r.week_start = _latest), '[]'::jsonb));
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
revoke execute on function
  content.search_failed(text),
  content.search_save(date, integer, integer, numeric, jsonb)
  from public, anon, authenticated;
grant execute on function
  content.search_failed(text),
  content.search_save(date, integer, integer, numeric, jsonb)
  to content_service;

revoke execute on function public.content_admin_search(integer) from public, anon;
grant execute on function public.content_admin_search(integer) to authenticated;
