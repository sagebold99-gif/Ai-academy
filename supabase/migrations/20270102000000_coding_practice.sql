-- =============================================================================
-- Coding practice (docs/coding-practice.md): a learner's own usernames on outside coding sites, the totals we read
-- from the two sites with an open API (Codeforces, Codewars), links to certificates, and the practice problems ticked
-- off. The problem list itself is in the app (apps/web/src/lib/practice/problems.ts), not here.
--
-- * Only the learner sees any of it. Staff have no way in on purpose, and nothing here counts toward a course,
--   a certificate or a leaderboard: we can't tell who is behind an outside account.
-- * Learners go through the functions below, never the tables. Totals are written by the app's server only.
-- * Rows go with the account. coding_profile_delete() clears everything at any time.
-- =============================================================================

begin;

create table if not exists public.coding_profiles (
  user_id       uuid primary key references public.profiles(id) on delete cascade,
  codeforces    text check (codeforces ~ '^[A-Za-z0-9_.-]{3,24}$'),
  codewars      text check (codewars ~ '^[A-Za-z0-9][A-Za-z0-9 _.-]{0,49}$'),
  hackerrank    text check (hackerrank ~ '^[A-Za-z0-9_]{1,50}$'),
  leetcode      text check (leetcode ~ '^[A-Za-z0-9_-]{1,50}$'),
  certificates  text[] not null default '{}' check (cardinality(certificates) <= 10),
  stats         jsonb not null default '{}'::jsonb check (jsonb_typeof(stats) = 'object'),
  updated_at    timestamptz not null default now()
);

create table if not exists public.practice_done (
  user_id  uuid not null references public.profiles(id) on delete cascade,
  problem  text not null check (problem ~ '^[a-z]+:[A-Za-z0-9._/-]{1,120}$'),
  source   text not null default 'learner' check (source in ('learner', 'site')),
  done_at  timestamptz not null default now(),
  primary key (user_id, problem)
);

-- Closed to the API: everything goes through the functions below. RLS on with no policy refuses any later grant too.
alter table public.coding_profiles enable row level security;
alter table public.practice_done   enable row level security;
revoke all on public.coding_profiles, public.practice_done from anon, authenticated;

create or replace function public.require_practice_user()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null or not exists (select 1 from public.profiles p where p.id = _uid and not p.is_suspended) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return _uid;
end$$;

-- The caller's own profile and ticks, or empty values when nothing is saved yet.
create or replace function public.coding_profile_mine()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := public.require_practice_user(); _p public.coding_profiles;
begin
  select * into _p from public.coding_profiles p where p.user_id = _uid;
  return jsonb_build_object(
    'codeforces', _p.codeforces, 'codewars', _p.codewars, 'hackerrank', _p.hackerrank, 'leetcode', _p.leetcode,
    'certificates', to_jsonb(coalesce(_p.certificates, '{}'::text[])), 'stats', coalesce(_p.stats, '{}'::jsonb),
    'done', coalesce((select jsonb_agg(d.problem order by d.done_at, d.problem) from public.practice_done d where d.user_id = _uid), '[]'::jsonb));
end$$;

-- Saves the usernames and certificate links. Changing or clearing a username drops that site's old totals.
create or replace function public.coding_profile_save(
  _codeforces text, _codewars text, _hackerrank text, _leetcode text, _certificates text[])
returns void language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.require_practice_user(); _certs text[]; _bad text;
begin
  _certs := array(select x from unnest(coalesce(_certificates, '{}'::text[])) with ordinality u(x, n)
                   where x is not null group by x order by min(n));
  if cardinality(_certs) > 10 then raise exception 'at most 10 certificate links' using errcode = '22023'; end if;
  select x into _bad from unnest(_certs) x where x !~ '^https://www\.hackerrank\.com/certificates/(iframe/)?[A-Za-z0-9]{6,40}$' limit 1;
  if _bad is not null then raise exception 'use the link of a HackerRank certificate' using errcode = '22023'; end if;
  insert into public.coding_profiles as p (user_id, codeforces, codewars, hackerrank, leetcode, certificates)
    values (_uid, nullif(_codeforces, ''), nullif(_codewars, ''), nullif(_hackerrank, ''), nullif(_leetcode, ''), _certs)
  on conflict (user_id) do update set
    codeforces = excluded.codeforces, codewars = excluded.codewars, hackerrank = excluded.hackerrank,
    leetcode = excluded.leetcode, certificates = excluded.certificates, updated_at = now(),
    stats = p.stats
      - case when p.codeforces is distinct from excluded.codeforces then 'codeforces' else '' end
      - case when p.codewars is distinct from excluded.codewars then 'codewars' else '' end;
end$$;

-- Ticks or unticks one practice problem.
create or replace function public.practice_set_done(_problem text, _done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.require_practice_user();
begin
  if _problem is null or _problem !~ '^[a-z]+:[A-Za-z0-9._/-]{1,120}$' then raise exception 'unknown problem' using errcode = '22023'; end if;
  if _done is not true then
    delete from public.practice_done d where d.user_id = _uid and d.problem = _problem;
    return;
  end if;
  if (select count(*) from public.practice_done d where d.user_id = _uid) >= 500 then
    raise exception 'too many problems ticked' using errcode = '22023';
  end if;
  insert into public.practice_done (user_id, problem) values (_uid, _problem) on conflict do nothing;
end$$;

-- Everything on the coding profile page, gone.
create or replace function public.coding_profile_delete()
returns void language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.require_practice_user();
begin
  delete from public.practice_done where user_id = _uid;
  delete from public.coding_profiles where user_id = _uid;
end$$;

-- What the app's server read from Codeforces or Codewars. Ignored when the learner changed the username meanwhile.
create or replace function public.coding_profile_set_stats(_user_id uuid, _site text, _username text, _stats jsonb, _solved text[])
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if _site not in ('codeforces', 'codewars') or jsonb_typeof(_stats) is distinct from 'object' then
    raise exception 'bad site or totals' using errcode = '22023';
  end if;
  update public.coding_profiles p set stats = p.stats || jsonb_build_object(_site, _stats)
   where p.user_id = _user_id and _username = case _site when 'codeforces' then p.codeforces else p.codewars end;
  if not found then return false; end if;
  insert into public.practice_done (user_id, problem, source)
    select _user_id, x, 'site' from unnest(coalesce(_solved, '{}'::text[])) x where x like _site || ':%' limit 200
    on conflict do nothing;
  return true;
end$$;

revoke execute on function
  public.require_practice_user(), public.coding_profile_mine(), public.coding_profile_save(text, text, text, text, text[]),
  public.practice_set_done(text, boolean), public.coding_profile_delete(),
  public.coding_profile_set_stats(uuid, text, text, jsonb, text[])
  from public, anon, authenticated;
grant execute on function
  public.coding_profile_mine(), public.coding_profile_save(text, text, text, text, text[]),
  public.practice_set_done(text, boolean), public.coding_profile_delete()
  to authenticated;
grant execute on function public.coding_profile_set_stats(uuid, text, text, jsonb, text[]) to service_role;

commit;
