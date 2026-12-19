-- =============================================================================
-- Phase 5: course scoring and certificates.
-- Builds on 20261218000500. Idempotent: safe to re-run.
--
-- Model
--   * course_grading holds each course's rules: weights for quizzes, assignments
--     and exams (sum 100), the overall pass mark, and whether every lesson must
--     be finished and every published exam passed. A course without a row uses
--     the defaults below.
--   * compute_course_score() is the single place a learner's score is worked out.
--     Components with nothing to grade are left out and the remaining weights are
--     rescaled. A course with nothing graded at all scores 100 on completion.
--   * A learner claims a certificate once they meet the rules. The certificate
--     keeps a snapshot of their name, the course title and the score, and gets a
--     random public code (AIA-XXXX-XXXX-XXXX) that anyone can verify.
--   * certificates has no client privileges; reads and writes go through RPCs.
--     Only admins can revoke or restore one.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.course_grading (
  course_id             uuid primary key references public.courses(id) on delete cascade,
  weight_quizzes        int not null default 20 check (weight_quizzes between 0 and 100),
  weight_assignments    int not null default 30 check (weight_assignments between 0 and 100),
  weight_exams          int not null default 50 check (weight_exams between 0 and 100),
  pass_pct              int not null default 60 check (pass_pct between 0 and 100),
  require_all_lessons   boolean not null default true,
  require_exams_passed  boolean not null default true,
  certificates_enabled  boolean not null default true,
  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.profiles(id) on delete set null,
  check (weight_quizzes + weight_assignments + weight_exams = 100)
);
create index if not exists course_grading_updated_by_idx on public.course_grading (updated_by);

