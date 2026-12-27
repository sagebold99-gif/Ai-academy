-- =============================================================================
-- Coding tests (docs/coding-tests.md): timed tests where the learner writes code and hidden tests mark it.
--
-- * Kept apart from public.exams on purpose. Exams count toward certificates and are graded in the database at once;
--   a coding answer is marked later, by the app's server, in a throwaway Vercel Sandbox. Nothing here counts toward a
--   course or a certificate.
-- * A learner never receives the hidden tests or their expected output, only how many tests passed. Only
--   coding_svc_claim (service role) returns them.
-- * A test starts as a draft, goes to "trial" (staff only), then "open" (every signed-in learner).
-- * Questions and hidden tests are not in this repository. They are loaded by a private file.
-- * Marking costs from a free monthly allowance, so the database counts runs, keeps a cap below the allowance, and
--   pauses instead of failing: the answer stays "waiting" and is marked later.
-- =============================================================================

begin;

create table if not exists public.coding_questions (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  title       text not null check (length(btrim(title)) between 1 and 120),
  language    text not null check (language in ('python', 'javascript', 'typescript', 'sql')),
  level       int  not null default 1 check (level between 1 and 3),
  prompt_md   text not null check (length(prompt_md) between 1 and 8000),
  starter     text not null default '' check (length(starter) <= 8000),
  -- Each test is {"name", "before"?, "after"?, "expect"}: the program run is before + the learner's code + after.
  samples     jsonb not null check (jsonb_typeof(samples) = 'array' and jsonb_array_length(samples) between 1 and 5),
  hidden      jsonb not null check (jsonb_typeof(hidden) = 'array' and jsonb_array_length(hidden) between 1 and 10),
  points      int  not null default 10 check (points between 1 and 100),
  updated_at  timestamptz not null default now()
);

create table if not exists public.coding_tests (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  title         text not null check (length(btrim(title)) between 1 and 120),
  description   text not null default '' check (length(description) <= 1000),
  minutes       int  not null check (minutes between 5 and 240),
  max_attempts  int  not null default 3 check (max_attempts between 1 and 20),
  pass_pct      int  not null default 60 check (pass_pct between 1 and 100),
  status        text not null default 'draft' check (status in ('draft', 'trial', 'open')),
  created_at    timestamptz not null default now()
);

create table if not exists public.coding_test_questions (
  test_id      uuid not null references public.coding_tests(id) on delete cascade,
  question_id  uuid not null references public.coding_questions(id) on delete restrict,
  position     int  not null check (position between 1 and 50),
  primary key (test_id, question_id),
  unique (test_id, position)
);
create index if not exists coding_test_questions_question_idx on public.coding_test_questions (question_id);

