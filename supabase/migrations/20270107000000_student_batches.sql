-- =============================================================================
-- Student batches (Rishi, 2026-12-27: "add one more section for managing student batches, i can see bacth overview").
-- Docs: docs/student-batches.md
--
-- * public.batches: a named group of students taking one course together, with dates, a weekly timing line, an optional
--   seat limit and its own instructor. public.batch_members: who is in it. A student must be enrolled in the course,
--   and is in at most one batch of a course; losing the enrolment (a refund) takes them out of the batch too.
-- * A batch changes nothing about buying: prices, the live cohort tier, its seats and orders stay on the course
--   (20261226300000). Adding a student to a batch neither enrols nor charges anyone.
-- * live_sessions.batch_id: a class for one batch. Only that batch's students (and whoever teaches it) see it listed,
--   get its link, notes, files, recording and reminders. Classes without a batch work as before.
-- * Who may see a batch and its students: admins, the batch's own instructor, and the course's own instructor (who
--   already sees everyone enrolled). Only admins create batches and move students. A student sees their own batch's
--   name, dates, timing and instructor, never who else is in it.
-- * The batch's instructor may schedule and run that batch's classes without being able to edit the course.
-- Idempotent: safe to re-run.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.batches (
  id             uuid primary key default gen_random_uuid(),
  course_id      uuid not null references public.courses(id) on delete cascade,
  name           text not null check (char_length(name) between 2 and 80),
  starts_on      date not null,
  ends_on        date,
  timing         text check (char_length(timing) between 1 and 120),
  seats          int check (seats between 1 and 500),
  instructor_id  uuid references public.profiles(id) on delete set null,
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint batches_dates check (ends_on is null or ends_on >= starts_on),
  constraint batches_id_course_key unique (id, course_id)
);
create unique index if not exists batches_course_name_key on public.batches (course_id, lower(name));
create index if not exists batches_instructor_idx on public.batches (instructor_id);
create index if not exists batches_created_by_idx on public.batches (created_by);
drop trigger if exists batches_touch on public.batches;
create trigger batches_touch before update on public.batches
  for each row execute function public.touch_updated_at();

create table if not exists public.batch_members (
  batch_id   uuid not null,
  course_id  uuid not null,
  user_id    uuid not null,
  added_by   uuid references public.profiles(id) on delete set null,
  added_at   timestamptz not null default now(),
  -- One batch of a course per student.
  primary key (user_id, course_id),
  foreign key (batch_id, course_id) references public.batches (id, course_id) on delete cascade,
  foreign key (user_id, course_id) references public.enrollments (user_id, course_id) on delete cascade
);
create index if not exists batch_members_batch_idx on public.batch_members (batch_id, course_id);
create index if not exists batch_members_added_by_idx on public.batch_members (added_by);

-- A class for one batch. No "on delete": a batch with classes can't be deleted, because its classes would otherwise
-- open to everyone enrolled.
alter table public.live_sessions add column if not exists batch_id uuid;
alter table public.live_sessions drop constraint if exists live_sessions_batch_fkey;
alter table public.live_sessions add constraint live_sessions_batch_fkey
  foreign key (batch_id, course_id) references public.batches (id, course_id);
-- Being in the batch is what lets a student in, so a batch's class never also asks for the live cohort tier.
alter table public.live_sessions drop constraint if exists live_sessions_batch_audience;
alter table public.live_sessions add constraint live_sessions_batch_audience check (batch_id is null or audience = 'all');
create index if not exists live_sessions_batch_idx on public.live_sessions (batch_id, course_id) where batch_id is not null;
-- Set when the class is scheduled; not readable or changeable through the API roles.
grant insert (batch_id) on public.live_sessions to authenticated;

-- Read and written only through the functions below.
alter table public.batches enable row level security;
alter table public.batch_members enable row level security;
revoke all on public.batches, public.batch_members from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Who may do what
-- ---------------------------------------------------------------------------
create or replace function public.is_batch_member(_batch_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.batch_members m where m.batch_id = _batch_id and m.user_id = _uid);
$$;

