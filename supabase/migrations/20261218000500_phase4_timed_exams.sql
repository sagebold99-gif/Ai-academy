-- =============================================================================
-- Phase 4: timed exams.
-- Builds on 20261218000400. Idempotent: safe to re-run.
--
-- Model
--   * exams belong to a course; editors (can_edit_course) manage them.
--   * Questions (with the answer key) live in exam_questions. Learners never read
--     that table: they get questions through RPCs that strip the key.
--   * A learner starts an attempt with start_exam(). The server fixes the question
--     set, their order and the deadline (start + duration, capped at closes_at).
--     The clock is the database clock, never the browser's.
--   * Answers autosave with save_exam_answer() until deadline + 30 s grace.
--     After that, any call finalizes the attempt as timed_out and grades what was
--     saved. submit_exam() grades early. Both are idempotent.
--   * exam_attempts has no client privileges at all; every read goes through
--     get_exam_attempt(), learner_course_exams() or staff_exam_results(), which
--     decide what to reveal (show_answers).
--   * Question edits are refused once anyone has attempted the exam, so scores
--     always match the questions they were taken against.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.exams (
  id                     uuid primary key default gen_random_uuid(),
  course_id              uuid not null references public.courses(id) on delete cascade,
  title                  text not null check (char_length(title) between 3 and 160),
  instructions_md        text check (char_length(instructions_md) <= 20000),
  duration_minutes       int not null default 30 check (duration_minutes between 1 and 600),
  pass_pct               int not null default 60 check (pass_pct between 0 and 100),
  max_attempts           int not null default 1 check (max_attempts between 1 and 20),
  questions_per_attempt  int check (questions_per_attempt between 1 and 200),
  shuffle_questions      boolean not null default true,
  shuffle_options        boolean not null default true,
  show_answers           text not null default 'after_submit' check (show_answers in ('never', 'after_submit', 'after_close')),
  opens_at               timestamptz,
  closes_at              timestamptz,
  status                 public.content_status not null default 'draft',
  created_by             uuid references public.profiles(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (opens_at is null or closes_at is null or closes_at > opens_at)
);
create index if not exists exams_course_idx on public.exams (course_id);
create index if not exists exams_created_by_idx on public.exams (created_by);

create table if not exists public.exam_questions (
  id                  uuid primary key default gen_random_uuid(),
  exam_id             uuid not null references public.exams(id) on delete cascade,
  position            int not null,
  prompt              text not null check (char_length(prompt) between 1 and 2000),
  multi               boolean not null default false,
  options             jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 8),
  correct_option_ids  text[] not null check (cardinality(correct_option_ids) >= 1),
  explanation         text check (char_length(explanation) <= 2000),
  points              int not null default 1 check (points between 1 and 100),
  unique (exam_id, position) deferrable initially deferred
);

create table if not exists public.exam_attempts (
  id            uuid primary key default gen_random_uuid(),
  exam_id       uuid not null references public.exams(id) on delete cascade,
  course_id     uuid not null references public.courses(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  attempt_no    int not null check (attempt_no >= 1),
  status        text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'timed_out')),
  started_at    timestamptz not null default now(),
  deadline_at   timestamptz not null,
  submitted_at  timestamptz,
  question_ids  uuid[] not null check (cardinality(question_ids) >= 1),
  option_order  jsonb not null default '{}'::jsonb,
  answers       jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  score         int,
  max_score     int,
  passed        boolean,
  results       jsonb,
  unique (exam_id, user_id, attempt_no),
  check ((status = 'in_progress') = (submitted_at is null))
);
create unique index if not exists exam_attempts_one_open_idx on public.exam_attempts (exam_id, user_id) where status = 'in_progress';
create index if not exists exam_attempts_user_course_idx on public.exam_attempts (user_id, course_id);
create index if not exists exam_attempts_course_idx on public.exam_attempts (course_id);
create index if not exists exam_attempts_open_deadline_idx on public.exam_attempts (deadline_at) where status = 'in_progress';

drop trigger if exists exams_touch on public.exams;
create trigger exams_touch before update on public.exams
  for each row execute function public.touch_updated_at();
drop trigger if exists exams_created_by on public.exams;
create trigger exams_created_by before insert on public.exams
  for each row execute function public.set_created_by();

