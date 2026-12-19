-- =============================================================================
-- Phase 5 remainder: course leaderboards.
-- Builds on 20261218000600 (scoring). Idempotent: safe to re-run.
--
-- Privacy first:
--   * Learners are hidden until they switch "Show me on leaderboards" on (profile-wide, default off).
--   * Only a short name is shown (first name + last initial), never an email or a full name.
--   * Only people in the same course (or its editors) can see that course's board.
--   * Instructors can turn the board off per course (on by default).
-- Scores come from compute_course_score, so the board always agrees with "Your score".
-- =============================================================================

begin;

alter table public.profiles add column if not exists show_on_leaderboards boolean not null default false;
alter table public.course_grading add column if not exists leaderboard_enabled boolean not null default true;

-- "Asha Rao Kumar" -> "Asha K."; one word stays as is; blank -> "Learner".
create or replace function public.leaderboard_name(_full_name text)
returns text language sql immutable set search_path = '' as $$
  select case
    when nullif(btrim(coalesce(_full_name, '')), '') is null then 'Learner'
    else (select case when cardinality(w) = 1 then left(w[1], 40)
                      else left(w[1], 40) || ' ' || upper(left(w[cardinality(w)], 1)) || '.' end
            from (select regexp_split_to_array(btrim(_full_name), '\s+') as w) s)
  end;
$$;

-- The board for one course: top _limit learners who chose to be shown, plus the caller's own standing.
create or replace function public.course_leaderboard(_course_id uuid, _limit int default 10)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _editor boolean; _enabled boolean; _shown boolean; _graded boolean;
  _rows jsonb; _me jsonb; _total int; _lim int := least(greatest(coalesce(_limit, 10), 1), 50);
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  _editor := public.can_edit_course(_course_id, _uid);
  if not _editor and not public.is_enrolled(_course_id, _uid) then
    raise exception 'enroll to see the leaderboard' using errcode = '42501';
  end if;
  _enabled := coalesce((select g.leaderboard_enabled from public.course_grading g where g.course_id = _course_id), true);
  _shown := coalesce((select p.show_on_leaderboards from public.profiles p where p.id = _uid), false);
  _graded := coalesce((public.compute_course_score(_course_id, _uid)->>'graded')::boolean, false);
  if not _enabled or not _graded then
    return jsonb_build_object('enabled', _enabled, 'graded', _graded, 'opted_in', _shown,
                              'rows', '[]'::jsonb, 'total', 0, 'me', null);
  end if;

  with lb as materialized (
    select e.user_id, public.leaderboard_name(p.full_name) as name,
           (public.compute_course_score(_course_id, e.user_id)->>'overall_pct')::int as pct,
           exists (select 1 from public.certificates c
                    where c.course_id = _course_id and c.user_id = e.user_id and c.revoked_at is null) as certified,
           p.show_on_leaderboards as shown
      from public.enrollments e join public.profiles p on p.id = e.user_id
     where e.course_id = _course_id and (p.show_on_leaderboards or e.user_id = _uid)
  ), ranked as (
    select l.*, rank() over (order by l.pct desc)::int as rk from lb l where l.shown and l.pct > 0
  )
  select (select count(*)::int from ranked),
         (select coalesce(jsonb_agg(jsonb_build_object('rank', r.rk, 'name', r.name, 'pct', r.pct,
                                                       'certified', r.certified, 'me', r.user_id = _uid)
                                    order by r.rk, r.name), '[]'::jsonb)
            from ranked r where r.rk <= _lim),
         (select jsonb_build_object('pct', m.pct, 'shown', m.shown,
                                    'rank', case when m.pct > 0
                                                 then 1 + (select count(*)::int from ranked o where o.pct > m.pct and o.user_id <> _uid) end)
            from lb m where m.user_id = _uid)
    into _total, _rows, _me;

  return jsonb_build_object('enabled', true, 'graded', true, 'opted_in', _shown, 'rows', _rows, 'total', _total, 'me', _me);
end$$;

-- Learner: show or hide themselves on every course board.
create or replace function public.set_leaderboard_opt_in(_show boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if _show is null then raise exception 'choose show or hide' using errcode = '22023'; end if;
  update public.profiles set show_on_leaderboards = _show where id = _uid;
  return _show;
end$$;

-- Course editors: turn a course's board on or off.
create or replace function public.staff_set_leaderboard(_course_id uuid, _enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_edit_course(_course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  if _enabled is null then raise exception 'choose on or off' using errcode = '22023'; end if;
  insert into public.course_grading (course_id, leaderboard_enabled, updated_at, updated_by)
    values (_course_id, _enabled, now(), auth.uid())
  on conflict (course_id) do update
    set leaderboard_enabled = excluded.leaderboard_enabled, updated_at = now(), updated_by = auth.uid();
  perform public.write_audit('course.leaderboard_set', 'course', _course_id::text, null,
                             jsonb_build_object('enabled', _enabled));
end$$;

revoke execute on function
  public.leaderboard_name(text), public.course_leaderboard(uuid, int),
  public.set_leaderboard_opt_in(boolean), public.staff_set_leaderboard(uuid, boolean)
  from public, anon;
revoke execute on function public.leaderboard_name(text) from authenticated;
grant execute on function
  public.course_leaderboard(uuid, int), public.set_leaderboard_opt_in(boolean), public.staff_set_leaderboard(uuid, boolean)
  to authenticated;

commit;