-- See the batch and its students, and schedule its classes.
create or replace function public.can_run_batch(_batch_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.batches b
     where b.id = _batch_id
       and (public.can_edit_course(b.course_id, _uid)
            or (b.instructor_id = _uid and public.has_role('instructor', _uid))));
$$;

-- Prepare and teach one class: the course's editors, and the instructor of the class's batch.
create or replace function public.can_teach_class(_session_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.live_sessions s
     where s.id = _session_id
       and (public.can_edit_course(s.course_id, _uid)
            or (s.batch_id is not null and public.can_run_batch(s.batch_id, _uid))));
$$;

-- Who may see a batch's class listed: its students and whoever runs the batch.
create or replace function public.can_list_class(_batch_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_batch_member(_batch_id, auth.uid()) or public.can_run_batch(_batch_id, auth.uid());
$$;

-- Copy of 20261226900000 with the batch rule: a batch's class is for its students, whatever their tier.
create or replace function public.can_view_live_class(_session_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.live_sessions s join public.courses c on c.id = s.course_id
    where s.id = _session_id
      and (public.can_teach_class(s.id, _uid)
           or (c.status = 'published' and public.is_enrolled(s.course_id, _uid)
               and case when s.batch_id is not null then public.is_batch_member(s.batch_id, _uid)
                        else s.audience = 'all'
                             or exists (select 1 from public.enrollments e
                                         where e.user_id = _uid and e.course_id = s.course_id and e.tier = 'cohort') end)));
$$;

-- ---------------------------------------------------------------------------
-- 3. Live classes: rules that now know about batches
-- ---------------------------------------------------------------------------
drop policy if exists live_sessions_read on public.live_sessions;
create policy live_sessions_read on public.live_sessions for select to authenticated
  using (exists (select 1 from public.courses c where c.id = course_id)
         and (batch_id is null or public.can_list_class(batch_id)));
-- Signed-out visitors have their own rule, so they never need to run a batch function.
drop policy if exists live_sessions_read_anon on public.live_sessions;
create policy live_sessions_read_anon on public.live_sessions for select to anon
  using (batch_id is null and exists (select 1 from public.courses c where c.id = course_id));
drop policy if exists live_sessions_insert on public.live_sessions;
create policy live_sessions_insert on public.live_sessions for insert to authenticated
  with check (public.can_edit_course(course_id) or (batch_id is not null and public.can_run_batch(batch_id)));
drop policy if exists live_sessions_update on public.live_sessions;
create policy live_sessions_update on public.live_sessions for update to authenticated
  using (public.can_edit_course(course_id) or (batch_id is not null and public.can_run_batch(batch_id)))
  with check (public.can_edit_course(course_id) or (batch_id is not null and public.can_run_batch(batch_id)));
drop policy if exists live_sessions_delete on public.live_sessions;
create policy live_sessions_delete on public.live_sessions for delete to authenticated
  using (public.can_edit_course(course_id) or (batch_id is not null and public.can_run_batch(batch_id)));

drop policy if exists live_session_materials_read on public.live_session_materials;
create policy live_session_materials_read on public.live_session_materials for select to authenticated
  using (public.can_teach_class(session_id) or (audience = 'learners' and public.can_view_live_class(session_id)));
drop policy if exists live_session_materials_insert on public.live_session_materials;
create policy live_session_materials_insert on public.live_session_materials for insert to authenticated
  with check (public.can_teach_class(session_id));
drop policy if exists live_session_materials_update on public.live_session_materials;
create policy live_session_materials_update on public.live_session_materials for update to authenticated
  using (public.can_teach_class(session_id)) with check (public.can_teach_class(session_id));
drop policy if exists live_session_materials_delete on public.live_session_materials;
create policy live_session_materials_delete on public.live_session_materials for delete to authenticated
  using (public.can_teach_class(session_id));

-- Join link and recording (copy of 20261226300000 with the batch rule).
create or replace function public.live_session_links(_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _s public.live_sessions; _editor boolean; _open boolean; _cohort_only boolean;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _s from public.live_sessions where id = _session_id;
  if _s.id is null then raise exception 'session not found' using errcode = 'P0002'; end if;
  _editor := public.can_teach_class(_session_id, _uid);
  if not _editor and not (public.is_enrolled(_s.course_id, _uid)
       and exists (select 1 from public.courses c where c.id = _s.course_id and c.status = 'published')) then
    raise exception 'enroll to join live sessions' using errcode = '42501';
  end if;
  if not _editor and _s.batch_id is not null and not public.is_batch_member(_s.batch_id, _uid) then
    raise exception 'this class is for one batch only' using errcode = '42501';
  end if;
  _cohort_only := _s.batch_id is null and _s.audience = 'cohort' and not _editor
    and not exists (select 1 from public.enrollments e where e.user_id = _uid and e.course_id = _s.course_id and e.tier = 'cohort');
  _open := _s.status = 'scheduled'
       and now() between _s.starts_at - interval '15 minutes' and _s.starts_at + make_interval(mins => _s.duration_minutes);
  return jsonb_build_object(
    'join_url', case when not _cohort_only and (_editor or _open) then _s.join_url end,
    'join_opens_at', _s.starts_at - interval '15 minutes',
    'recording_url', case when _cohort_only then null else _s.recording_url end,
    'cohort_only', _cohort_only);
end$$;

-- The class room (copy of 20261226900000; whoever teaches the class sees the speaker notes).
create or replace function public.live_class_room(_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _s public.live_sessions; _editor boolean;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _s from public.live_sessions where id = _session_id;
  if _s.id is null then raise exception 'session not found' using errcode = 'P0002'; end if;
  if not public.can_view_live_class(_session_id, _uid) then
    raise exception 'enroll to open this class' using errcode = '42501';
  end if;
  _editor := public.can_teach_class(_session_id, _uid);
  return jsonb_build_object(
    'editor', _editor,
    'topic', _s.topic,
    'speaker_notes_md', case when _editor then _s.speaker_notes_md end,
    'learner_notes_md', _s.learner_notes_md,
    'starter_code', _s.starter_code,
    'materials', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'kind', m.kind, 'title', m.title, 'url', m.url, 'storage_path', m.storage_path,
               'file_name', m.file_name, 'mime_type', m.mime_type, 'size_bytes', m.size_bytes,
               'audience', m.audience, 'position', m.position)
             order by m.position, m.created_at)
      from public.live_session_materials m
      where m.session_id = _session_id and (_editor or m.audience = 'learners')), '[]'::jsonb));