create table if not exists public.coding_attempts (
  id            uuid primary key default gen_random_uuid(),
  test_id       uuid not null references public.coding_tests(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  attempt_no    int  not null,
  question_ids  uuid[] not null,
  started_at    timestamptz not null default now(),
  deadline_at   timestamptz not null,
  finished_at   timestamptz,
  unique (test_id, user_id, attempt_no)
);
create index if not exists coding_attempts_user_idx on public.coding_attempts (user_id, started_at desc);

create table if not exists public.coding_submissions (
  id           uuid primary key default gen_random_uuid(),
  attempt_id   uuid not null references public.coding_attempts(id) on delete cascade,
  question_id  uuid not null references public.coding_questions(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  code         text not null check (length(btrim(code)) between 1 and 20000),
  -- waiting: to be marked. running: a sandbox has it. done: marked. failed: we couldn't mark it after three tries.
  status       text not null default 'waiting' check (status in ('waiting', 'running', 'done', 'failed')),
  passed       int,
  total        int,
  outcome      text check (outcome in ('ok', 'wrong', 'error', 'slow')),
  tries        int  not null default 0,
  created_at   timestamptz not null default now(),
  claimed_at   timestamptz,
  marked_at    timestamptz,
  check (status <> 'done' or (passed is not null and total > 0 and passed between 0 and total and outcome is not null))
);
create index if not exists coding_submissions_attempt_idx on public.coding_submissions (attempt_id, question_id, created_at desc);
create index if not exists coding_submissions_user_idx on public.coding_submissions (user_id, created_at desc);
create index if not exists coding_submissions_question_idx on public.coding_submissions (question_id);
create index if not exists coding_submissions_open_idx on public.coding_submissions (created_at) where status in ('waiting', 'running');

-- One row: the marking switch, this month's count, and why marking is paused if it is.
create table if not exists public.coding_marking (
  id            boolean primary key default true check (id),
  enabled       boolean not null default true,
  -- Vercel's free plan gives 5,000 sandbox creations a month; stop a little before.
  monthly_cap   int  not null default 4500 check (monthly_cap between 0 and 1000000),
  month         date not null default date_trunc('month', now())::date,
  runs          int  not null default 0,
  paused_until  timestamptz,
  paused_why    text check (length(paused_why) <= 300)
);
insert into public.coding_marking (id) values (true) on conflict do nothing;

-- Closed to the API: everything goes through the functions below. RLS on with no policy refuses any later grant too.
alter table public.coding_questions      enable row level security;
alter table public.coding_tests          enable row level security;
alter table public.coding_test_questions enable row level security;
alter table public.coding_attempts       enable row level security;
alter table public.coding_submissions    enable row level security;
alter table public.coding_marking        enable row level security;
revoke all on public.coding_questions, public.coding_tests, public.coding_test_questions, public.coding_attempts,
  public.coding_submissions, public.coding_marking from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers (not callable through the API)
-- ---------------------------------------------------------------------------
create or replace function public.require_coding_user()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null or not exists (select 1 from public.profiles p where p.id = _uid and not p.is_suspended) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return _uid;
end$$;

create or replace function public.coding_test_visible(_status text, _uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select _status = 'open' or (_status = 'trial' and coalesce(public.is_staff(_uid), false));
$$;

-- An attempt takes answers until it is handed in or the time is up (30 seconds of grace for a slow connection).
create or replace function public.coding_attempt_live(_a public.coding_attempts)
returns boolean language sql stable set search_path = '' as $$
  select _a.finished_at is null and now() <= _a.deadline_at + interval '30 seconds';
$$;

-- The score of one attempt: for each question the best marked answer, weighted by points, rounded down.
create or replace function public.coding_attempt_score(_a public.coding_attempts)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pct', coalesce(floor(100 * sum(q.points * coalesce(b.share, 0)) / nullif(sum(q.points), 0))::int, 0),
    'waiting', (select count(*) from public.coding_submissions s where s.attempt_id = _a.id and s.status in ('waiting', 'running')),
    'failed', (select count(*) from public.coding_submissions s where s.attempt_id = _a.id and s.status = 'failed'))
  from public.coding_questions q
  left join lateral (
    select max(s.passed::numeric / s.total) as share from public.coding_submissions s
     where s.attempt_id = _a.id and s.question_id = q.id and s.status = 'done') b on true
  where q.id = any(_a.question_ids);
$$;

-- True while marking is off, paused, or out of this month's runs.
create or replace function public.coding_marking_paused()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select not m.enabled or (m.paused_until is not null and now() < m.paused_until)
                       or (m.month = date_trunc('month', now())::date and m.runs >= m.monthly_cap) or m.monthly_cap = 0
                     from public.coding_marking m), true);
$$;

-- ---------------------------------------------------------------------------
-- Learner
-- ---------------------------------------------------------------------------
create or replace function public.coding_tests_mine()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := public.require_coding_user();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'description', t.description, 'minutes', t.minutes, 'max_attempts', t.max_attempts,
        'pass_pct', t.pass_pct, 'status', t.status,
        'questions', (select count(*) from public.coding_test_questions tq where tq.test_id = t.id),
        'languages', (select coalesce(jsonb_agg(distinct q.language), '[]'::jsonb) from public.coding_test_questions tq
                        join public.coding_questions q on q.id = tq.question_id where tq.test_id = t.id),
        'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'attempt_no', a.attempt_no, 'started_at', a.started_at,
                        'live', public.coding_attempt_live(a)) || public.coding_attempt_score(a) order by a.attempt_no), '[]'::jsonb)
                       from public.coding_attempts a where a.test_id = t.id and a.user_id = _uid)
      ) order by t.title)
    from public.coding_tests t
    where public.coding_test_visible(t.status, _uid)
       or exists (select 1 from public.coding_attempts a where a.test_id = t.id and a.user_id = _uid)), '[]'::jsonb);
end$$;

