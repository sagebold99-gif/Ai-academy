-- =============================================================================
-- Agent team step R4, group W2: academics, instructor relations, admissions (docs/automation/r4-agents.md).
--
-- Five agents, built here and left switched OFF (nothing starts until the superadmin switches one on):
--
-- * Grading assistant   (grading-assistant, hub-private)  submitted assignments -> grading.draft -> grading.share
--                        Approving saves a suggestion the course's instructor sees next to the submission. The
--                        submission itself is never changed: the instructor still grades.
-- * Assessment designer (assessment-designer, hub-json)   published courses with no exam -> assessment.exam;
--                        published quiz lessons with no questions -> assessment.quiz; both -> assessment.save.
--                        Approving creates a DRAFT exam, or fills the empty quiz. Nothing is published.
-- * Curriculum reviewer (curriculum-reviewer, hub-long)   changed draft courses -> curriculum.review -> owner.report,
--                        and the review is kept in the course's memory (course:<id> / review).
-- * Instructor success  (instructor-success, hub-fast)    instructors' draft courses and new instructors ->
--                        instructor.check -> instructor.send. Approving emails the checklist to the instructor.
-- * Admissions advisor  (admissions-advisor, hub-private)  new sign-ups with no course -> admissions.suggest ->
--                        admissions.send. Approving emails 1-2 course suggestions (no prices) to the person.
--
-- Handlers have no database access: each scanner puts everything a handler needs into the task's input.
-- Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Agents: built, never switched on here. Bios are people's own words, so admissions uses the private route.
-- ---------------------------------------------------------------------------
update ops.agents
   set enabled = case when built then enabled else false end, built = true
 where key in ('grading-assistant', 'assessment-designer', 'curriculum-reviewer', 'instructor-success', 'admissions-advisor');
update ops.agents set route = 'hub-private' where key = 'admissions-advisor';
update ops.agents set job = 'Suggests one or two courses to a new sign-up from their headline and bio; every email waits for your approval.'
 where key = 'admissions-advisor';

-- ---------------------------------------------------------------------------
-- Grading suggestions (what the instructor sees once the superadmin approves one)
-- ---------------------------------------------------------------------------
create table if not exists ops.grading_suggestions (
  submission_id uuid primary key references public.assignment_submissions (id) on delete cascade,
  -- The submission's revision the suggestion was written for; a resubmission hides it.
  revision      integer not null check (revision >= 1),
  feedback      text not null check (char_length(feedback) between 10 and 5000),
  points        integer not null check (points >= 0),
  task_id       bigint references ops.tasks (id) on delete set null,
  approved_at   timestamptz not null default now()
);
alter table ops.grading_suggestions enable row level security;
revoke all on ops.grading_suggestions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Task types
-- ---------------------------------------------------------------------------
insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds, description) values
  ('grading.draft',     'instructor-relations', 'grading-assistant',   false, '{grading.share}',    '{}', '{}', 3, 600,
   'The Grading assistant drafts feedback and suggested points for a submitted assignment.'),
  ('assessment.exam',   'academics',            'assessment-designer', false, '{assessment.save}',  '{}', '{}', 3, 900,
   'The Assessment designer drafts a 20-question final exam for a published course that has none.'),
  ('assessment.quiz',   'academics',            'assessment-designer', false, '{assessment.save}',  '{}', '{}', 3, 600,
   'The Assessment designer drafts 5 questions for a published quiz lesson that has none.'),
  ('curriculum.review', 'academics',            'curriculum-reviewer', false, '{owner.report}',     '{course:@course}', '{course:@course}', 3, 900,
   'The Curriculum reviewer checks a changed draft course against the academy''s rubric.'),
  ('instructor.check',  'instructor-relations', 'instructor-success',  false, '{instructor.send}',  '{}', '{}', 3, 300,
   'Instructor success writes a readiness or onboarding checklist for an instructor.'),
  ('admissions.suggest','student-success',      'admissions-advisor',  false, '{admissions.send}',  '{}', '{}', 3, 300,
   'The Admissions advisor picks one or two courses for a new sign-up.')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      memory_read = excluded.memory_read, memory_write = excluded.memory_write, max_attempts = excluded.max_attempts,
      lease_seconds = excluded.lease_seconds, description = excluded.description;