create table if not exists public.certificates (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique check (code ~ '^AIA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  course_id       uuid not null references public.courses(id) on delete cascade,
  recipient_name  text not null check (char_length(recipient_name) between 1 and 120),
  course_title    text not null check (char_length(course_title) between 1 and 160),
  instructor_name text check (char_length(instructor_name) <= 120),
  score_pct       int not null check (score_pct between 0 and 100),
  issued_at       timestamptz not null default now(),
  revoked_at      timestamptz,
  revoked_reason  text check (char_length(revoked_reason) <= 500),
  revoked_by      uuid references public.profiles(id) on delete set null,
  unique (user_id, course_id),
  check ((revoked_at is null) = (revoked_reason is null))
);
create index if not exists certificates_course_idx on public.certificates (course_id);
create index if not exists certificates_revoked_by_idx on public.certificates (revoked_by);

-- ---------------------------------------------------------------------------
-- 2. Internal helpers (not callable by API roles)
-- ---------------------------------------------------------------------------

-- 12 characters from a 32-letter alphabet without 0/O/1/I: about 60 random bits.
create or replace function public.new_certificate_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  _alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  _b bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  _idx int[] := array[0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13];  -- skip the uuid version byte (6) and variant byte (8)
  _s text := '';
  _i int;
begin
  foreach _i in array _idx loop
    _s := _s || substr(_alpha, (get_byte(_b, _i) % 32) + 1, 1);
  end loop;
  return 'AIA-' || substr(_s, 1, 4) || '-' || substr(_s, 5, 4) || '-' || substr(_s, 9, 4);
end$$;

-- One learner's standing in one course. Read-only; callers check who may see it.
create or replace function public.compute_course_score(_course_id uuid, _uid uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _g public.course_grading;
  _published boolean; _enrolled boolean;
  _l_total int; _l_done int;
  _q_n int; _q_pct numeric;
  _a_n int; _a_max int; _a_pts int; _a_pct numeric;
  _e_n int; _e_pct numeric; _e_open int;
  _wsum int; _overall numeric; _overall_int int;
  _lessons_ok boolean; _exams_ok boolean; _reasons text[] := '{}';
begin
  select * into _g from public.course_grading where course_id = _course_id;
  if not found then
    _g.course_id := _course_id; _g.weight_quizzes := 20; _g.weight_assignments := 30; _g.weight_exams := 50;
    _g.pass_pct := 60; _g.require_all_lessons := true; _g.require_exams_passed := true; _g.certificates_enabled := true;
  end if;

  select c.status = 'published' into _published from public.courses c where c.id = _course_id;
  _enrolled := exists (select 1 from public.enrollments e where e.course_id = _course_id and e.user_id = _uid);

  select count(*)::int into _l_total from public.lessons l where l.course_id = _course_id;
  select count(*)::int into _l_done from public.lesson_progress lp
    join public.lessons l on l.id = lp.lesson_id
   where lp.user_id = _uid and l.course_id = _course_id and lp.completed_at is not null;

  -- Quizzes: best attempt per quiz lesson, averaged; untried quizzes count as 0.
  select count(*)::int, coalesce(avg(coalesce(s.best, 0)), 0) into _q_n, _q_pct
    from (select (select max(qa.score * 100.0 / nullif(qa.max_score, 0)) from public.quiz_attempts qa
                   where qa.user_id = _uid and qa.lesson_id = l.id) as best
            from public.lessons l where l.course_id = _course_id and l.kind = 'quiz') s;

  -- Assignments: graded points over all published assignments' points.
  select count(*)::int, coalesce(sum(a.max_points), 0)::int,
         coalesce(sum(case when s.status = 'graded' then least(s.points, a.max_points) else 0 end), 0)::int
    into _a_n, _a_max, _a_pts
    from public.assignments a
    left join public.assignment_submissions s on s.assignment_id = a.id and s.user_id = _uid
   where a.course_id = _course_id and a.status = 'published';
  _a_pct := case when _a_max > 0 then _a_pts * 100.0 / _a_max else 0 end;

  -- Exams: best finished attempt per published exam, averaged; count exams not yet passed.
  select count(*)::int, coalesce(avg(coalesce(s.best, 0)), 0), (count(*) filter (where not s.passed))::int
    into _e_n, _e_pct, _e_open
    from (select (select max(at.score * 100.0 / nullif(at.max_score, 0)) from public.exam_attempts at
                   where at.exam_id = e.id and at.user_id = _uid and at.status <> 'in_progress') as best,
                 coalesce((select bool_or(at.passed) from public.exam_attempts at
                            where at.exam_id = e.id and at.user_id = _uid), false) as passed
            from public.exams e where e.course_id = _course_id and e.status = 'published') s;

  _wsum := (case when _q_n > 0 then _g.weight_quizzes else 0 end)
         + (case when _a_n > 0 then _g.weight_assignments else 0 end)
         + (case when _e_n > 0 then _g.weight_exams else 0 end);
  _overall := case when _wsum = 0 then 100
                   else ((case when _q_n > 0 then _g.weight_quizzes * _q_pct else 0 end)
                       + (case when _a_n > 0 then _g.weight_assignments * _a_pct else 0 end)
                       + (case when _e_n > 0 then _g.weight_exams * _e_pct else 0 end)) / _wsum end;
  _overall_int := least(100, greatest(0, floor(_overall)::int));  -- never round up into a pass

  _lessons_ok := not _g.require_all_lessons or (_l_total > 0 and _l_done >= _l_total);
  _exams_ok := not _g.require_exams_passed or _e_open = 0;

  if not coalesce(_published, false) then _reasons := _reasons || 'The course is not published'::text; end if;
  if not _enrolled then _reasons := _reasons || 'Enroll in the course'::text; end if;
  if not _g.certificates_enabled then _reasons := _reasons || 'Certificates are turned off for this course'::text; end if;
  if not _lessons_ok then _reasons := _reasons || format('Finish every lesson (%s of %s done)', _l_done, _l_total); end if;
  if not _exams_ok then _reasons := _reasons || format('Pass every exam (%s not passed yet)', _e_open); end if;
  if _overall_int < _g.pass_pct then _reasons := _reasons || format('Reach %s%% overall (now %s%%)', _g.pass_pct, _overall_int); end if;

  return jsonb_build_object(
    'course_id', _course_id,
    'weights', jsonb_build_object('quizzes', _g.weight_quizzes, 'assignments', _g.weight_assignments, 'exams', _g.weight_exams),
    'pass_pct', _g.pass_pct,
    'require_all_lessons', _g.require_all_lessons,
    'require_exams_passed', _g.require_exams_passed,
    'certificates_enabled', _g.certificates_enabled,
    'lessons_done', _l_done, 'lessons_total', _l_total,
    'quizzes', jsonb_build_object('count', _q_n, 'pct', case when _q_n > 0 then floor(_q_pct)::int end),
    'assignments', jsonb_build_object('count', _a_n, 'pct', case when _a_n > 0 then floor(_a_pct)::int end,
                                      'points', _a_pts, 'max_points', _a_max),
    'exams', jsonb_build_object('count', _e_n, 'pct', case when _e_n > 0 then floor(_e_pct)::int end, 'not_passed', _e_open),
    'graded', _wsum > 0,
    'overall_pct', _overall_int,
    'eligible', cardinality(_reasons) = 0,
    'reasons', to_jsonb(_reasons));
end$$;

-- ---------------------------------------------------------------------------
-- 3. Learner RPCs
-- ---------------------------------------------------------------------------

-- The caller's own score and certificate for a course they are enrolled in.
create or replace function public.my_course_score(_course_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _c public.certificates;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if not public.is_enrolled(_course_id, _uid) then raise exception 'enroll to see your score' using errcode = '42501'; end if;
  select * into _c from public.certificates where course_id = _course_id and user_id = _uid;
  return public.compute_course_score(_course_id, _uid) || jsonb_build_object(
    'certificate', case when _c.id is null then null
                        else jsonb_build_object('code', _c.code, 'issued_at', _c.issued_at, 'score_pct', _c.score_pct,
                                                'revoked', _c.revoked_at is not null) end);
end$$;

-- Issue the caller's certificate once they meet the course's rules. Idempotent.
create or replace function public.claim_certificate(_course_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _c public.certificates; _s jsonb; _name text; _course public.courses; _code text; _try int := 0;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cert:' || _course_id::text || ':' || _uid::text, 0));

  select * into _c from public.certificates where course_id = _course_id and user_id = _uid;
  if _c.id is not null then
    if _c.revoked_at is not null then
      raise exception 'this certificate was revoked; contact support' using errcode = '42501';
    end if;
    return jsonb_build_object('code', _c.code, 'issued', false);
  end if;

  _s := public.compute_course_score(_course_id, _uid);
  if not (_s->>'eligible')::boolean then
    raise exception 'not eligible yet: %', lower(_s->'reasons'->>0) using errcode = '22023';
  end if;

  select nullif(btrim(full_name), '') into _name from public.profiles where id = _uid;
  if _name is null then raise exception 'add your full name to your profile first' using errcode = '22023'; end if;
  select * into _course from public.courses where id = _course_id;

  loop
    _try := _try + 1;
    _code := public.new_certificate_code();
    begin
      insert into public.certificates (code, user_id, course_id, recipient_name, course_title, instructor_name, score_pct)
        values (_code, _uid, _course_id, _name, _course.title, _course.instructor_name, (_s->>'overall_pct')::int);
      exit;
    exception when unique_violation then
      if _try >= 5 then raise; end if;  -- code collision: try a new code
    end;
  end loop;

  perform public.write_audit('certificate.issued', 'certificate', _code, null,
                             jsonb_build_object('course_id', _course_id, 'score_pct', (_s->>'overall_pct')::int));
  return jsonb_build_object('code', _code, 'issued', true);
end$$;

-- The caller's certificates, newest first.
create or replace function public.my_certificates()
returns table (code text, course_id uuid, course_slug text, course_title text, recipient_name text, score_pct int,
               issued_at timestamptz, revoked boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  return query
    select c.code, c.course_id, co.slug, c.course_title, c.recipient_name, c.score_pct, c.issued_at, c.revoked_at is not null
      from public.certificates c left join public.courses co on co.id = c.course_id
     where c.user_id = auth.uid()
     order by c.issued_at desc;
end$$;

-- Public check of a certificate code. Callable signed out. Returns null when unknown.
create or replace function public.verify_certificate(_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _c public.certificates; _slug text; _norm text := upper(btrim(coalesce(_code, '')));
begin
  if _norm !~ '^AIA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$' then return null; end if;
  select * into _c from public.certificates where code = _norm;
  if _c.id is null then return null; end if;
  select slug into _slug from public.courses where id = _c.course_id and status = 'published';
  return jsonb_build_object(
    'code', _c.code, 'recipient_name', _c.recipient_name, 'course_title', _c.course_title, 'course_slug', _slug,
    'instructor_name', _c.instructor_name, 'score_pct', _c.score_pct, 'issued_at', _c.issued_at,
    'revoked', _c.revoked_at is not null, 'revoked_at', _c.revoked_at);
end$$;

-- ---------------------------------------------------------------------------
-- 4. Editor and admin RPCs
-- ---------------------------------------------------------------------------

create or replace function public.staff_save_grading(
  _course_id uuid, _weight_quizzes int, _weight_assignments int, _weight_exams int, _pass_pct int,
  _require_all_lessons boolean, _require_exams_passed boolean, _certificates_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare _before jsonb;
begin
  if not public.can_edit_course(_course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(_weight_quizzes, -1) < 0 or coalesce(_weight_assignments, -1) < 0 or coalesce(_weight_exams, -1) < 0
     or _weight_quizzes + _weight_assignments + _weight_exams <> 100 then
    raise exception 'weights must add up to 100' using errcode = '22023';
  end if;
  if _pass_pct is null or _pass_pct not between 0 and 100 then
    raise exception 'pass mark must be between 0 and 100' using errcode = '22023';
  end if;
  select to_jsonb(g) - 'updated_at' - 'updated_by' into _before from public.course_grading g where course_id = _course_id;
  insert into public.course_grading as g (course_id, weight_quizzes, weight_assignments, weight_exams, pass_pct,
                                          require_all_lessons, require_exams_passed, certificates_enabled, updated_by)
    values (_course_id, _weight_quizzes, _weight_assignments, _weight_exams, _pass_pct,
            coalesce(_require_all_lessons, true), coalesce(_require_exams_passed, true), coalesce(_certificates_enabled, true), auth.uid())
  on conflict (course_id) do update set
    weight_quizzes = excluded.weight_quizzes, weight_assignments = excluded.weight_assignments,
    weight_exams = excluded.weight_exams, pass_pct = excluded.pass_pct,
    require_all_lessons = excluded.require_all_lessons, require_exams_passed = excluded.require_exams_passed,
    certificates_enabled = excluded.certificates_enabled, updated_at = now(), updated_by = auth.uid();
  perform public.write_audit('course.grading_saved', 'course', _course_id::text, _before,
    jsonb_build_object('weights', jsonb_build_array(_weight_quizzes, _weight_assignments, _weight_exams), 'pass_pct', _pass_pct));
end$$;

-- Every enrolled learner's score in a course, for its editors.
create or replace function public.staff_course_scores(_course_id uuid)
returns table (user_id uuid, full_name text, email text, lessons_done int, lessons_total int,
               quiz_pct int, assignment_pct int, exam_pct int, overall_pct int, eligible boolean,
               certificate_id uuid, certificate_code text, certificate_revoked boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_edit_course(_course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
    select e.user_id, p.full_name, p.email::text,
           (s->>'lessons_done')::int, (s->>'lessons_total')::int,
           (s->'quizzes'->>'pct')::int, (s->'assignments'->>'pct')::int, (s->'exams'->>'pct')::int,
           (s->>'overall_pct')::int, (s->>'eligible')::boolean,
           c.id, c.code, c.revoked_at is not null
      from public.enrollments e
      join public.profiles p on p.id = e.user_id
      cross join lateral public.compute_course_score(_course_id, e.user_id) as sc(s)
      left join public.certificates c on c.course_id = _course_id and c.user_id = e.user_id
     where e.course_id = _course_id
     order by (s->>'overall_pct')::int desc, p.full_name nulls last, p.email;
end$$;

-- Admins only: revoke (with a reason) or restore a certificate.
create or replace function public.admin_set_certificate_revoked(_certificate_id uuid, _revoked boolean, _reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare _c public.certificates; _why text := nullif(btrim(coalesce(_reason, '')), '');
begin
  if not public.has_role('admin', auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into _c from public.certificates where id = _certificate_id for update;
  if _c.id is null then raise exception 'certificate not found' using errcode = 'P0002'; end if;
  if _revoked then
    if _why is null then raise exception 'give a reason for revoking' using errcode = '22023'; end if;
    if char_length(_why) > 500 then raise exception 'reason is too long' using errcode = '22023'; end if;
    update public.certificates set revoked_at = coalesce(revoked_at, now()), revoked_reason = _why, revoked_by = auth.uid()
     where id = _certificate_id;
  else
    update public.certificates set revoked_at = null, revoked_reason = null, revoked_by = null where id = _certificate_id;
  end if;
  perform public.write_audit(case when _revoked then 'certificate.revoked' else 'certificate.restored' end,
                             'certificate', _c.code,
                             jsonb_build_object('revoked', _c.revoked_at is not null),
                             jsonb_build_object('revoked', _revoked, 'reason', _why));
end$$;

-- ---------------------------------------------------------------------------
-- 5. Privileges
-- ---------------------------------------------------------------------------
revoke all on public.course_grading, public.certificates from anon, authenticated;
grant select on public.course_grading to authenticated;  -- RLS: editors and enrolled learners

revoke execute on function
  public.new_certificate_code(), public.compute_course_score(uuid, uuid),
  public.my_course_score(uuid), public.claim_certificate(uuid), public.my_certificates(), public.verify_certificate(text),
  public.staff_save_grading(uuid, int, int, int, int, boolean, boolean, boolean), public.staff_course_scores(uuid),
  public.admin_set_certificate_revoked(uuid, boolean, text)
  from public, anon;
revoke execute on function public.new_certificate_code(), public.compute_course_score(uuid, uuid) from authenticated;
grant execute on function
  public.my_course_score(uuid), public.claim_certificate(uuid), public.my_certificates(), public.verify_certificate(text),
  public.staff_save_grading(uuid, int, int, int, int, boolean, boolean, boolean), public.staff_course_scores(uuid),
  public.admin_set_certificate_revoked(uuid, boolean, text)
  to authenticated;
grant execute on function public.verify_certificate(text) to anon;

-- ---------------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------------
alter table public.course_grading enable row level security;
alter table public.certificates   enable row level security;  -- no policies: RPC access only

drop policy if exists course_grading_read on public.course_grading;
create policy course_grading_read on public.course_grading for select to authenticated
  using (public.can_edit_course(course_id) or public.is_enrolled(course_id));

commit;