-- Starts an attempt, or returns the one still running.
create or replace function public.coding_test_start(_test uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.require_coding_user(); _t public.coding_tests; _a public.coding_attempts; _n int; _qids uuid[]; _id uuid;
begin
  select * into _t from public.coding_tests t where t.id = _test;
  if _t.id is null or not public.coding_test_visible(_t.status, _uid) then raise exception 'test not found' using errcode = 'P0002'; end if;
  -- One start at a time per learner and test.
  perform pg_advisory_xact_lock(hashtextextended('coding:' || _test::text || ':' || _uid::text, 0));
  select * into _a from public.coding_attempts a where a.test_id = _test and a.user_id = _uid and public.coding_attempt_live(a)
    order by a.attempt_no desc limit 1;
  if _a.id is not null then return _a.id; end if;
  select count(*) into _n from public.coding_attempts a where a.test_id = _test and a.user_id = _uid;
  if _n >= _t.max_attempts then raise exception 'no attempts left for this test' using errcode = '22023'; end if;
  _qids := array(select tq.question_id from public.coding_test_questions tq where tq.test_id = _test order by tq.position);
  if cardinality(_qids) = 0 then raise exception 'this test has no questions yet' using errcode = '22023'; end if;
  insert into public.coding_attempts (test_id, user_id, attempt_no, question_ids, deadline_at)
    values (_test, _uid, _n + 1, _qids, now() + make_interval(mins => _t.minutes)) returning id into _id;
  return _id;
end$$;

-- The learner's own attempt. Questions come with their sample tests only.
create or replace function public.coding_attempt_view(_attempt uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := public.require_coding_user(); _a public.coding_attempts; _t public.coding_tests;
begin
  select * into _a from public.coding_attempts a where a.id = _attempt and a.user_id = _uid;
  if _a.id is null then raise exception 'attempt not found' using errcode = 'P0002'; end if;
  select * into _t from public.coding_tests t where t.id = _a.test_id;
  return jsonb_build_object(
    'id', _a.id, 'title', _t.title, 'attempt_no', _a.attempt_no, 'max_attempts', _t.max_attempts, 'pass_pct', _t.pass_pct,
    'server_now', now(), 'deadline_at', _a.deadline_at, 'live', public.coding_attempt_live(_a),
    'marking_paused', public.coding_marking_paused(),
    'questions', (
      select jsonb_agg(jsonb_build_object(
          'id', q.id, 'title', q.title, 'language', q.language, 'level', q.level, 'points', q.points, 'prompt_md', q.prompt_md,
          'starter', q.starter, 'samples', q.samples,
          'answers', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'status', s.status, 'passed', s.passed,
                         'total', s.total, 'outcome', s.outcome, 'created_at', s.created_at) order by s.created_at desc), '[]'::jsonb)
                        from public.coding_submissions s where s.attempt_id = _a.id and s.question_id = q.id)
        ) order by u.n)
      from unnest(_a.question_ids) with ordinality u(qid, n) join public.coding_questions q on q.id = u.qid)
  ) || public.coding_attempt_score(_a);
end$$;