end$$;

-- Files (copy of 20261226900000; whoever teaches the class may upload and delete).
create or replace function public.can_manage_live_file(_name text, _uid uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare _parts text[] := string_to_array(_name, '/'); _course uuid; _session uuid;
begin
  if array_length(_parts, 1) <> 3 or _name like '%..%' or coalesce(_parts[3], '') = '' then return false; end if;
  begin
    _course := _parts[1]::uuid; _session := _parts[2]::uuid;
  exception when others then return false;
  end;
  return exists (select 1 from public.live_sessions s where s.id = _session and s.course_id = _course)
     and public.can_teach_class(_session, _uid);
end$$;

-- The next live class on the public course page (copy of 20261224600000): never one batch's class.
create or replace function public.course_public_extras(_course_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _ok boolean; _p public.course_instructor_profiles; _reviews jsonb; _stats record; _live jsonb;
begin
  select true into _ok from public.courses c where c.id = _course_id and c.status = 'published';
  if _ok is null then return null; end if;
  select * into _p from public.course_instructor_profiles where course_id = _course_id;
  select count(*)::int as n, round(avg(rating)::numeric, 1) as avg
    into _stats from public.course_reviews where course_id = _course_id and status = 'approved';
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) into _reviews from (
    select r.rating, r.body, public.review_author_label(p.full_name) as author, r.created_at
      from public.course_reviews r join public.profiles p on p.id = r.user_id
     where r.course_id = _course_id and r.status = 'approved'
     order by r.created_at desc limit 20) x;
  select jsonb_build_object('title', s.title, 'starts_at', s.starts_at, 'duration_minutes', s.duration_minutes) into _live
    from public.live_sessions s
   where s.course_id = _course_id and s.batch_id is null and s.status = 'scheduled' and s.starts_at > now()
   order by s.starts_at limit 1;
  return jsonb_build_object(
    'instructor', case when _p.course_id is null or (_p.headline is null and _p.bio is null and _p.link_url is null) then null
                       else jsonb_build_object('headline', _p.headline, 'bio', _p.bio, 'link_url', _p.link_url) end,
    'review_count', _stats.n,
    'rating_avg', _stats.avg,
    'reviews', _reviews,
    'next_live', _live);
end$$;

-- Upcoming live classes on the home page (copy of 20261224600000): never one batch's class.
create or replace function public.site_live_summary()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('upcoming', count(*)::int, 'next_starts_at', min(s.starts_at))
    from public.live_sessions s join public.courses c on c.id = s.course_id
   where c.status = 'published' and c.title !~* '^\s*\[test\]' and s.batch_id is null and s.status = 'scheduled'
     and s.starts_at > now() and s.starts_at < now() + interval '60 days';
$$;

-- Class reminders: a batch's class reminds that batch's students only. ops.scan_live_reminders() notes each reminder in
-- learn.nudges first and emails only when that row went in, so refusing the row stops the email. Done here, not in a
-- copy of the scanner, so it holds whichever version of the scanner a database has (20261226400000 or 20261229000000).
create or replace function learn.nudges_batch_only()
returns trigger language plpgsql security definer set search_path = '' as $$
declare _batch uuid;
begin
  select s.batch_id into _batch from public.live_sessions s where s.id::text = split_part(new.ref, ':', 1);
  if _batch is not null and not public.is_batch_member(_batch, new.user_id) then return null; end if;
  return new;
end$$;
revoke execute on function learn.nudges_batch_only() from public, anon, authenticated;
drop trigger if exists nudges_batch_only on learn.nudges;
create trigger nudges_batch_only before insert on learn.nudges
  for each row when (new.kind in ('live_24h', 'live_1h')) execute function learn.nudges_batch_only();

-- ---------------------------------------------------------------------------
-- 4. Reading batches
-- ---------------------------------------------------------------------------
-- One batch as the overview shows it. Internal: callers check who is asking first.
-- "Active" is a lesson opened in the last 7 days. Attendance isn't here because the site doesn't record it.
create or replace function public.batch_card(_batch_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', b.id, 'name', b.name, 'course_id', b.course_id, 'course_title', c.title, 'course_slug', c.slug,
    'course_published', c.status = 'published',
    'starts_on', b.starts_on, 'ends_on', b.ends_on, 'timing', b.timing, 'seats', b.seats,
    'instructor_id', b.instructor_id, 'instructor_name', coalesce(p.full_name, p.email::text),
    'students', m.students, 'finished', m.finished, 'active_7d', m.active, 'lessons_done', m.lessons_done,
    'lessons_total', (select count(*)::int from public.lessons l where l.course_id = b.course_id),
    'classes', s.classes, 'classes_over', s.over, 'class_ids', s.ids,
    'next_class', (select jsonb_build_object('id', n.id, 'title', n.title, 'starts_at', n.starts_at)
                     from public.live_sessions n
                    where n.batch_id = b.id and n.status = 'scheduled'
                      and n.starts_at + make_interval(mins => n.duration_minutes) > now()
                    order by n.starts_at limit 1))
    from public.batches b
    join public.courses c on c.id = b.course_id
    left join public.profiles p on p.id = b.instructor_id
    cross join lateral (
      select count(*)::int as students,
             count(e.completed_at)::int as finished,
             (count(*) filter (where lp.last_viewed_at > now() - interval '7 days'))::int as active,
             coalesce(sum(lp.done), 0)::int as lessons_done
        from public.batch_members bm
        join public.enrollments e on e.user_id = bm.user_id and e.course_id = bm.course_id
        left join lateral (select count(x.completed_at)::int as done, max(x.last_viewed_at) as last_viewed_at
                             from public.lesson_progress x
                            where x.user_id = bm.user_id and x.course_id = bm.course_id) lp on true
       where bm.batch_id = b.id) m
    cross join lateral (
      select (count(*) filter (where ls.status = 'scheduled'))::int as classes,
             (count(*) filter (where ls.status = 'scheduled'
                                 and ls.starts_at + make_interval(mins => ls.duration_minutes) <= now()))::int as over,
             coalesce(jsonb_agg(ls.id), '[]'::jsonb) as ids
        from public.live_sessions ls where ls.batch_id = b.id) s
   where b.id = _batch_id;
$$;

-- Every batch the caller may see: all of them for an admin, their own for an instructor.
create or replace function public.staff_batches()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_role('admin') or public.has_role('instructor')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(public.batch_card(b.id) order by b.starts_on desc, b.name)
                     from public.batches b where public.can_run_batch(b.id)), '[]'::jsonb);