insert into ops.task_types (key, department, agent, outward, handoffs, max_attempts, lease_seconds, description, effect) values
  ('grading.share',   'instructor-relations', null, true, '{}', 1, 600,
   'Suggested feedback and points for an instructor. Approving shows them next to the submission; the grade stays the instructor''s.',
   'effect_grading_share'),
  ('assessment.save', 'academics',            null, true, '{}', 1, 600,
   'Drafted exam or quiz questions. Approving saves a draft exam, or fills the empty quiz. Nothing is published.',
   'effect_assessment_save'),
  ('instructor.send', 'instructor-relations', null, true, '{}', 1, 600,
   'A checklist for an instructor. Approving emails it to them.',
   'effect_instructor_send'),
  ('admissions.send', 'student-success',      null, true, '{}', 1, 600,
   'Course suggestions for a new sign-up. Approving emails them (no prices).',
   'effect_admissions_send')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      max_attempts = excluded.max_attempts, lease_seconds = excluded.lease_seconds, description = excluded.description,
      effect = excluded.effect;
-- "Send back" with a note redrafts through the same agent (the note reaches its model).
update ops.task_types set revise_type = 'grading.draft' where key = 'grading.share';
update ops.task_types set revise_type = 'instructor.check' where key = 'instructor.send';
update ops.task_types set revise_type = 'admissions.suggest' where key = 'admissions.send';

-- ---------------------------------------------------------------------------
-- Helpers for the scanners
-- ---------------------------------------------------------------------------

-- Creates a task unless one with the key exists. Returns 1 when it made a new one.
create or replace function ops.acad_new_task(_type text, _input jsonb, _key text)
returns integer
language plpgsql security definer
set search_path = ''
as $$
begin
  if exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  perform ops.task_create(_type, _input, null, _key);
  return 1;
end$$;

-- When a course last changed: the course row, its lesson texts, or a new lesson.
create or replace function ops.acad_course_stamp(_course uuid)
returns timestamptz
language sql stable security definer
set search_path = ''
as $$
  select greatest(c.updated_at,
                  (select max(lc.updated_at) from public.lesson_content lc join public.lessons l on l.id = lc.lesson_id
                    where l.course_id = c.id),
                  (select max(l.created_at) from public.lessons l where l.course_id = c.id))
    from public.courses c where c.id = _course;
$$;