-- Hands in one answer for marking.
create or replace function public.coding_submit(_attempt uuid, _question uuid, _code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.require_coding_user(); _a public.coding_attempts; _id uuid;
begin
  -- One answer at a time per learner, so the limits below can't be raced.
  perform pg_advisory_xact_lock(hashtextextended('coding-submit:' || _uid::text, 0));
  select * into _a from public.coding_attempts a where a.id = _attempt and a.user_id = _uid;
  if _a.id is null then raise exception 'attempt not found' using errcode = 'P0002'; end if;
  if not public.coding_attempt_live(_a) then raise exception 'time is up for this attempt' using errcode = '22023'; end if;
  if _question is null or not (_question = any(_a.question_ids)) then
    raise exception 'that question is not part of this attempt' using errcode = '22023';
  end if;
  if _code is null or length(btrim(_code)) = 0 then raise exception 'write some code first' using errcode = '22023'; end if;
  if length(_code) > 20000 then raise exception 'that answer is too long (20,000 characters at most)' using errcode = '22023'; end if;
  if exists (select 1 from public.coding_submissions s where s.attempt_id = _attempt and s.question_id = _question
                and s.status in ('waiting', 'running')) then
    raise exception 'your last answer to this question is still being marked' using errcode = '22023';
  end if;
  if (select count(*) from public.coding_submissions s where s.attempt_id = _attempt and s.question_id = _question) >= 10 then
    raise exception 'you have used all 10 answers for this question' using errcode = '22023';
  end if;
  if (select count(*) from public.coding_submissions s where s.user_id = _uid and s.created_at > now() - interval '24 hours') >= 30 then
    raise exception 'you have reached 30 answers in 24 hours. Try again tomorrow' using errcode = '22023';
  end if;
  insert into public.coding_submissions (attempt_id, question_id, user_id, code) values (_attempt, _question, _uid, _code)
    returning id into _id;
  return _id;
end$$;

create or replace function public.coding_attempt_finish(_attempt uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.require_coding_user();
begin
  update public.coding_attempts a set finished_at = least(now(), a.deadline_at)
   where a.id = _attempt and a.user_id = _uid and a.finished_at is null;
  if not found and not exists (select 1 from public.coding_attempts a where a.id = _attempt and a.user_id = _uid) then
    raise exception 'attempt not found' using errcode = 'P0002';
  end if;
end$$;

-- ---------------------------------------------------------------------------
-- Marking: the app's server only (service role)
-- ---------------------------------------------------------------------------
-- Takes one answer to mark, or null when nothing waits or marking is paused. A run that never reported back is taken
-- again after 5 minutes; after three tries the answer is set to failed so it can't use up the allowance.
create or replace function public.coding_svc_claim(_submission uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _s public.coding_submissions; _q public.coding_questions; _month date := date_trunc('month', now())::date;
begin
  update public.coding_submissions s set status = 'failed', marked_at = now()
   where s.status = 'running' and s.tries >= 3 and s.claimed_at < now() - interval '5 minutes';
  update public.coding_marking m set month = _month, runs = 0 where m.month <> _month;
  -- Locks the row, so two servers can't both take the month's last run.
  perform 1 from public.coding_marking m for update;
  if public.coding_marking_paused() then return null; end if;
  select * into _s from public.coding_submissions s
   where (_submission is null or s.id = _submission)
     and (s.status = 'waiting' or (s.status = 'running' and s.claimed_at < now() - interval '5 minutes'))
   order by s.created_at limit 1 for update skip locked;
  if _s.id is null then return null; end if;
  update public.coding_submissions s set status = 'running', tries = s.tries + 1, claimed_at = now() where s.id = _s.id;
  update public.coding_marking m set runs = m.runs + 1 where m.id;
  select * into _q from public.coding_questions q where q.id = _s.question_id;
  return jsonb_build_object('id', _s.id, 'try', _s.tries + 1, 'language', _q.language, 'code', _s.code, 'tests', _q.samples || _q.hidden);
end$$;

-- Writes a result. Ignored unless this try still holds the answer.
create or replace function public.coding_svc_result(_submission uuid, _try int, _passed int, _total int, _outcome text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.coding_submissions s set status = 'done', passed = _passed, total = _total, outcome = _outcome, marked_at = now()
   where s.id = _submission and s.status = 'running' and s.tries = _try;
  return found;
end$$;

-- Puts an answer back when our side couldn't run it. With _pause_minutes, marking also stops for that long, and the
-- try isn't counted because no sandbox started.
create or replace function public.coding_svc_release(_submission uuid, _try int, _why text, _pause_minutes int default 0)
returns boolean language plpgsql security definer set search_path = '' as $$
declare _pause boolean := coalesce(_pause_minutes, 0) > 0; _held boolean;
begin
  update public.coding_submissions s set
      status = case when not _pause and s.tries >= 3 then 'failed' else 'waiting' end,
      tries = case when _pause then s.tries - 1 else s.tries end,
      marked_at = case when not _pause and s.tries >= 3 then now() end
   where s.id = _submission and s.status = 'running' and s.tries = _try;
  _held := found;
  if _pause then
    update public.coding_marking m set paused_until = now() + make_interval(mins => least(_pause_minutes, 1440)),
      paused_why = left(_why, 300), runs = greatest(m.runs - 1, 0) where m.id;
  end if;
  return _held;
end$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------
create or replace function public.coding_admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.has_role('admin', auth.uid()), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'marking', (select jsonb_build_object('enabled', m.enabled, 'monthly_cap', m.monthly_cap,
        'runs', case when m.month = date_trunc('month', now())::date then m.runs else 0 end,
        'paused', public.coding_marking_paused(),
        'paused_until', case when m.paused_until > now() then m.paused_until end,
        'paused_why', case when m.paused_until > now() then m.paused_why end) from public.coding_marking m),
    'waiting', (select count(*) from public.coding_submissions s where s.status in ('waiting', 'running')),
    'failed', (select count(*) from public.coding_submissions s where s.status = 'failed'),
    'tests', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'status', t.status, 'minutes', t.minutes,
        'pass_pct', t.pass_pct, 'max_attempts', t.max_attempts,
        'questions', (select count(*) from public.coding_test_questions tq where tq.test_id = t.id),
        'learners', (select count(distinct a.user_id) from public.coding_attempts a where a.test_id = t.id),
        'attempts', (select count(*) from public.coding_attempts a where a.test_id = t.id)) order by t.title)
      from public.coding_tests t), '[]'::jsonb),
    -- One line per question, so an unfair one shows: many answers, few full marks.
    'questions', coalesce((select jsonb_agg(jsonb_build_object('title', q.title, 'language', q.language, 'level', q.level,
        'answers', c.answers, 'full_marks', c.full_marks, 'slow', c.slow) order by q.title)
      from public.coding_questions q cross join lateral (
        select count(*) answers, count(*) filter (where s.outcome = 'ok') full_marks, count(*) filter (where s.outcome = 'slow') slow
          from public.coding_submissions s where s.question_id = q.id and s.status = 'done') c), '[]'::jsonb));