end$$;

-- One batch with its students and classes. Null when there is no such batch or the caller may not see it.
create or replace function public.staff_batch(_batch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_run_batch(_batch_id) then return null; end if;
  return public.batch_card(_batch_id) || jsonb_build_object(
    'can_edit_course', (select public.can_edit_course(b.course_id) from public.batches b where b.id = _batch_id),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', bm.user_id, 'name', p.full_name, 'email', p.email, 'suspended', p.is_suspended,
               'tier', e.tier, 'added_at', bm.added_at, 'finished_at', e.completed_at,
               'lessons_done', (select count(*)::int from public.lesson_progress x
                                 where x.user_id = bm.user_id and x.course_id = bm.course_id and x.completed_at is not null),
               'last_active_at', (select max(x.last_viewed_at) from public.lesson_progress x
                                   where x.user_id = bm.user_id and x.course_id = bm.course_id))
             order by lower(coalesce(p.full_name, p.email::text)))
        from public.batch_members bm
        join public.enrollments e on e.user_id = bm.user_id and e.course_id = bm.course_id
        join public.profiles p on p.id = bm.user_id
       where bm.batch_id = _batch_id), '[]'::jsonb),
    'class_list', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'title', s.title, 'starts_at', s.starts_at, 'duration_minutes', s.duration_minutes,
               'status', s.status, 'recording_url', s.recording_url) order by s.starts_at)
        from public.live_sessions s where s.batch_id = _batch_id), '[]'::jsonb));