-- An exam can only be published once it has questions.
create or replace function public.exams_check_publish()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published')
     and not exists (select 1 from public.exam_questions q where q.exam_id = new.id) then
    raise exception 'add questions before publishing this exam' using errcode = '23514';
  end if;
  return new;
end$$;
drop trigger if exists exams_check_publish on public.exams;
create trigger exams_check_publish before insert or update of status on public.exams
  for each row execute function public.exams_check_publish();

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------
create or replace function public.can_edit_exam(_exam_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.can_edit_course(e.course_id, _uid) from public.exams e where e.id = _exam_id), false);
$$;

create or replace function public.exam_has_attempts(_exam_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.exam_attempts a where a.exam_id = _exam_id);
$$;

-- Grade and close an open attempt (internal; not callable by clients).
create or replace function public.finalize_exam_attempt(_attempt_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  _a public.exam_attempts; _pass int; _q record; _sel text[]; _ok boolean;
  _score int := 0; _max int := 0; _results jsonb := '{}'::jsonb; _late boolean;
begin
  select * into _a from public.exam_attempts where id = _attempt_id for update;
  if _a.id is null or _a.status <> 'in_progress' then return; end if;
  select pass_pct into _pass from public.exams where id = _a.exam_id;
  for _q in
    select q.id, q.points, q.correct_option_ids
      from unnest(_a.question_ids) u(qid) join public.exam_questions q on q.id = u.qid
  loop
    _max := _max + _q.points;
    select coalesce(array_agg(distinct v order by v), '{}') into _sel
      from jsonb_array_elements_text(case when jsonb_typeof(_a.answers->(_q.id::text)) = 'array'
                                          then _a.answers->(_q.id::text) else '[]'::jsonb end) v;
    _ok := _sel = (select array_agg(distinct x order by x) from unnest(_q.correct_option_ids) x);
    if _ok then _score := _score + _q.points; end if;
    _results := _results || jsonb_build_object(_q.id::text, _ok);
  end loop;
  _late := now() > _a.deadline_at + interval '30 seconds';
  update public.exam_attempts
     set status = case when _late then 'timed_out' else 'submitted' end,
         submitted_at = case when _late then _a.deadline_at else now() end,
         score = _score, max_score = _max,
         passed = _max > 0 and (_score * 100) >= (_pass * _max),
         results = _results
   where id = _attempt_id;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
    values (_a.user_id, case when _late then 'exam.timed_out' else 'exam.submitted' end, 'exam_attempt', _attempt_id::text,
            jsonb_build_object('exam_id', _a.exam_id, 'score', _score, 'max_score', _max));
end$$;

-- What a caller may see of one attempt (internal).
create or replace function public.exam_attempt_view(_attempt_id uuid, _editor boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _a public.exam_attempts; _e public.exams; _reveal boolean; _done boolean;
begin
  select * into _a from public.exam_attempts where id = _attempt_id;
  select * into _e from public.exams where id = _a.exam_id;
  _done := _a.status <> 'in_progress';
  _reveal := _done and (_editor or _e.show_answers = 'after_submit'
                        or (_e.show_answers = 'after_close' and _e.closes_at is not null and now() >= _e.closes_at));
  return jsonb_build_object(
    'attempt_id', _a.id, 'exam_id', _e.id, 'course_id', _e.course_id, 'exam_title', _e.title,
    'attempt_no', _a.attempt_no, 'max_attempts', _e.max_attempts, 'status', _a.status,
    'mine', _a.user_id = auth.uid(),
    'started_at', _a.started_at, 'deadline_at', _a.deadline_at, 'submitted_at', _a.submitted_at,
    'server_now', now(), 'pass_pct', _e.pass_pct,
    'score', _a.score, 'max_score', _a.max_score, 'passed', _a.passed, 'reveal', _reveal,
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', q.id, 'prompt', q.prompt, 'multi', q.multi, 'points', q.points,
               'options', (select jsonb_agg(jsonb_build_object('id', o.value->>'id', 'text', o.value->>'text')
                                            order by coalesce(array_position(
                                              array(select jsonb_array_elements_text(coalesce(_a.option_order->(q.id::text), '[]'::jsonb))),
                                              o.value->>'id'), 0), o.ord)
                             from jsonb_array_elements(q.options) with ordinality o(value, ord)),
               'selected', coalesce(_a.answers->(q.id::text), '[]'::jsonb),
               'correct', case when _reveal then _a.results->(q.id::text) end,
               'correct_option_ids', case when _reveal then to_jsonb(q.correct_option_ids) end,
               'explanation', case when _reveal then q.explanation end)
             order by u.ord)
        from unnest(_a.question_ids) with ordinality u(qid, ord) join public.exam_questions q on q.id = u.qid
      -- Once finished without reveal, only the score is shown.
      where not _done or _reveal), '[]'::jsonb));
