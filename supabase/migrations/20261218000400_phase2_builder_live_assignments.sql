-- =============================================================================
-- Phase 2 (v2): course builder, live sessions, assignments, instructor progress.
-- Builds on 20261218000300_phase2_lms. Idempotent: safe to re-run.
--
-- Access model
--   * "Course editor" = admin, or an instructor whose courses.instructor_id is them.
--     Instructors create their own courses (owner forced by trigger) and can only
--     touch their own. Admins can touch everything.
--   * Catalog writes go straight through PostgREST under RLS (editor-only), except:
--       - status/published_at: only via staff_set_course_status() (audited)
--       - quiz questions: only via staff_save_quiz() (validates the answer key)
--       - reordering: staff_reorder_modules() / staff_reorder_lessons()
--   * Structural deletes (modules, lessons, courses) only while the course is not
--     published, so learners never lose progress silently. Courses with enrollments
--     can't be deleted at all (archive instead).
--   * Live sessions: schedule metadata is public with the course; the join link and
--     recording are returned only by live_session_links() to enrolled learners
--     (join: 15 min before start until the end) and editors.
--   * Assignments: visible to enrolled learners once published; submissions are
--     written only by submit_assignment() and graded only by grade_submission().
--
-- Also: Phase 1 advisor fixes (trigger functions not executable by clients,
-- index on user_roles.granted_by) and indexes for new/old foreign keys.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 0. Phase 1 / Phase 2.1 advisor fixes
-- ---------------------------------------------------------------------------
revoke execute on function public.handle_new_user(), public.handle_user_email_change(),
  public.audit_profile_update(), public.lessons_check_course()
  from public, anon, authenticated;

create index if not exists user_roles_granted_by_idx on public.user_roles (granted_by);
create index if not exists courses_instructor_idx on public.courses (instructor_id);
create index if not exists lesson_progress_lesson_idx on public.lesson_progress (lesson_id);
create index if not exists lesson_progress_course_idx on public.lesson_progress (course_id);
create index if not exists quiz_attempts_lesson_idx on public.quiz_attempts (lesson_id);
create index if not exists lessons_module_idx on public.lessons (module_id);