end$$;

-- The signed-in student's own batch of a course, or null.
create or replace function public.my_batch(_course_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', b.name, 'starts_on', b.starts_on, 'ends_on', b.ends_on, 'timing', b.timing,
                            'instructor_name', p.full_name)
    from public.batch_members m
    join public.batches b on b.id = m.batch_id
    left join public.profiles p on p.id = b.instructor_id
   where m.user_id = auth.uid() and m.course_id = _course_id;
$$;

-- For the admin's forms: courses with how many students are in no batch yet, and who can be a batch's instructor.
create or replace function public.admin_batch_options()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'title', c.title, 'published', c.status = 'published',
               'unplaced', u.n, 'unplaced_cohort', u.cohort) order by c.title)
        from public.courses c
        cross join lateral (
          select count(*)::int as n, (count(*) filter (where e.tier = 'cohort'))::int as cohort
            from public.enrollments e
           where e.course_id = c.id
             and not exists (select 1 from public.batch_members m where m.user_id = e.user_id and m.course_id = e.course_id)) u
       where c.status <> 'archived'), '[]'::jsonb),
    'instructors', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(p.full_name, p.email::text), 'email', p.email)
                       order by lower(coalesce(p.full_name, p.email::text)))
        from public.profiles p
       where not p.is_suspended
         and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role in ('instructor', 'admin'))), '[]'::jsonb));
end$$;