end$$;

-- ---------------------------------------------------------------------------
-- 3. Learner RPCs
-- ---------------------------------------------------------------------------
create or replace function public.start_exam(_exam_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _e public.exams; _editor boolean; _open public.exam_attempts; _n int;
  _qids uuid[]; _order jsonb := '{}'::jsonb; _deadline timestamptz; _id uuid;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _e from public.exams where id = _exam_id;
  if _e.id is null then raise exception 'exam not found' using errcode = 'P0002'; end if;
  _editor := public.can_edit_course(_e.course_id, _uid);
  if not _editor then
    if _e.status <> 'published'
       or not exists (select 1 from public.courses c where c.id = _e.course_id and c.status = 'published') then
      raise exception 'exam not found' using errcode = 'P0002';
    end if;
    if not public.is_enrolled(_e.course_id, _uid) then raise exception 'enroll to take this exam' using errcode = '42501'; end if;
    if _e.opens_at is not null and now() < _e.opens_at then raise exception 'this exam is not open yet' using errcode = '22023'; end if;
    if _e.closes_at is not null and now() >= _e.closes_at then raise exception 'this exam has closed' using errcode = '22023'; end if;
  end if;

  -- One start at a time per learner and exam.
  perform pg_advisory_xact_lock(hashtextextended(_exam_id::text || ':' || _uid::text, 0));

  select * into _open from public.exam_attempts where exam_id = _exam_id and user_id = _uid and status = 'in_progress';
  if _open.id is not null then
    if now() <= _open.deadline_at + interval '30 seconds' then
      return jsonb_build_object('attempt_id', _open.id, 'resumed', true);
    end if;
    perform public.finalize_exam_attempt(_open.id);
  end if;

  select count(*) into _n from public.exam_attempts where exam_id = _exam_id and user_id = _uid;
  if not _editor and _n >= _e.max_attempts then raise exception 'no attempts left for this exam' using errcode = '42501'; end if;

  _qids := array(
    select q.id from public.exam_questions q where q.exam_id = _exam_id
     order by case when _e.shuffle_questions then random() else 0 end, q.position
     limit coalesce(_e.questions_per_attempt, 200));
  if cardinality(_qids) = 0 then raise exception 'this exam has no questions yet' using errcode = 'P0002'; end if;

  if _e.shuffle_options then
    select coalesce(jsonb_object_agg(q.id::text, (select jsonb_agg(o->>'id' order by random()) from jsonb_array_elements(q.options) o)), '{}'::jsonb)
      into _order from public.exam_questions q where q.id = any(_qids);
  end if;

  _deadline := now() + make_interval(mins => _e.duration_minutes);
  if _e.closes_at is not null and _e.closes_at < _deadline then _deadline := _e.closes_at; end if;

  insert into public.exam_attempts (exam_id, course_id, user_id, attempt_no, deadline_at, question_ids, option_order)
    values (_exam_id, _e.course_id, _uid, _n + 1, _deadline, _qids, _order)
    returning id into _id;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
    values (_uid, 'exam.started', 'exam_attempt', _id::text, jsonb_build_object('exam_id', _exam_id, 'attempt_no', _n + 1));
  return jsonb_build_object('attempt_id', _id, 'resumed', false);
end$$;

-- Autosave one answer. Returns {ok:false, status} once the attempt is closed.
create or replace function public.save_exam_answer(_attempt_id uuid, _question_id uuid, _option_ids text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _a public.exam_attempts; _q public.exam_questions; _ids text[]; _sel text[];
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _a from public.exam_attempts where id = _attempt_id for update;
  if _a.id is null or _a.user_id <> _uid then raise exception 'attempt not found' using errcode = 'P0002'; end if;
  if _a.status <> 'in_progress' then return jsonb_build_object('ok', false, 'status', _a.status); end if;
  if now() > _a.deadline_at + interval '30 seconds' then
    perform public.finalize_exam_attempt(_attempt_id);
    return jsonb_build_object('ok', false, 'status', 'timed_out');
  end if;
  if not (_question_id = any(_a.question_ids)) then
    raise exception 'that question is not part of this attempt' using errcode = '22023';
  end if;
  select * into _q from public.exam_questions where id = _question_id;
  select array_agg(o->>'id') into _ids from jsonb_array_elements(_q.options) o;
  _sel := array(select distinct x from unnest(coalesce(_option_ids, '{}'::text[])) x order by x);
  if not (_sel <@ _ids) then raise exception 'unknown option' using errcode = '22023'; end if;
  if not _q.multi and cardinality(_sel) > 1 then raise exception 'pick one option' using errcode = '22023'; end if;
  update public.exam_attempts
     set answers = case when cardinality(_sel) = 0 then answers - (_question_id::text)
                        else jsonb_set(answers, array[_question_id::text], to_jsonb(_sel)) end
   where id = _attempt_id;
  return jsonb_build_object('ok', true, 'saved_at', now());
end$$;

-- Hand in. Optional _answers ({question_id: [option ids]}) are saved first while time allows.
create or replace function public.submit_exam(_attempt_id uuid, _answers jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _a public.exam_attempts; _kv record;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _a from public.exam_attempts where id = _attempt_id for update;
  if _a.id is null or _a.user_id <> _uid then raise exception 'attempt not found' using errcode = 'P0002'; end if;
  if _a.status = 'in_progress' then
    if _answers is not null and jsonb_typeof(_answers) = 'object' and now() <= _a.deadline_at + interval '30 seconds' then
      for _kv in select key, value from jsonb_each(_answers) loop
        if _kv.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or jsonb_typeof(_kv.value) <> 'array' then
          raise exception 'answers must map question ids to option lists' using errcode = '22023';
        end if;
        perform public.save_exam_answer(_attempt_id, _kv.key::uuid, array(select jsonb_array_elements_text(_kv.value)));
      end loop;
    end if;
    perform public.finalize_exam_attempt(_attempt_id);
  end if;
  return public.exam_attempt_view(_attempt_id, false);
end$$;

-- Read an attempt (owner or course editor). Closes it if time ran out.
create or replace function public.get_exam_attempt(_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _a public.exam_attempts; _editor boolean;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _a from public.exam_attempts where id = _attempt_id;
  if _a.id is null then raise exception 'attempt not found' using errcode = 'P0002'; end if;
  _editor := public.can_edit_course(_a.course_id, _uid);
  if _a.user_id <> _uid and not _editor then raise exception 'attempt not found' using errcode = 'P0002'; end if;
  if _a.status = 'in_progress' and now() > _a.deadline_at + interval '30 seconds' then
    perform public.finalize_exam_attempt(_attempt_id);
  end if;
  return public.exam_attempt_view(_attempt_id, _editor and _a.user_id <> _uid);
end$$;

-- Exams of a course with the caller's own standing.
create or replace function public.learner_course_exams(_course_id uuid)
returns table (id uuid, title text, instructions_md text, duration_minutes int, pass_pct int, max_attempts int,
               opens_at timestamptz, closes_at timestamptz, status public.content_status, question_count int,
               attempts_used int, best_pct int, passed boolean, open_attempt_id uuid, last_attempt_id uuid)
language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _editor boolean;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  _editor := public.can_edit_course(_course_id, _uid);
  if not _editor and not public.is_enrolled(_course_id, _uid) then
    raise exception 'enroll to see exams' using errcode = '42501';
  end if;
  perform public.finalize_exam_attempt(a.id) from public.exam_attempts a
    where a.course_id = _course_id and a.user_id = _uid and a.status = 'in_progress'
      and now() > a.deadline_at + interval '30 seconds';
  return query
    select e.id, e.title, e.instructions_md, e.duration_minutes, e.pass_pct, e.max_attempts, e.opens_at, e.closes_at, e.status,
           least((select count(*)::int from public.exam_questions q where q.exam_id = e.id), coalesce(e.questions_per_attempt, 200)),
           (select count(*)::int from public.exam_attempts a where a.exam_id = e.id and a.user_id = _uid),
           (select max(round(a.score * 100.0 / nullif(a.max_score, 0)))::int from public.exam_attempts a
             where a.exam_id = e.id and a.user_id = _uid and a.status <> 'in_progress'),
           coalesce((select bool_or(a.passed) from public.exam_attempts a where a.exam_id = e.id and a.user_id = _uid), false),
           (select a.id from public.exam_attempts a where a.exam_id = e.id and a.user_id = _uid and a.status = 'in_progress'),
           (select a.id from public.exam_attempts a where a.exam_id = e.id and a.user_id = _uid and a.status <> 'in_progress'
             order by a.attempt_no desc limit 1)
      from public.exams e
     where e.course_id = _course_id
       and (_editor or (e.status = 'published'
                        and exists (select 1 from public.courses c where c.id = e.course_id and c.status = 'published')))
     order by coalesce(e.opens_at, e.created_at), e.title;
end$$;

-- ---------------------------------------------------------------------------
-- 4. Editor RPCs
-- ---------------------------------------------------------------------------
create or replace function public.staff_get_exam(_exam_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_edit_exam(_exam_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'multi', q.multi, 'options', q.options, 'points', q.points,
                                        'correct_option_ids', to_jsonb(q.correct_option_ids), 'explanation', q.explanation)
                     order by q.position)
      from public.exam_questions q where q.exam_id = _exam_id), '[]'::jsonb);
end$$;

-- Replace an exam's questions atomically. Refused once anyone has attempted it.
-- _questions: [{prompt, multi, points, options:[{id,text}], correct_option_ids:[...], explanation}]
create or replace function public.staff_save_exam(_exam_id uuid, _questions jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  _q jsonb; _i int := 0; _opts jsonb; _ids text[]; _correct text[]; _multi boolean; _points int; _status public.content_status;
begin
  if not public.can_edit_exam(_exam_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  select status into _status from public.exams where id = _exam_id for update;
  if public.exam_has_attempts(_exam_id) then
    raise exception 'learners have already taken this exam, so its questions are locked. Create a new exam instead' using errcode = '23514';
  end if;
  if _questions is null or jsonb_typeof(_questions) <> 'array' or jsonb_array_length(_questions) > 200 then
    raise exception 'questions must be an array of at most 200' using errcode = '22023';
  end if;
  if _status = 'published' and jsonb_array_length(_questions) = 0 then
    raise exception 'a published exam needs at least one question' using errcode = '22023';
  end if;
  delete from public.exam_questions where exam_id = _exam_id;
  for _q in select value from jsonb_array_elements(_questions) loop
    _i := _i + 1;
    if char_length(coalesce(_q->>'prompt', '')) not between 1 and 2000 then
      raise exception 'question %: add the question text', _i using errcode = '22023';
    end if;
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
    _points := coalesce(nullif(_q->>'points', '')::int, 1);
    if _points not between 1 and 100 then raise exception 'question %: points must be 1 to 100', _i using errcode = '22023'; end if;
    insert into public.exam_questions (exam_id, position, prompt, multi, options, correct_option_ids, explanation, points)
      values (_exam_id, _i, _q->>'prompt', _multi,
              (select jsonb_agg(jsonb_build_object('id', o->>'id', 'text', o->>'text')) from jsonb_array_elements(_opts) o),
              _correct, nullif(_q->>'explanation', ''), _points);
  end loop;
  perform public.write_audit('exam.questions_saved', 'exam', _exam_id::text, null, jsonb_build_object('questions', _i));
  return _i;
end$$;

create or replace function public.staff_exam_results(_exam_id uuid)
returns table (user_id uuid, full_name text, email text, attempts int, best_score int, max_score int, best_pct int,
               passed boolean, last_submitted_at timestamptz, in_progress boolean, last_attempt_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_edit_exam(_exam_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
    select a.user_id, p.full_name, p.email::text, count(*)::int,
           max(a.score), max(a.max_score),
           max(round(a.score * 100.0 / nullif(a.max_score, 0)))::int,
           coalesce(bool_or(a.passed), false), max(a.submitted_at),
           bool_or(a.status = 'in_progress'),
           (array_agg(a.id order by a.attempt_no desc))[1]
      from public.exam_attempts a join public.profiles p on p.id = a.user_id
     where a.exam_id = _exam_id
     group by a.user_id, p.full_name, p.email
     order by max(a.started_at) desc;
end$$;

-- Close every attempt whose time ran out. For a scheduled job (service role only).
create or replace function public.finalize_expired_exam_attempts()
returns int language plpgsql security definer set search_path = '' as $$
declare _n int := 0; _id uuid;
begin
  for _id in select id from public.exam_attempts
              where status = 'in_progress' and now() > deadline_at + interval '30 seconds' loop
    perform public.finalize_exam_attempt(_id);
    _n := _n + 1;
  end loop;
  return _n;
end$$;

-- ---------------------------------------------------------------------------
-- 5. Privileges
-- ---------------------------------------------------------------------------
revoke all on public.exams, public.exam_questions, public.exam_attempts from anon, authenticated;
grant select on public.exams to authenticated;
grant insert (id, course_id, title, instructions_md, duration_minutes, pass_pct, max_attempts, questions_per_attempt,
              shuffle_questions, shuffle_options, show_answers, opens_at, closes_at, status),
      update (title, instructions_md, duration_minutes, pass_pct, max_attempts, questions_per_attempt,
              shuffle_questions, shuffle_options, show_answers, opens_at, closes_at, status),
      delete
  on public.exams to authenticated;
grant select on public.exam_questions to authenticated;  -- RLS: editors only

revoke execute on function
  public.exams_check_publish(), public.can_edit_exam(uuid, uuid), public.exam_has_attempts(uuid),
  public.finalize_exam_attempt(uuid), public.exam_attempt_view(uuid, boolean),
  public.start_exam(uuid), public.save_exam_answer(uuid, uuid, text[]), public.submit_exam(uuid, jsonb),
  public.get_exam_attempt(uuid), public.learner_course_exams(uuid),
  public.staff_get_exam(uuid), public.staff_save_exam(uuid, jsonb), public.staff_exam_results(uuid),
  public.finalize_expired_exam_attempts()
  from public, anon;
revoke execute on function
  public.exams_check_publish(), public.finalize_exam_attempt(uuid), public.exam_attempt_view(uuid, boolean),
  public.finalize_expired_exam_attempts()
  from authenticated;
grant execute on function
  public.can_edit_exam(uuid, uuid), public.exam_has_attempts(uuid),
  public.start_exam(uuid), public.save_exam_answer(uuid, uuid, text[]), public.submit_exam(uuid, jsonb),
  public.get_exam_attempt(uuid), public.learner_course_exams(uuid),
  public.staff_get_exam(uuid), public.staff_save_exam(uuid, jsonb), public.staff_exam_results(uuid)
  to authenticated;
grant execute on function public.finalize_expired_exam_attempts() to service_role;

-- ---------------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------------
alter table public.exams          enable row level security;
alter table public.exam_questions enable row level security;
alter table public.exam_attempts  enable row level security;  -- no policies: RPC access only

drop policy if exists exams_read on public.exams;
create policy exams_read on public.exams for select to authenticated
  using (public.can_edit_course(course_id)
         or (status = 'published' and public.is_enrolled(course_id)
             and exists (select 1 from public.courses c where c.id = course_id and c.status = 'published')));
drop policy if exists exams_insert on public.exams;
create policy exams_insert on public.exams for insert to authenticated
  with check (public.can_edit_course(course_id));
drop policy if exists exams_update on public.exams;
create policy exams_update on public.exams for update to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
drop policy if exists exams_delete on public.exams;
create policy exams_delete on public.exams for delete to authenticated
  using (public.can_edit_course(course_id) and not public.exam_has_attempts(id));

drop policy if exists exam_questions_read on public.exam_questions;
create policy exam_questions_read on public.exam_questions for select to authenticated
  using (public.can_edit_exam(exam_id));

commit;