-- ---------------------------------------------------------------------------
-- 1. Ownership helpers
-- ---------------------------------------------------------------------------
create or replace function public.can_edit_course(_course_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role('admin', _uid)
      or (public.has_role('instructor', _uid)
          and exists (select 1 from public.courses c where c.id = _course_id and c.instructor_id = _uid));
$$;

-- Editor AND the course is not live: structure may change without orphaning learner progress.
create or replace function public.can_restructure_course(_course_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_edit_course(_course_id, _uid)
     and exists (select 1 from public.courses c where c.id = _course_id and c.status <> 'published');
$$;

create or replace function public.can_edit_lesson(_lesson_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.lessons l where l.id = _lesson_id and public.can_edit_course(l.course_id, _uid));
$$;

create or replace function public.course_has_enrollments(_course_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.enrollments e where e.course_id = _course_id);
$$;

-- ---------------------------------------------------------------------------
-- 2. Builder triggers
-- ---------------------------------------------------------------------------
-- Non-admin creators own what they create and always start as draft.
create or replace function public.courses_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null then return new; end if;              -- service role / migrations / seed
  if tg_op = 'INSERT' then
    if not public.has_role('admin', _uid) then new.instructor_id := _uid; end if;
    new.status := 'draft';
    new.published_at := null;
  else
    if not public.has_role('admin', _uid) then new.instructor_id := old.instructor_id; end if;
    -- status changes only through staff_set_course_status (which sets this flag)
    if (new.status is distinct from old.status or new.published_at is distinct from old.published_at)
       and coalesce(current_setting('app.course_status_rpc', true), '') <> 'on' then
      raise exception 'use staff_set_course_status to change status' using errcode = '42501';
    end if;
  end if;
  return new;
end$$;
drop trigger if exists courses_before_write on public.courses;
create trigger courses_before_write before insert or update on public.courses
  for each row execute function public.courses_before_write();

-- Append to the end when position is omitted.
create or replace function public.course_modules_default_position()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.position is null then
    select coalesce(max(position), 0) + 1 into new.position from public.course_modules where course_id = new.course_id;
  end if;
  return new;
end$$;
drop trigger if exists course_modules_default_position on public.course_modules;
create trigger course_modules_default_position before insert on public.course_modules
  for each row execute function public.course_modules_default_position();

create or replace function public.lessons_default_position()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.position is null then
    select coalesce(max(position), 0) + 1 into new.position from public.lessons where module_id = new.module_id;
  end if;
  return new;
end$$;
drop trigger if exists lessons_default_position on public.lessons;
create trigger lessons_default_position before insert on public.lessons
  for each row execute function public.lessons_default_position();

-- ---------------------------------------------------------------------------
-- 3. Builder RPCs
-- ---------------------------------------------------------------------------
-- Replaces the staff_set_course_status from 000300: owner-scoped instead of any staff.
create or replace function public.staff_set_course_status(_course_id uuid, _status public.content_status)
returns void language plpgsql security definer set search_path = '' as $$
declare
  _old public.content_status;
begin
  if not public.can_edit_course(_course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  select status into _old from public.courses where id = _course_id for update;
  if _old is null then raise exception 'course not found' using errcode = 'P0002'; end if;
  if _old = _status then return; end if;
  if _status = 'published' and not exists (select 1 from public.lessons where course_id = _course_id) then
    raise exception 'add at least one lesson before publishing' using errcode = '23514';
  end if;
  perform set_config('app.course_status_rpc', 'on', true);
  update public.courses
     set status = _status,
         published_at = case when _status = 'published' then coalesce(published_at, now()) else published_at end
   where id = _course_id;
  perform set_config('app.course_status_rpc', 'off', true);
  perform public.write_audit('course.status_changed', 'course', _course_id::text,
                             jsonb_build_object('status', _old), jsonb_build_object('status', _status));
end$$;

create or replace function public.staff_reorder_modules(_course_id uuid, _module_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  _n int;
begin
  if not public.can_edit_course(_course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  select count(*) into _n from public.course_modules where course_id = _course_id;
  if _n <> coalesce(cardinality(_module_ids), 0)
     or _n <> (select count(distinct x) from unnest(_module_ids) x)
     or exists (select 1 from unnest(_module_ids) x
                where not exists (select 1 from public.course_modules m where m.id = x and m.course_id = _course_id)) then
    raise exception 'module list must contain every module of the course exactly once' using errcode = '22023';
  end if;
  set constraints all deferred;
  update public.course_modules m set position = o.ord
    from unnest(_module_ids) with ordinality o(id, ord) where m.id = o.id;
end$$;

create or replace function public.staff_reorder_lessons(_module_id uuid, _lesson_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  _course uuid; _n int;
begin
  select course_id into _course from public.course_modules where id = _module_id;
  if _course is null or not public.can_edit_course(_course, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  select count(*) into _n from public.lessons where module_id = _module_id;
  if _n <> coalesce(cardinality(_lesson_ids), 0)
     or _n <> (select count(distinct x) from unnest(_lesson_ids) x)
     or exists (select 1 from unnest(_lesson_ids) x
                where not exists (select 1 from public.lessons l where l.id = x and l.module_id = _module_id)) then
    raise exception 'lesson list must contain every lesson of the module exactly once' using errcode = '22023';
  end if;
  set constraints all deferred;
  update public.lessons l set position = o.ord
    from unnest(_lesson_ids) with ordinality o(id, ord) where l.id = o.id;
end$$;

-- Full quiz (with answer key) for the editor.
create or replace function public.staff_get_quiz(_lesson_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_edit_lesson(_lesson_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'multi', q.multi, 'options', q.options,
                                        'correct_option_ids', to_jsonb(q.correct_option_ids), 'explanation', q.explanation)
                     order by q.position)
      from public.quiz_questions q where q.lesson_id = _lesson_id), '[]'::jsonb);
end$$;

-- Replace a quiz's questions atomically.
-- _questions: [{prompt, multi, options:[{id,text}], correct_option_ids:[...], explanation}]
create or replace function public.staff_save_quiz(_lesson_id uuid, _questions jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  _q jsonb; _i int := 0; _opts jsonb; _ids text[]; _correct text[]; _multi boolean;
begin
  if not public.can_edit_lesson(_lesson_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.lessons where id = _lesson_id and kind = 'quiz') then
    raise exception 'not a quiz lesson' using errcode = '22023';
  end if;
  if _questions is null or jsonb_typeof(_questions) <> 'array' or jsonb_array_length(_questions) > 50 then
    raise exception 'questions must be an array of at most 50' using errcode = '22023';
  end if;
  delete from public.quiz_questions where lesson_id = _lesson_id;
  for _q in select value from jsonb_array_elements(_questions) loop
    _i := _i + 1;
    _opts := _q->'options';
    if jsonb_typeof(_opts) <> 'array' or jsonb_array_length(_opts) not between 2 and 8 then
      raise exception 'question %: 2 to 8 options', _i using errcode = '22023';
    end if;
    select array_agg(o->>'id') into _ids from jsonb_array_elements(_opts) o;
    if exists (select 1 from jsonb_array_elements(_opts) o
               where coalesce(o->>'id', '') !~ '^[a-z0-9]{1,8}$' or char_length(coalesce(o->>'text', '')) not between 1 and 500)
       or cardinality(_ids) <> (select count(distinct x) from unnest(_ids) x) then
      raise exception 'question %: each option needs a unique short id and text', _i using errcode = '22023';
    end if;
    select coalesce(array_agg(distinct x), '{}') into _correct
      from jsonb_array_elements_text(case when jsonb_typeof(_q->'correct_option_ids') = 'array' then _q->'correct_option_ids' else '[]' end) x;
    _multi := coalesce((_q->>'multi')::boolean, false);
    if cardinality(_correct) = 0 or not (_correct <@ _ids) or (not _multi and cardinality(_correct) <> 1) then
      raise exception 'question %: mark the correct option(s)', _i using errcode = '22023';
    end if;
    insert into public.quiz_questions (lesson_id, position, prompt, multi, options, correct_option_ids, explanation)
      values (_lesson_id, _i, _q->>'prompt', _multi,
              (select jsonb_agg(jsonb_build_object('id', o->>'id', 'text', o->>'text')) from jsonb_array_elements(_opts) o),
              _correct, nullif(_q->>'explanation', ''));
  end loop;
  perform public.write_audit('quiz.saved', 'lesson', _lesson_id::text, null, jsonb_build_object('questions', _i));
  return _i;
end$$;

-- ---------------------------------------------------------------------------
-- 4. Live sessions
-- ---------------------------------------------------------------------------
create table if not exists public.live_sessions (
  id                uuid primary key default gen_random_uuid(),
  course_id         uuid not null references public.courses(id) on delete cascade,
  title             text not null check (char_length(title) between 3 and 160),
  description       text check (char_length(description) <= 2000),
  starts_at         timestamptz not null,
  duration_minutes  int not null default 60 check (duration_minutes between 5 and 600),
  provider          text not null default 'google_meet'
                      check (provider in ('google_meet', 'zoom', 'youtube_live', 'jitsi', 'other')),
  join_url          text not null check (join_url ~ '^https://[^[:space:]]+$' and char_length(join_url) <= 500),
  recording_url     text check (recording_url ~ '^https://[^[:space:]]+$' and char_length(recording_url) <= 500),
  status            text not null default 'scheduled' check (status in ('scheduled', 'cancelled')),
  created_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists live_sessions_course_starts_idx on public.live_sessions (course_id, starts_at);
create index if not exists live_sessions_created_by_idx on public.live_sessions (created_by);

drop trigger if exists live_sessions_touch on public.live_sessions;
create trigger live_sessions_touch before update on public.live_sessions
  for each row execute function public.touch_updated_at();

create or replace function public.set_created_by()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then new.created_by := auth.uid(); end if;
  return new;
end$$;
drop trigger if exists live_sessions_created_by on public.live_sessions;
create trigger live_sessions_created_by before insert on public.live_sessions
  for each row execute function public.set_created_by();

-- Join link (in window) and recording for enrolled learners; both always for editors.
create or replace function public.live_session_links(_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _s public.live_sessions; _editor boolean; _open boolean;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _s from public.live_sessions where id = _session_id;
  if _s.id is null then raise exception 'session not found' using errcode = 'P0002'; end if;
  _editor := public.can_edit_course(_s.course_id, _uid);
  if not _editor and not (public.is_enrolled(_s.course_id, _uid)
       and exists (select 1 from public.courses c where c.id = _s.course_id and c.status = 'published')) then
    raise exception 'enroll to join live sessions' using errcode = '42501';
  end if;
  _open := _s.status = 'scheduled'
       and now() between _s.starts_at - interval '15 minutes' and _s.starts_at + make_interval(mins => _s.duration_minutes);
  return jsonb_build_object(
    'join_url', case when _editor or _open then _s.join_url end,
    'join_opens_at', _s.starts_at - interval '15 minutes',
    'recording_url', _s.recording_url);
end$$;

-- ---------------------------------------------------------------------------
-- 5. Assignments
-- ---------------------------------------------------------------------------
create table if not exists public.assignments (
  id               uuid primary key default gen_random_uuid(),
  course_id        uuid not null references public.courses(id) on delete cascade,
  lesson_id        uuid references public.lessons(id) on delete set null,
  title            text not null check (char_length(title) between 3 and 160),
  instructions_md  text check (char_length(instructions_md) <= 20000),
  due_at           timestamptz,
  max_points       int not null default 100 check (max_points between 1 and 1000),
  submission_kind  text not null default 'text_or_link' check (submission_kind in ('text', 'link', 'text_or_link')),
  status           public.content_status not null default 'draft',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists assignments_course_idx on public.assignments (course_id);
create index if not exists assignments_lesson_idx on public.assignments (lesson_id);

drop trigger if exists assignments_touch on public.assignments;
create trigger assignments_touch before update on public.assignments
  for each row execute function public.touch_updated_at();

-- assignment.lesson_id must belong to the same course.
create or replace function public.assignments_check_lesson()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.lesson_id is not null
     and not exists (select 1 from public.lessons l where l.id = new.lesson_id and l.course_id = new.course_id) then
    raise exception 'assignment lesson must belong to the same course' using errcode = '23514';
  end if;
  return new;
end$$;
drop trigger if exists assignments_check_lesson on public.assignments;
create trigger assignments_check_lesson before insert or update of lesson_id, course_id on public.assignments
  for each row execute function public.assignments_check_lesson();

create table if not exists public.assignment_submissions (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null references public.assignments(id) on delete cascade,
  course_id      uuid not null references public.courses(id) on delete cascade,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  body_text      text check (char_length(body_text) <= 20000),
  link_url       text check (link_url ~ '^https://[^[:space:]]+$' and char_length(link_url) <= 500),
  status         text not null default 'submitted' check (status in ('submitted', 'graded', 'returned')),
  revision       int not null default 1,
  is_late        boolean not null default false,
  submitted_at   timestamptz not null default now(),
  points         int check (points >= 0),
  feedback       text check (char_length(feedback) <= 5000),
  graded_by      uuid references public.profiles(id) on delete set null,
  graded_at      timestamptz,
  unique (assignment_id, user_id),
  check (body_text is not null or link_url is not null)
);
create index if not exists assignment_submissions_course_idx on public.assignment_submissions (course_id, status);
create index if not exists assignment_submissions_user_idx on public.assignment_submissions (user_id);
create index if not exists assignment_submissions_graded_by_idx on public.assignment_submissions (graded_by);

-- Learner submit / resubmit. Idempotent per (assignment, user); locked once graded.
create or replace function public.submit_assignment(_assignment_id uuid, _body_text text, _link_url text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _a public.assignments; _cur public.assignment_submissions; _late boolean; _out public.assignment_submissions;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _a from public.assignments where id = _assignment_id;
  if _a.id is null or _a.status <> 'published' then raise exception 'assignment not found' using errcode = 'P0002'; end if;
  if not public.is_enrolled(_a.course_id, _uid) then raise exception 'enroll to submit' using errcode = '42501'; end if;
  _body_text := nullif(btrim(_body_text), ''); _link_url := nullif(btrim(_link_url), '');
  if (_a.submission_kind = 'text' and _body_text is null)
     or (_a.submission_kind = 'link' and _link_url is null)
     or (_body_text is null and _link_url is null) then
    raise exception 'add your answer before submitting' using errcode = '22023';
  end if;
  _late := _a.due_at is not null and now() > _a.due_at;
  select * into _cur from public.assignment_submissions where assignment_id = _assignment_id and user_id = _uid for update;
  if _cur.id is null then
    insert into public.assignment_submissions (assignment_id, course_id, user_id, body_text, link_url, is_late)
      values (_assignment_id, _a.course_id, _uid, _body_text, _link_url, _late)
      on conflict (assignment_id, user_id) do nothing
      returning * into _out;
    if _out.id is null then raise exception 'submission changed, try again' using errcode = '40001'; end if;
  elsif _cur.status = 'graded' then
    raise exception 'already graded' using errcode = '42501';
  else
    update public.assignment_submissions
       set body_text = _body_text, link_url = _link_url, is_late = _late, submitted_at = now(),
           status = 'submitted', revision = revision + case when _cur.status = 'returned' then 1 else 0 end
     where id = _cur.id returning * into _out;
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
    values (_uid, 'assignment.submitted', 'assignment', _assignment_id::text, jsonb_build_object('revision', _out.revision, 'late', _late));
  return jsonb_build_object('submission_id', _out.id, 'status', _out.status, 'revision', _out.revision, 'is_late', _out.is_late);
end$$;

-- Editor grades, or returns for revision.
create or replace function public.grade_submission(_submission_id uuid, _points int, _feedback text, _return_for_revision boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _s public.assignment_submissions; _max int;
begin
  select * into _s from public.assignment_submissions where id = _submission_id for update;
  if _s.id is null then raise exception 'submission not found' using errcode = 'P0002'; end if;
  if not public.can_edit_course(_s.course_id, _uid) then raise exception 'forbidden' using errcode = '42501'; end if;
  select max_points into _max from public.assignments where id = _s.assignment_id;
  if not _return_for_revision and (_points is null or _points < 0 or _points > _max) then
    raise exception 'points must be between 0 and %', _max using errcode = '22023';
  end if;
  update public.assignment_submissions
     set status = case when _return_for_revision then 'returned' else 'graded' end,
         points = case when _return_for_revision then null else _points end,
         feedback = nullif(btrim(_feedback), ''), graded_by = _uid, graded_at = now()
   where id = _submission_id;
  perform public.write_audit(case when _return_for_revision then 'assignment.returned' else 'assignment.graded' end,
                             'assignment_submission', _submission_id::text,
                             jsonb_build_object('status', _s.status, 'points', _s.points),
                             jsonb_build_object('points', _points));
end$$;

-- ---------------------------------------------------------------------------
-- 6. Instructor progress view of learners
-- ---------------------------------------------------------------------------
create or replace function public.staff_course_roster(_course_id uuid)
returns table (user_id uuid, full_name text, email text, source public.enrollment_source, enrolled_at timestamptz,
               completed_at timestamptz, lessons_done int, lessons_total int, last_viewed_at timestamptz,
               quizzes_passed int, submissions_pending int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_edit_course(_course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
    select e.user_id, p.full_name, p.email::text, e.source, e.enrolled_at, e.completed_at,
           (select count(*)::int from public.lesson_progress lp where lp.user_id = e.user_id and lp.course_id = _course_id and lp.completed_at is not null),
           (select count(*)::int from public.lessons l where l.course_id = _course_id),
           (select max(lp.last_viewed_at) from public.lesson_progress lp where lp.user_id = e.user_id and lp.course_id = _course_id),
           (select count(distinct qa.lesson_id)::int from public.quiz_attempts qa join public.lessons l on l.id = qa.lesson_id
             where qa.user_id = e.user_id and l.course_id = _course_id and qa.passed),
           (select count(*)::int from public.assignment_submissions s where s.user_id = e.user_id and s.course_id = _course_id and s.status = 'submitted')
      from public.enrollments e join public.profiles p on p.id = e.user_id
     where e.course_id = _course_id
     order by e.enrolled_at desc;
end$$;

-- ---------------------------------------------------------------------------
-- 7. Privileges
-- ---------------------------------------------------------------------------
-- Catalog writes for editors (RLS decides which rows).
grant insert (id, slug, title, subtitle, description, level, accent, tags, outcomes, instructor_name, instructor_id, price_paise)
  on public.courses to authenticated;
grant update (slug, title, subtitle, description, level, accent, tags, outcomes, instructor_name, instructor_id, price_paise)
  on public.courses to authenticated;
grant delete on public.courses to authenticated;
grant insert, update, delete on public.course_modules, public.lessons, public.lesson_content to authenticated;

revoke all on public.live_sessions, public.assignments, public.assignment_submissions from anon, authenticated;
grant select (id, course_id, title, description, starts_at, duration_minutes, provider, status, created_by, created_at, updated_at)
  on public.live_sessions to anon, authenticated;
grant insert (id, course_id, title, description, starts_at, duration_minutes, provider, join_url, recording_url, status),
      update (title, description, starts_at, duration_minutes, provider, join_url, recording_url, status),
      delete
  on public.live_sessions to authenticated;
grant select, insert, update, delete on public.assignments to authenticated;
grant select on public.assignment_submissions to authenticated;

revoke execute on function
  public.can_edit_course(uuid, uuid), public.can_restructure_course(uuid, uuid), public.can_edit_lesson(uuid, uuid),
  public.course_has_enrollments(uuid), public.courses_before_write(), public.course_modules_default_position(),
  public.lessons_default_position(), public.set_created_by(), public.assignments_check_lesson(),
  public.staff_reorder_modules(uuid, uuid[]), public.staff_reorder_lessons(uuid, uuid[]),
  public.staff_get_quiz(uuid), public.staff_save_quiz(uuid, jsonb), public.live_session_links(uuid),
  public.submit_assignment(uuid, text, text), public.grade_submission(uuid, int, text, boolean),
  public.staff_course_roster(uuid)
  from public, anon;
revoke execute on function
  public.courses_before_write(), public.course_modules_default_position(), public.lessons_default_position(),
  public.set_created_by(), public.assignments_check_lesson()
  from authenticated;
grant execute on function
  public.can_edit_course(uuid, uuid), public.can_restructure_course(uuid, uuid), public.can_edit_lesson(uuid, uuid),
  public.course_has_enrollments(uuid),
  public.staff_reorder_modules(uuid, uuid[]), public.staff_reorder_lessons(uuid, uuid[]),
  public.staff_get_quiz(uuid), public.staff_save_quiz(uuid, jsonb), public.live_session_links(uuid),
  public.submit_assignment(uuid, text, text), public.grade_submission(uuid, int, text, boolean),
  public.staff_course_roster(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 8. RLS
-- ---------------------------------------------------------------------------
alter table public.live_sessions          enable row level security;
alter table public.assignments            enable row level security;
alter table public.assignment_submissions enable row level security;

-- courses
drop policy if exists courses_insert on public.courses;
create policy courses_insert on public.courses for insert to authenticated
  with check ((select public.has_role('admin'))
              or ((select public.has_role('instructor')) and instructor_id = (select auth.uid())));
drop policy if exists courses_update on public.courses;
create policy courses_update on public.courses for update to authenticated
  using (public.can_edit_course(id))
  with check ((select public.has_role('admin'))
              or ((select public.has_role('instructor')) and instructor_id = (select auth.uid())));
drop policy if exists courses_delete on public.courses;
create policy courses_delete on public.courses for delete to authenticated
  using (public.can_restructure_course(id) and not public.course_has_enrollments(id));

-- modules
drop policy if exists course_modules_insert on public.course_modules;
create policy course_modules_insert on public.course_modules for insert to authenticated
  with check (public.can_edit_course(course_id));
drop policy if exists course_modules_update on public.course_modules;
create policy course_modules_update on public.course_modules for update to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
drop policy if exists course_modules_delete on public.course_modules;
create policy course_modules_delete on public.course_modules for delete to authenticated
  using (public.can_restructure_course(course_id));

-- lessons
drop policy if exists lessons_insert on public.lessons;
create policy lessons_insert on public.lessons for insert to authenticated
  with check (public.can_edit_course(course_id));
drop policy if exists lessons_update on public.lessons;
create policy lessons_update on public.lessons for update to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
drop policy if exists lessons_delete on public.lessons;
create policy lessons_delete on public.lessons for delete to authenticated
  using (public.can_restructure_course(course_id));

-- lesson content
drop policy if exists lesson_content_write on public.lesson_content;
create policy lesson_content_write on public.lesson_content for insert to authenticated
  with check (public.can_edit_lesson(lesson_id));
drop policy if exists lesson_content_update on public.lesson_content;
create policy lesson_content_update on public.lesson_content for update to authenticated
  using (public.can_edit_lesson(lesson_id)) with check (public.can_edit_lesson(lesson_id));
drop policy if exists lesson_content_delete on public.lesson_content;
create policy lesson_content_delete on public.lesson_content for delete to authenticated
  using (public.can_edit_lesson(lesson_id));

-- live sessions: listed with the course (inherits courses RLS); links via RPC
drop policy if exists live_sessions_read on public.live_sessions;
create policy live_sessions_read on public.live_sessions for select to anon, authenticated
  using (exists (select 1 from public.courses c where c.id = course_id));
drop policy if exists live_sessions_insert on public.live_sessions;
create policy live_sessions_insert on public.live_sessions for insert to authenticated
  with check (public.can_edit_course(course_id));
drop policy if exists live_sessions_update on public.live_sessions;
create policy live_sessions_update on public.live_sessions for update to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
drop policy if exists live_sessions_delete on public.live_sessions;
create policy live_sessions_delete on public.live_sessions for delete to authenticated
  using (public.can_edit_course(course_id));

-- assignments
drop policy if exists assignments_read on public.assignments;
create policy assignments_read on public.assignments for select to authenticated
  using (public.can_edit_course(course_id)
         or (status = 'published' and public.is_enrolled(course_id)
             and exists (select 1 from public.courses c where c.id = course_id and c.status = 'published')));
drop policy if exists assignments_insert on public.assignments;
create policy assignments_insert on public.assignments for insert to authenticated
  with check (public.can_edit_course(course_id));
drop policy if exists assignments_update on public.assignments;
create policy assignments_update on public.assignments for update to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
drop policy if exists assignments_delete on public.assignments;
create policy assignments_delete on public.assignments for delete to authenticated
  using (public.can_edit_course(course_id)
         and not exists (select 1 from public.assignment_submissions s where s.assignment_id = assignments.id));

-- submissions: own, or editor of the course. Writes only via RPCs.
drop policy if exists assignment_submissions_read on public.assignment_submissions;
create policy assignment_submissions_read on public.assignment_submissions for select to authenticated
  using (user_id = (select auth.uid()) or public.can_edit_course(course_id));

commit;