-- Students enrolled in the batch's course who are not in this batch, with the batch they are in now, if any.
create or replace function public.admin_batch_candidates(_batch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', e.user_id, 'name', p.full_name, 'email', p.email, 'tier', e.tier,
                                        'batch_name', ob.name)
                     order by ob.name nulls first, lower(coalesce(p.full_name, p.email::text)))
      from public.batches b
      join public.enrollments e on e.course_id = b.course_id
      join public.profiles p on p.id = e.user_id and not p.is_suspended
      left join public.batch_members m on m.user_id = e.user_id and m.course_id = e.course_id
      left join public.batches ob on ob.id = m.batch_id
     where b.id = _batch_id and m.batch_id is distinct from _batch_id), '[]'::jsonb);
end$$;

-- ---------------------------------------------------------------------------
-- 5. Managing batches (admins only)
-- ---------------------------------------------------------------------------
-- Creates a batch (_id null) or saves its details. The course can't change once the batch exists.
create or replace function public.admin_batch_save(
  _id uuid, _course_id uuid, _name text, _starts_on date, _ends_on date, _timing text, _seats int, _instructor_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _old public.batches; _new public.batches; _n int;
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  _name := btrim(coalesce(_name, ''));
  _timing := nullif(btrim(coalesce(_timing, '')), '');
  if char_length(_name) not between 2 and 80 then raise exception 'give the batch a name of 2 to 80 characters' using errcode = '22023'; end if;
  if char_length(_timing) > 120 then raise exception 'keep the timing to 120 characters' using errcode = '22023'; end if;
  if _starts_on is null then raise exception 'pick the start date' using errcode = '22023'; end if;
  if _ends_on < _starts_on then raise exception 'the end date can''t be before the start date' using errcode = '22023'; end if;
  if _seats is not null and _seats not between 1 and 500 then raise exception 'seats must be 1 to 500' using errcode = '22023'; end if;
  if _id is not null then
    select * into _old from public.batches where id = _id for update;
    if _old.id is null then raise exception 'batch not found' using errcode = 'P0002'; end if;
    _course_id := _old.course_id;
    select count(*)::int into _n from public.batch_members where batch_id = _id;
    if _seats < _n then
      raise exception 'this batch already has % students, so it needs at least that many seats', _n using errcode = '22023';
    end if;
  elsif not exists (select 1 from public.courses where id = _course_id) then
    raise exception 'pick a course' using errcode = '22023';
  end if;
  -- Checked when it changes, so a batch can still be edited after its instructor's role was taken away.
  if _instructor_id is not null and _instructor_id is distinct from _old.instructor_id
     and not (public.has_role('instructor', _instructor_id) or public.has_role('admin', _instructor_id)) then
    raise exception 'that person isn''t an instructor or an admin' using errcode = '22023';
  end if;
  if exists (select 1 from public.batches b
              where b.course_id = _course_id and lower(b.name) = lower(_name) and b.id is distinct from _id) then
    raise exception 'this course already has a batch called %', _name using errcode = '22023';
  end if;
  if _id is null then
    insert into public.batches (course_id, name, starts_on, ends_on, timing, seats, instructor_id, created_by)
    values (_course_id, _name, _starts_on, _ends_on, _timing, _seats, _instructor_id, auth.uid())
    returning * into _new;
  else
    update public.batches
       set name = _name, starts_on = _starts_on, ends_on = _ends_on, timing = _timing, seats = _seats,
           instructor_id = _instructor_id
     where id = _id returning * into _new;
  end if;
  perform public.write_audit(case when _id is null then 'batch.created' else 'batch.saved' end, 'batch', _new.id::text,
    case when _id is null then null else to_jsonb(_old) end, to_jsonb(_new));
  return _new.id;
end$$;

-- Puts students in the batch, moving them out of another batch of the same course. All or nothing.
create or replace function public.admin_batch_add(_batch_id uuid, _user_ids uuid[])
returns int language plpgsql security definer set search_path = '' as $$
declare _b public.batches; _ids uuid[]; _n int; _have int; _from jsonb;
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  -- The lock makes two admins adding at once take turns, so the seat limit holds.
  select * into _b from public.batches where id = _batch_id for update;
  if _b.id is null then raise exception 'batch not found' using errcode = 'P0002'; end if;
  select coalesce(array_agg(distinct x), '{}') into _ids from unnest(_user_ids) x
   where x is not null and not public.is_batch_member(_batch_id, x);
  _n := cardinality(_ids);
  if _n = 0 then raise exception 'pick at least one student' using errcode = '22023'; end if;
  if _n > 500 then raise exception 'at most 500 students at a time' using errcode = '22023'; end if;
  if (select count(*) from public.enrollments e where e.course_id = _b.course_id and e.user_id = any (_ids)) <> _n then
    raise exception 'only students enrolled in this course can join its batches' using errcode = '22023';
  end if;
  select count(*)::int into _have from public.batch_members where batch_id = _batch_id;
  if _have + _n > _b.seats then
    raise exception 'this batch has % of % seats free', greatest(0, _b.seats - _have), _b.seats using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'batch_id', m.batch_id)) into _from
    from public.batch_members m where m.course_id = _b.course_id and m.user_id = any (_ids);
  insert into public.batch_members (batch_id, course_id, user_id, added_by)
  select _batch_id, _b.course_id, x, auth.uid() from unnest(_ids) x
  on conflict (user_id, course_id) do update
    set batch_id = excluded.batch_id, added_by = excluded.added_by, added_at = now();
  perform public.write_audit('batch.students_added', 'batch', _batch_id::text,
    case when _from is null then null else jsonb_build_object('moved_from', _from) end,
    jsonb_build_object('user_ids', to_jsonb(_ids)));
  return _n;