-- The facts of a course's outline (no lesson text), for the curriculum review and the readiness checklist.
-- Counts are exact; the listed modules and lessons are capped so the task input stays small.
create or replace function ops.acad_course_outline(_course uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with ls as (
    select l.id, l.module_id, l.title, l.kind::text as kind, l.duration_minutes,
           (select count(*)::int from public.quiz_questions q where q.lesson_id = l.id) as quiz_questions,
           coalesce((select char_length(btrim(coalesce(lc.body_md, ''))) > 0 or lc.video_ref is not null
                       from public.lesson_content lc where lc.lesson_id = l.id), false) as has_text,
           row_number() over (order by m.position, l.position) as rn
      from public.lessons l join public.course_modules m on m.id = l.module_id
     where l.course_id = _course
  ), lsx as (
    select ls.*, (ls.has_text or (ls.kind = 'quiz' and ls.quiz_questions > 0)) as has_content from ls
  )
  select jsonb_build_object(
    'level', c.level::text,
    'price_paise', c.price_paise,
    'description_length', char_length(btrim(coalesce(c.description, ''))),
    'outcomes', coalesce((select jsonb_agg(left(o, 200)) from unnest(c.outcomes[1:12]) o), '[]'::jsonb),
    'outcome_count', cardinality(c.outcomes),
    'exam_count', (select count(*)::int from public.exams e where e.course_id = c.id),
    'module_count', (select count(*)::int from public.course_modules m where m.course_id = c.id),
    'lesson_total', (select count(*)::int from lsx),
    'lessons_empty', (select count(*)::int from lsx where not lsx.has_content),
    'quizzes_with_questions', (select count(*)::int from lsx where lsx.kind = 'quiz' and lsx.quiz_questions > 0),
    'modules', coalesce((
      select jsonb_agg(jsonb_build_object(
               'title', left(m.title, 120),
               'lesson_count', (select count(*)::int from lsx where lsx.module_id = m.id),
               'lessons', coalesce((select jsonb_agg(jsonb_build_object('title', left(lsx.title, 120), 'kind', lsx.kind,
                                                                         'duration_minutes', lsx.duration_minutes,
                                                                         'has_content', lsx.has_content,
                                                                         'quiz_questions', lsx.quiz_questions) order by lsx.rn)
                                      from lsx where lsx.module_id = m.id and lsx.rn <= 80), '[]'::jsonb))
             order by m.position)
        from (select * from public.course_modules m0 where m0.course_id = c.id order by m0.position limit 20) m), '[]'::jsonb))
    from public.courses c where c.id = _course;
$$;

-- ISO text of a timestamp in UTC (stable, so the reviewer's memory compares exactly).
create or replace function ops.acad_iso(_at timestamptz)
returns text
language sql immutable
set search_path = ''
as $$
  select to_char(_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
$$;

-- ---------------------------------------------------------------------------
-- 1. Grading assistant
-- ---------------------------------------------------------------------------
-- Submissions waiting for a grade that have had no feedback on this revision (a first submission, or a resubmission
-- after "return for revision"). At most 50 new tasks a run.
create or replace function ops.scan_grading()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
  _n integer := 0;
begin
  for _r in
    select s.id, s.revision, s.course_id, c.instructor_id, ip.full_name as instructor_name, a.title, a.instructions_md,
           a.max_points, s.body_text, s.link_url, s.is_late
      from public.assignment_submissions s
      join public.assignments a on a.id = s.assignment_id
      join public.courses c on c.id = s.course_id
      left join public.profiles ip on ip.id = c.instructor_id
     where s.status = 'submitted'
       and (s.graded_at is null or s.submitted_at > s.graded_at)
       and not exists (select 1 from ops.tasks t where t.idem_key = 'grading:' || s.id || ':' || s.revision)
     order by s.submitted_at
     limit 50
  loop
    _n := _n + ops.acad_new_task('grading.draft', jsonb_build_object(
      'submission_id', _r.id, 'revision', _r.revision, 'course_id', _r.course_id,
      'instructor_id', _r.instructor_id, 'instructor_name', left(_r.instructor_name, 120),
      'assignment_title', left(_r.title, 160), 'instructions_md', left(coalesce(_r.instructions_md, ''), 4000),
      'max_points', _r.max_points, 'body_text', left(_r.body_text, 6000), 'link_url', _r.link_url,
      'is_late', _r.is_late), 'grading:' || _r.id || ':' || _r.revision);
  end loop;
  return _n;
end$$;

-- Approved: the suggestion is saved for the instructor (edited feedback arrives as _edited.draft). The submission
-- itself is not touched; the instructor grades.
create or replace function ops.effect_grading_share(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _s public.assignment_submissions;
  _max integer;
  _fb text;
  _pts integer;
begin
  select * into _t from ops.tasks where id = _task;
  select * into _s from public.assignment_submissions where id = (_t.input ->> 'submission_id')::uuid;
  if _s.id is null then
    raise exception 'The submission no longer exists. Reject this draft.' using errcode = 'P0002';
  end if;
  if _s.revision <> (_t.input ->> 'revision')::int or _s.status <> 'submitted' then
    raise exception 'The submission was graded or resubmitted since this draft. Reject it.' using errcode = '55000';
  end if;
  select max_points into _max from public.assignments where id = _s.assignment_id;
  _fb := btrim(coalesce(nullif(btrim(coalesce(_edited ->> 'draft', '')), ''), _t.input ->> 'draft', ''));
  if char_length(_fb) not between 10 and 5000 then
    raise exception 'The feedback must be 10 to 5,000 characters.' using errcode = '22023';
  end if;
  _pts := (_t.input ->> 'points')::int;
  if _pts is null or _pts < 0 or _pts > _max then
    raise exception 'The suggested points must be between 0 and %.', _max using errcode = '22023';
  end if;
  insert into ops.grading_suggestions (submission_id, revision, feedback, points, task_id, approved_at)
  values (_s.id, _s.revision, _fb, _pts, _task, now())
  on conflict (submission_id) do update
    set revision = excluded.revision, feedback = excluded.feedback, points = excluded.points,
        task_id = excluded.task_id, approved_at = excluded.approved_at;
  return jsonb_build_object('submission_id', _s.id, 'points', _pts,
                            'edited', _fb is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

-- The approved suggestion for a submission, for whoever may grade it (the course's instructor or an admin).
-- Empty when there is none for the submission's current revision.
create or replace function public.grading_suggestion(_submission uuid)
returns table (feedback text, points integer)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _s public.assignment_submissions;
begin
  select * into _s from public.assignment_submissions s where s.id = _submission;
  if _s.id is null then
    return;
  end if;
  if not public.can_edit_course(_s.course_id, auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select g.feedback, g.points from ops.grading_suggestions g
                where g.submission_id = _s.id and g.revision = _s.revision;
end$$;

-- ---------------------------------------------------------------------------
-- 2. Assessment designer
-- ---------------------------------------------------------------------------
-- Published courses with no exam at all, and published quiz lessons with no questions (and no open quiz draft from
-- the course assistant). At most 10 of each a run.
create or replace function ops.scan_assessment()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
  _n integer := 0;
begin
  for _r in
    select c.id, c.title, c.level::text as level, c.outcomes
      from public.courses c
     where c.status = 'published'
       and not exists (select 1 from public.exams e where e.course_id = c.id)
       and exists (select 1 from public.lessons l where l.course_id = c.id)
       and not exists (select 1 from ops.tasks t where t.idem_key = 'assess:exam:' || c.id)
     order by c.published_at nulls last, c.id
     limit 10
  loop
    _n := _n + ops.acad_new_task('assessment.exam', jsonb_build_object(
      'course_id', _r.id, 'course_title', left(_r.title, 120), 'level', _r.level,
      'outcomes', coalesce((select jsonb_agg(left(o, 200)) from unnest(_r.outcomes[1:10]) o), '[]'::jsonb),
      'lessons', coalesce((
        select jsonb_agg(jsonb_build_object('title', left(x.title, 120), 'text', x.txt) order by x.mp, x.lp)
          from (select l.title, m.position as mp, l.position as lp,
                       left(coalesce((select lc.body_md from public.lesson_content lc where lc.lesson_id = l.id), ''), 600) as txt
                  from public.lessons l join public.course_modules m on m.id = l.module_id
                 where l.course_id = _r.id
                 order by m.position, l.position
                 limit 20) x), '[]'::jsonb)), 'assess:exam:' || _r.id);
  end loop;

  for _r in
    select l.id, l.title, l.course_id, c.title as course_title, c.level::text as level, m.id as module_id,
           m.title as module_title
      from public.lessons l
      join public.courses c on c.id = l.course_id
      join public.course_modules m on m.id = l.module_id
     where c.status = 'published' and l.kind = 'quiz'
       and not exists (select 1 from public.quiz_questions q where q.lesson_id = l.id)
       and not exists (select 1 from learn.drafts d where d.lesson_id = l.id and d.kind = 'quiz'
                          and d.status in ('queued', 'writing', 'review'))
       and not exists (select 1 from ops.tasks t where t.idem_key = 'assess:quiz:' || l.id)
     order by c.id, m.position, l.position
     limit 10
  loop
    _n := _n + ops.acad_new_task('assessment.quiz', jsonb_build_object(
      'course_id', _r.course_id, 'lesson_id', _r.id, 'course_title', left(_r.course_title, 120), 'level', _r.level,
      'module_title', left(_r.module_title, 120), 'lesson_title', left(_r.title, 120),
      'lesson_text', left(coalesce((select lc.body_md from public.lesson_content lc where lc.lesson_id = _r.id), ''), 1500),
      'module_lessons', coalesce((
        select jsonb_agg(jsonb_build_object('title', left(x.title, 120), 'text', x.txt) order by x.position)
          from (select l2.title, l2.position,
                       left(coalesce((select lc.body_md from public.lesson_content lc where lc.lesson_id = l2.id), ''), 600) as txt
                  from public.lessons l2
                 where l2.module_id = _r.module_id and l2.id <> _r.id
                 order by l2.position
                 limit 10) x), '[]'::jsonb)), 'assess:quiz:' || _r.id);
  end loop;
  return _n;
end$$;

-- Approved: a draft exam with the questions, or the questions in the quiz lesson if it still has none. Uses the
-- builder's own save functions (they check the superadmin may edit the course, and check every question again).
create or replace function ops.effect_assessment_save(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _qs jsonb;
  _exam uuid;
  _n integer;
  _title text;
  _count integer;
begin
  select * into _t from ops.tasks where id = _task;
  _qs := _t.input -> 'questions';
  if jsonb_typeof(_qs) <> 'array' or jsonb_array_length(_qs) = 0 then
    raise exception 'There are no questions to save.' using errcode = '22023';
  end if;
  if _t.input ->> 'kind' = 'exam' then
    select left(c.title, 140) into _title from public.courses c where c.id = (_t.input ->> 'course_id')::uuid;
    if _title is null then
      raise exception 'The course no longer exists. Reject this draft.' using errcode = 'P0002';
    end if;
    _count := jsonb_array_length(_qs);
    insert into public.exams (course_id, title, instructions_md, duration_minutes, pass_pct, max_attempts,
                              shuffle_questions, shuffle_options, show_answers, status)
    values ((_t.input ->> 'course_id')::uuid, _title || ': final exam',
            'Answer every question. Some questions have more than one right answer; they say so.',
            least(greatest(_count * 2, 10), 120), 60, 2, true, true, 'after_submit', 'draft')
    returning id into _exam;
    _n := public.staff_save_exam(_exam, _qs);
    return jsonb_build_object('exam_id', _exam, 'questions', _n, 'status', 'draft');
  elsif _t.input ->> 'kind' = 'quiz' then
    if not exists (select 1 from public.lessons l where l.id = (_t.input ->> 'lesson_id')::uuid and l.kind = 'quiz') then
      raise exception 'The quiz lesson no longer exists. Reject this draft.' using errcode = 'P0002';
    end if;
    if exists (select 1 from public.quiz_questions q where q.lesson_id = (_t.input ->> 'lesson_id')::uuid) then
      raise exception 'This quiz has questions now, so these were not added. Reject this draft.' using errcode = '55000';
    end if;
    _n := public.staff_save_quiz((_t.input ->> 'lesson_id')::uuid, _qs);
    return jsonb_build_object('lesson_id', _t.input ->> 'lesson_id', 'questions', _n);
  end if;
  raise exception 'Unknown assessment kind.' using errcode = '22023';
end$$;

-- ---------------------------------------------------------------------------
-- 3. Curriculum reviewer
-- ---------------------------------------------------------------------------
-- Draft courses with at least 1 module and 3 lessons that changed since the last review (kept in course memory).
create or replace function ops.scan_curriculum()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
  _n integer := 0;
begin
  for _r in
    select x.id, x.title, x.stamp
      from (select c.id, c.title, ops.acad_course_stamp(c.id) as stamp
              from public.courses c
             where c.status = 'draft'
               and exists (select 1 from public.course_modules m where m.course_id = c.id)
               and (select count(*) from public.lessons l where l.course_id = c.id) >= 3) x
     where not exists (select 1 from ops.memory m
                        where m.scope = 'course:' || x.id and m.key = 'review'
                          and m.value ->> 'course_updated_at' = ops.acad_iso(x.stamp))
       and not exists (select 1 from ops.tasks t
                        where t.idem_key = 'curriculum:' || x.id || ':' || floor(extract(epoch from x.stamp))::bigint)
     order by x.stamp
     limit 20
  loop
    _n := _n + ops.acad_new_task('curriculum.review', jsonb_build_object(
      'course_id', _r.id, 'course_title', left(_r.title, 120), 'course_updated_at', ops.acad_iso(_r.stamp),
      'outline', ops.acad_course_outline(_r.id)),
      'curriculum:' || _r.id || ':' || floor(extract(epoch from _r.stamp))::bigint);
  end loop;
  return _n;
end$$;

-- ---------------------------------------------------------------------------
-- 4. Instructor success
-- ---------------------------------------------------------------------------
-- Instructors' draft courses (one checklist per course per IST day it changed) and new instructors with no course
-- yet (one onboarding checklist each). Admins' own courses are left out.
create or replace function ops.scan_instructors()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
  _n integer := 0;
begin
  for _r in
    select x.id, x.title, x.instructor_id, x.full_name, x.key
      from (select c.id, c.title, c.instructor_id, p.full_name,
                   'instructor:' || c.id || ':' || to_char((ops.acad_course_stamp(c.id) at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') as key
              from public.courses c join public.profiles p on p.id = c.instructor_id
             where c.status = 'draft' and not p.is_suspended
               and public.has_role('instructor', c.instructor_id) and not public.has_role('admin', c.instructor_id)) x
     where not exists (select 1 from ops.tasks t where t.idem_key = x.key)
     order by x.id
     limit 30
  loop
    _n := _n + ops.acad_new_task('instructor.check', jsonb_build_object(
      'kind', 'course', 'instructor_id', _r.instructor_id, 'instructor_name', left(_r.full_name, 120),
      'course_id', _r.id, 'course_title', left(_r.title, 120), 'outline', ops.acad_course_outline(_r.id)), _r.key);
  end loop;

  for _r in
    select p.id, p.full_name, (char_length(btrim(coalesce(p.headline, ''))) > 0) as has_headline,
           (char_length(btrim(coalesce(p.bio, ''))) > 0) as has_bio
      from public.user_roles r join public.profiles p on p.id = r.user_id
     where r.role = 'instructor' and r.granted_at > now() - interval '7 days'
       and not p.is_suspended and not public.has_role('admin', p.id)
       and not exists (select 1 from public.courses c where c.instructor_id = p.id)
       and not exists (select 1 from ops.tasks t where t.idem_key = 'instructor-onboard:' || p.id)
     order by r.granted_at
     limit 30
  loop
    _n := _n + ops.acad_new_task('instructor.check', jsonb_build_object(
      'kind', 'onboarding', 'instructor_id', _r.id, 'instructor_name', left(_r.full_name, 120),
      'has_headline', _r.has_headline, 'has_bio', _r.has_bio), 'instructor-onboard:' || _r.id);
  end loop;
  return _n;
end$$;

-- Approved: one email with the checklist to the instructor (edited opening line arrives as _edited.draft).
create or replace function ops.effect_instructor_send(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _p public.profiles;
  _note text;
  _items jsonb;
begin
  select * into _t from ops.tasks where id = _task;
  select * into _p from public.profiles where id = (_t.input ->> 'instructor_id')::uuid;
  if _p.id is null or _p.is_suspended then
    raise exception 'The instructor''s account is gone or suspended. Reject this draft.' using errcode = '55000';
  end if;
  _note := btrim(coalesce(nullif(btrim(coalesce(_edited ->> 'draft', '')), ''), _t.input ->> 'draft', ''));
  if char_length(_note) not between 3 and 600 then
    raise exception 'The opening line must be 3 to 600 characters.' using errcode = '22023';
  end if;
  _items := coalesce((select jsonb_agg(left(i, 300)) from jsonb_array_elements_text(_t.input -> 'items') i), '[]'::jsonb);
  if jsonb_array_length(_items) = 0 then
    raise exception 'The checklist is empty.' using errcode = '22023';
  end if;
  perform notify.enqueue('instructor-check:' || _task, 'ops.instructor_checklist', 'email', _p.email::text,
                         'instructor_checklist',
                         jsonb_strip_nulls(jsonb_build_object('fullName', _p.full_name, 'courseTitle', _t.input ->> 'course_title',
                                                              'items', _items, 'note', _note)));
  return jsonb_build_object('emailed', true, 'items', jsonb_array_length(_items),
                            'edited', _note is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

-- ---------------------------------------------------------------------------
-- 5. Admissions advisor
-- ---------------------------------------------------------------------------
-- The published catalog the advisor picks from (capped so the task input stays small).
create or replace function ops.acad_catalog()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'title', left(c.title, 120), 'level', c.level::text,
                                          'outcomes', coalesce((select jsonb_agg(left(o, 160)) from unnest(c.outcomes[1:4]) o), '[]'::jsonb))
                       order by c.published_at nulls last, c.title)
        from (select * from public.courses c0 where c0.status = 'published' order by c0.published_at nulls last, c0.title limit 25) c),
      '[]'::jsonb),
    'paths', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'slug', p.slug, 'title', left(p.title, 120), 'level', p.level::text,
                                          'course_ids', coalesce((select jsonb_agg(pc.course_id order by pc.position)
                                                                    from public.learning_path_courses pc
                                                                    join public.courses c on c.id = pc.course_id
                                                                   where pc.path_id = p.id and c.status = 'published'), '[]'::jsonb))
                       order by p.position, p.title)
        from (select * from public.learning_paths p0 where p0.status = 'published' order by p0.position, p0.title limit 10) p),
      '[]'::jsonb));
$$;

-- People who signed up 1 hour to 3 days ago, not suspended, with no enrollment and no admin or instructor role.
create or replace function ops.scan_admissions()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
  _n integer := 0;
  _catalog jsonb;
begin
  _catalog := ops.acad_catalog();
  if jsonb_array_length(_catalog -> 'courses') = 0 then
    return 0;
  end if;
  for _r in
    select p.id, p.full_name, p.headline, p.bio
      from public.profiles p
     where p.created_at > now() - interval '3 days' and p.created_at <= now() - interval '1 hour'
       and not p.is_suspended
       and not exists (select 1 from public.enrollments e where e.user_id = p.id)
       and not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role in ('admin', 'instructor'))
       and not exists (select 1 from ops.tasks t where t.idem_key = 'admissions:' || p.id)
     order by p.created_at
     limit 50
  loop
    _n := _n + ops.acad_new_task('admissions.suggest', jsonb_build_object(
      'user_id', _r.id,
      'first_name', nullif(left(split_part(btrim(coalesce(_r.full_name, '')), ' ', 1), 60), ''),
      'headline', nullif(left(btrim(coalesce(_r.headline, '')), 160), ''),
      'bio', nullif(left(btrim(coalesce(_r.bio, '')), 600), ''),
      'catalog', _catalog), 'admissions:' || _r.id);
  end loop;
  return _n;
end$$;

-- Approved: one email with the suggested courses that are still published (titles and slugs from the catalog
-- itself, never from the draft). The edited note arrives as _edited.draft.
create or replace function ops.effect_admissions_send(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _p public.profiles;
  _note text;
  _courses jsonb;
begin
  select * into _t from ops.tasks where id = _task;
  select * into _p from public.profiles where id = (_t.input ->> 'user_id')::uuid;
  if _p.id is null or _p.is_suspended then
    raise exception 'The person''s account is gone or suspended. Reject this draft.' using errcode = '55000';
  end if;
  _note := btrim(coalesce(nullif(btrim(coalesce(_edited ->> 'draft', '')), ''), _t.input ->> 'draft', ''));
  if char_length(_note) not between 3 and 600 then
    raise exception 'The note must be 3 to 600 characters.' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('title', c.title, 'slug', c.slug) order by x.ord) into _courses
    from jsonb_array_elements(coalesce(_t.input -> 'courses', '[]'::jsonb)) with ordinality x(v, ord)
    join public.courses c on c.id::text = x.v ->> 'id' and c.status = 'published';
  if _courses is null then
    raise exception 'None of the suggested courses is published any more. Reject this draft.' using errcode = '55000';
  end if;
  perform notify.enqueue('admissions:' || _p.id, 'ops.admissions_suggestion', 'email', _p.email::text,
                         'admissions_suggestion',
                         jsonb_build_object('fullName', _p.full_name, 'courses', _courses, 'note', _note));
  return jsonb_build_object('emailed', true, 'courses', jsonb_array_length(_courses),
                            'edited', _note is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

-- ---------------------------------------------------------------------------
-- Scanners (run only while their agent is on)
-- ---------------------------------------------------------------------------
insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('grading-submissions',  'grading-assistant',   'scan_grading',     30,
   'Submitted assignments with no feedback on this revision become feedback drafts.'),
  ('assessment-gaps',      'assessment-designer', 'scan_assessment',  1440,
   'Published courses with no exam and published quizzes with no questions get drafted questions.'),
  ('curriculum-drafts',    'curriculum-reviewer', 'scan_curriculum',  60,
   'Draft courses (1+ module, 3+ lessons) that changed since their last review get a review.'),
  ('instructor-readiness', 'instructor-success',  'scan_instructors', 1440,
   'Instructors'' draft courses get a readiness checklist; new instructors with no course get an onboarding one.'),
  ('admissions-signups',   'admissions-advisor',  'scan_admissions',  60,
   'New sign-ups (1 hour to 3 days old) with no course get one or two course suggestions.')
on conflict (key) do update
  set agent = excluded.agent, fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema ops from public, anon, authenticated;
revoke execute on function public.grading_suggestion(uuid) from public, anon;
grant execute on function public.grading_suggestion(uuid) to authenticated;