end$$;

create or replace function public.coding_admin_set_status(_test uuid, _status text)
returns void language plpgsql security definer set search_path = '' as $$
declare _old text;
begin
  if not coalesce(public.has_role('admin', auth.uid()), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if _status is null or _status not in ('draft', 'trial', 'open') then raise exception 'unknown status' using errcode = '22023'; end if;
  select t.status into _old from public.coding_tests t where t.id = _test for update;
  if _old is null then raise exception 'test not found' using errcode = 'P0002'; end if;
  if _status <> 'draft' and not exists (select 1 from public.coding_test_questions tq where tq.test_id = _test) then
    raise exception 'add questions to this test first' using errcode = '22023';
  end if;
  update public.coding_tests t set status = _status where t.id = _test;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
    values (auth.uid(), 'coding_test.status', 'coding_test', _test::text, jsonb_build_object('from', _old, 'to', _status));
end$$;

-- Turns marking on or off. Turning it on also ends a pause.
create or replace function public.coding_admin_set_marking(_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.has_role('admin', auth.uid()), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.coding_marking set enabled = coalesce(_enabled, false),
    paused_until = case when _enabled then null else paused_until end, paused_why = case when _enabled then null else paused_why end
   where id;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
    values (auth.uid(), 'coding_marking.switch', 'coding_marking', 'marking', jsonb_build_object('enabled', coalesce(_enabled, false)));
end$$;

revoke execute on function
  public.require_coding_user(), public.coding_test_visible(text, uuid), public.coding_attempt_live(public.coding_attempts),
  public.coding_attempt_score(public.coding_attempts), public.coding_marking_paused(),
  public.coding_tests_mine(), public.coding_test_start(uuid), public.coding_attempt_view(uuid),
  public.coding_submit(uuid, uuid, text), public.coding_attempt_finish(uuid),
  public.coding_svc_claim(uuid), public.coding_svc_result(uuid, int, int, int, text), public.coding_svc_release(uuid, int, text, int),
  public.coding_admin_overview(), public.coding_admin_set_status(uuid, text), public.coding_admin_set_marking(boolean)
  from public, anon, authenticated;
grant execute on function
  public.coding_tests_mine(), public.coding_test_start(uuid), public.coding_attempt_view(uuid),
  public.coding_submit(uuid, uuid, text), public.coding_attempt_finish(uuid),
  public.coding_admin_overview(), public.coding_admin_set_status(uuid, text), public.coding_admin_set_marking(boolean)
  to authenticated;
grant execute on function
  public.coding_svc_claim(uuid), public.coding_svc_result(uuid, int, int, int, text), public.coding_svc_release(uuid, int, text, int)
  to service_role;

commit;