end$$;

-- Takes a student out of the batch. They keep the course and their progress.
create or replace function public.admin_batch_remove(_batch_id uuid, _user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.batch_members where batch_id = _batch_id and user_id = _user_id;
  if not found then raise exception 'that student is not in this batch' using errcode = '22023'; end if;
  perform public.write_audit('batch.student_removed', 'batch', _batch_id::text, jsonb_build_object('user_id', _user_id), null);
end$$;

-- Deletes a batch. Its students keep the course. A batch with classes stays until they are deleted.
create or replace function public.admin_batch_delete(_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _old public.batches; _n int;
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into _old from public.batches where id = _id for update;
  if _old.id is null then raise exception 'batch not found' using errcode = 'P0002'; end if;
  select count(*)::int into _n from public.live_sessions where batch_id = _id;
  if _n > 0 then
    raise exception 'this batch still has % live %; delete those first', _n, case when _n = 1 then 'class' else 'classes' end
      using errcode = '22023';
  end if;
  select count(*)::int into _n from public.batch_members where batch_id = _id;
  delete from public.batches where id = _id;
  perform public.write_audit('batch.deleted', 'batch', _id::text, to_jsonb(_old) || jsonb_build_object('students', _n), null);
end$$;

-- ---------------------------------------------------------------------------
-- 6. Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  public.is_batch_member(uuid, uuid), public.can_run_batch(uuid, uuid), public.can_teach_class(uuid, uuid),
  public.can_list_class(uuid), public.batch_card(uuid), public.staff_batches(), public.staff_batch(uuid),
  public.my_batch(uuid), public.admin_batch_options(), public.admin_batch_candidates(uuid),
  public.admin_batch_save(uuid, uuid, text, date, date, text, int, uuid),
  public.admin_batch_add(uuid, uuid[]), public.admin_batch_remove(uuid, uuid), public.admin_batch_delete(uuid)
  from public, anon, authenticated;
grant execute on function
  public.can_run_batch(uuid, uuid), public.can_teach_class(uuid, uuid), public.can_list_class(uuid),
  public.staff_batches(), public.staff_batch(uuid), public.my_batch(uuid),
  public.admin_batch_options(), public.admin_batch_candidates(uuid),
  public.admin_batch_save(uuid, uuid, text, date, date, text, int, uuid),
  public.admin_batch_add(uuid, uuid[]), public.admin_batch_remove(uuid, uuid), public.admin_batch_delete(uuid)
  to authenticated;

commit;
