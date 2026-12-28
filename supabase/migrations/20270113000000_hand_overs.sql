-- =============================================================================
-- Hand-overs: work from the approvals page that the agents may finish by themselves (docs/automation/hand-overs.md).
-- Rishi, 2026-12-28, chose seven: routine reports, exam question drafts, help notes, instructor checklists, grading
-- suggestions, course questions and site faults.
--
-- * Every one has its own switch in ops.action_policy and starts at "ask": until the superadmin turns one on
--   (public.ops_owner_hand_over), everything works as before and waits on Approvals.
-- * There is one door, ops.hand_over. It carries out a waiting task only while its switch is on, its rule passes
--   (ops.hand_over_why) and its effect works. In every other case the task stays on Approvals, with the reason on it.
-- * What went through is a task in the new state 'handled' with a row in ops.auto_sent. Marking one wrong turns that
--   kind off again and takes back what can be taken back (public.ops_owner_auto_mark).
-- * Money, coupons, posts, videos, newsletters, marks, certificates, accounts, news and quizzes learners see at once
--   can't be switched here.
-- * Also here: what reaches the superadmin and what the agents lacked, for Admin > Agent activity, and taking a
--   write-up off the site's news page.
-- Switches nothing on and sends nothing. Safe to run twice.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. The new state: carried out by the agents, because the superadmin handed that kind of work over
-- ---------------------------------------------------------------------------
alter table ops.tasks drop constraint if exists tasks_state_check;
alter table ops.tasks add constraint tasks_state_check check (state in
  ('queued', 'running', 'done', 'failed', 'cancelled', 'awaiting_owner', 'approved', 'rejected', 'sent_back', 'handled'));
insert into ops.task_moves (from_state, to_state) values ('awaiting_owner', 'handled') on conflict do nothing;

create or replace function ops.tasks_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  _t ops.task_types;
  _parent ops.tasks;
begin
  select * into _t from ops.task_types where key = new.type;
  if tg_op = 'INSERT' then
    if new.state <> (case when _t.outward then 'awaiting_owner' else 'queued' end) then
      raise exception 'a % task must start as %', new.type, case when _t.outward then 'awaiting_owner' else 'queued' end
        using errcode = '23514';
    end if;
    if _t.outward and not (
         jsonb_typeof(new.input -> 'owner_brief') = 'object'
         and char_length(coalesce(new.input #>> '{owner_brief,title}', '')) between 3 and 120
         and char_length(coalesce(new.input #>> '{owner_brief,summary}', '')) between 3 and 600
         and coalesce(new.input #>> '{owner_brief,risk}', '') in ('low', 'medium', 'high')) then
      raise exception 'an outward task needs an owner_brief with title, summary and risk' using errcode = '23514';
    end if;
    if new.parent_id is not null then
      select * into _parent from ops.tasks where id = new.parent_id;
      new.root_id := coalesce(_parent.root_id, _parent.id);
    else
      new.root_id := new.id;
    end if;
    new.attempts := 0;
    new.decided_by := null;
    new.decided_at := null;
    return new;
  end if;

  if new.type <> old.type or new.input <> old.input or new.idem_key <> old.idem_key
     or new.parent_id is distinct from old.parent_id or new.root_id is distinct from old.root_id
     or new.created_at <> old.created_at then
    raise exception 'a task''s type, input and place in its chain never change' using errcode = '42501';
  end if;
  if new.state <> old.state then
    if not exists (select 1 from ops.task_moves m where m.from_state = old.state and m.to_state = new.state) then
      raise exception 'task % cannot move from % to %', old.id, old.state, new.state using errcode = '23514';
    end if;
    if new.state in ('approved', 'rejected', 'sent_back')
       and (new.decided_by is null or not public.is_superadmin(new.decided_by))
       -- Or the policy the superadmin set: only a help reply that passed every check, and only while its level allows it.
       and not (new.state = 'approved' and new.decided_by is null and new.type = 'support.send'
                and ops.policy_level('help.reply_covered') in ('delayed', 'sampled')
                and exists (select 1 from ops.help_checks c
                             where c.task_id = new.id and c.covered and c.test_id is not null and c.auto_sent_at is not null)) then
      raise exception 'only the superadmin decides outward work' using errcode = '42501';
    end if;
    -- Work the superadmin handed over: ops.hand_over writes its record first.
    if new.state = 'handled' and not exists (select 1 from ops.auto_sent a where a.task_id = new.id) then
      raise exception 'only ops.hand_over carries out work without the superadmin' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end$$;

-- ---------------------------------------------------------------------------
-- 2. Rules and kinds of work
-- ---------------------------------------------------------------------------
do $$
begin
  perform set_config('ops.policy_migration', 'on', true);
  insert into ops.action_policy (position, action, label, level, ceiling, critical, on_phone, reminders) values
    (34, 'fault.reply',      'Reply to a lesson fault after testing the lesson',  'ask', 'sampled', false, false, 'help'),
    (35, 'discussion.reply', 'Ada''s answer to a question in a course discussion', 'ask', 'sampled', false, false, 'help'),
    (55, 'assessment.draft', 'Checked exam questions saved to a draft exam',      'ask', 'sampled', false, false, 'daily')
  on conflict (action) do nothing;
  -- The most each may ever be given. The level stays where the superadmin has it. Quizzes stay critical (assessment.save).
  update ops.action_policy set ceiling = 'sampled'
   where action in ('owner.report', 'help.notes', 'instructor.send', 'grading.share') and ceiling = 'ask' and not critical;
  perform set_config('ops.policy_migration', '', true);
end$$;

insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds, description) values
  ('assessment.check', 'executive', 'quality-gate', false, '{assessment.save}', '{}', '{}', 3, 600,
   'The Quality gate answers each drafted exam question from the lessons, without seeing the marked answer, and drops the ones that differ.'),
  ('notes.check', 'executive', 'quality-gate', false, '{help.notes}', '{}', '{}', 3, 300,
   'The Quality gate looks for each drafted help note''s facts in the course list and drops the notes it can''t find there.'),
  ('discussion.answer', 'student-success', 'tutor', false, '{discussion.check}', '{}', '{}', 3, 300,
   'The tutor answers a question in a course discussion from the course''s own lessons, or leaves it to the instructor.'),
  ('discussion.check', 'executive', 'quality-gate', false, '{discussion.reply}', '{}', '{}', 3, 300,
   'The Quality gate checks the tutor''s answer against the same lessons.'),
  ('fault.check', 'platform-ops', 'reliability', false, '{fault.reply,support.reply,support.open}', '{}', '{}', 3, 300,
   'Ops and reliability opens the lesson''s page and its video, for a help request about a lesson that doesn''t work.')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      memory_read = excluded.memory_read, memory_write = excluded.memory_write, max_attempts = excluded.max_attempts,
      lease_seconds = excluded.lease_seconds, description = excluded.description;
insert into ops.task_types (key, department, agent, outward, handoffs, max_attempts, lease_seconds, description, effect, revise_type) values
  ('discussion.reply', 'student-success', null, true, '{}', 1, 600,
   'Ada''s answer to a question in a course discussion. Approving posts it there under her name.', 'effect_discussion_reply', null),
  ('fault.reply', 'student-success', null, true, '{}', 1, 600,
   'What to try, for a lesson that was tested and works. Approving answers the help request.', 'effect_fault_reply', 'support.reply')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      max_attempts = excluded.max_attempts, lease_seconds = excluded.lease_seconds, description = excluded.description,
      effect = excluded.effect, revise_type = excluded.revise_type;
-- The steps before them may hand to the new ones. What they could do before stays.
update ops.task_types t
   set handoffs = (select array_agg(distinct h order by h) from unnest(t.handoffs || n.add) h)
  from (values ('assessment.exam', '{assessment.check}'::text[]), ('assessment.pool', '{assessment.check}'::text[]),
               ('support.notes', '{notes.check}'::text[]),
               ('intake.help', '{fault.check}'::text[]), ('safety.screen', '{fault.check}'::text[])) n(key, add)
 where t.key = n.key;
insert into ops.llm_jobs (tag, team) values
  ('assessment-check', 'learning'), ('notes-check', 'other'), ('discussion-answer', 'live'), ('discussion-check', 'live')
on conflict (tag) do nothing;

-- Ojas's lesson test runs in the website too, so a person waits minutes for it.
create or replace function ops.web_agent(_agent text)
returns text
language plpgsql immutable
set search_path = ''
as $$
begin
  if _agent is null or _agent not in ('dispatcher', 'trust-safety', 'support-desk', 'quality-gate', 'tutor',
                                      'finance-clerk', 'learner-success', 'admissions-advisor', 'reliability') then
    raise exception 'agent % does not run in the website', _agent using errcode = '42501';
  end if;
  return _agent;
end$$;

-- The seven, in the order the page shows them.
create or replace function ops.hand_over_actions()
returns text[]
language sql immutable
set search_path = ''
as $$
  select '{owner.report,assessment.draft,help.notes,instructor.send,grading.share,discussion.reply,fault.reply}'::text[];
$$;
-- Which switch a waiting task belongs to, or null when it always waits. A quiz goes in front of learners at once, so it waits.
create or replace function ops.hand_over_action(_type text, _input jsonb)
returns text
language sql immutable
set search_path = ''
as $$
  select case
    when _type = 'assessment.save' then case when _input ->> 'kind' in ('exam', 'pool') then 'assessment.draft' end
    when _type <> 'assessment.draft' and _type = any (ops.hand_over_actions()) then _type
  end;
$$;
-- The switches that are on now. Empty while the stop switch is on.
create or replace function ops.handed_over()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(a order by a), '[]'::jsonb) from unnest(ops.hand_over_actions()) a where ops.policy_level(a) = 'sampled';
$$;

-- ---------------------------------------------------------------------------
-- 3. Routine reports: only new or worse findings reach the superadmin
-- ---------------------------------------------------------------------------
-- The finding lines of a report. A course review's reasons are worded anew each time, so only the point itself counts there.
create or replace function ops.report_lines(_input jsonb, _from text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct z.l), '{}')
    from (select btrim(case when _from = 'curriculum.review' then split_part(x.line, '. ', 1) else x.line end) as l
            from jsonb_array_elements(case when jsonb_typeof(_input -> 'sections') = 'array' then _input -> 'sections' else '[]' end) s,
                 regexp_split_to_table(coalesce(s ->> 'text', ''), E'\n') x(line)
           where btrim(x.line) <> '' and (_from <> 'curriculum.review' or x.line ~ '^(Fail|To do):')) z;
$$;
-- The numbers that stand alone in a line; a number inside a name or an id is part of the words.
create or replace function ops.line_numbers(_line text)
returns numeric[]
language sql immutable
set search_path = ''
as $$
  select coalesce(array_agg(replace(m[1], ',', '')::numeric order by o), '{}')
    from regexp_matches(_line, '(?<![\w.,-])(\d[\d,]{0,14}(?:\.\d{1,6})?)(?![\w-])', 'g') with ordinality r(m, o);
$$;
create or replace function ops.line_words(_line text)
returns text
language sql immutable
set search_path = ''
as $$
  select regexp_replace(_line, '(?<![\w.,-])(\d[\d,]{0,14}(?:\.\d{1,6})?)(?![\w-])', '#', 'g');
$$;
-- Read before: the same line, or (outside money) the same words with no number higher than it was then.
create or replace function ops.line_known(_line text, _seen text[], _counts boolean)
returns boolean
language sql immutable
set search_path = ''
as $$
  select _line = any (_seen)
      or (_counts and exists (
            select 1 from unnest(_seen) e
             where ops.line_words(e) = ops.line_words(_line)
               and not exists (select 1 from unnest(ops.line_numbers(_line), ops.line_numbers(e)) n(now, was) where n.now > n.was)));
$$;
-- Why a report goes to the superadmin, or null when it can be filed.
create or replace function ops.report_why(_t ops.tasks)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _from text;
  _lines text[];
  _seen text[];
  _new integer;
begin
  if _t.idem_key like 'morning-report:%' then
    return null;
  end if;
  select p.type into _from from ops.tasks p where p.id = _t.parent_id;
  if _from is null or _from not in ('reliability.check', 'compliance.check', 'finance.check', 'curriculum.review') then
    return 'This kind of report always comes to you.';
  end if;
  _lines := ops.report_lines(_t.input, _from);
  select coalesce(array_agg(distinct l), '{}') into _seen
    from ops.tasks t join ops.tasks p on p.id = t.parent_id and p.type = _from
    cross join lateral unnest(ops.report_lines(t.input, _from)) l
   where t.type = 'owner.report' and t.state in ('approved', 'handled') and t.id <> _t.id
     and t.created_at > now() - interval '30 days'
     and (_from <> 'curriculum.review' or t.input ->> 'course_id' = _t.input ->> 'course_id');
  select count(*)::int into _new from unnest(_lines) l
   where l ~ '^\(\d+ more not shown\)$' or not ops.line_known(l, _seen, _from in ('reliability.check', 'compliance.check'));
  return case when _new > 0 then format('%s new or worse since the reports you read in the last 30 days.', _new) end;
end$$;

-- ---------------------------------------------------------------------------
-- 4. The rules and the door
-- ---------------------------------------------------------------------------
-- Whether an instructor had a checklist from us in the last 7 days. _open: also count one that is being written or waits.
create or replace function ops.instructor_told(_instructor uuid, _open boolean default false)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from ops.tasks t
                  where t.input ->> 'instructor_id' = _instructor::text
                    and ((t.type = 'instructor.send' and t.state in ('approved', 'handled') and t.updated_at > now() - interval '7 days')
                      or (_open and ((t.type = 'instructor.send' and t.state = 'awaiting_owner')
                                  or (t.type = 'instructor.check' and t.state in ('queued', 'running'))))));
$$;

-- Why a waiting task still needs the superadmin, or null when the agents may finish it. The switch is checked by the door.
create or replace function ops.hand_over_why(_t ops.tasks, _action text)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _p ops.tasks;
  _k ops.tickets;
begin
  if _t.input #>> '{owner_brief,risk}' = 'high' then
    return 'It is marked high risk.';
  end if;
  if (select count(*) from ops.auto_sent a where a.action = _action and a.sent_at > now() - interval '24 hours') >= 50 then
    return 'The agents already did 50 of these today.';
  end if;
  select * into _p from ops.tasks where id = _t.parent_id;
  case _action
    when 'owner.report' then
      return ops.report_why(_t);
    when 'assessment.draft' then
      if _p.type is distinct from 'assessment.check' or (_p.output ->> 'passed') is distinct from 'true'
         or (_p.output ->> 'model_review') is distinct from 'true'
         or (_p.output ->> 'questions') is distinct from jsonb_array_length(_t.input -> 'questions')::text then
        return 'Vera did not answer every question the way it is marked.';
      end if;
    when 'help.notes' then
      if _p.type is distinct from 'notes.check' or (_p.output ->> 'passed') is distinct from 'true'
         or (_p.output ->> 'model_review') is distinct from 'true' then
        return 'Vera did not find every note on the course pages.';
      end if;
    when 'instructor.send' then
      if exists (select 1 from public.courses c where c.id::text = _t.input ->> 'course_id' and ops.is_test_course(c.title, c.slug)) then
        return 'It is about a test course.';
      end if;
      if ops.instructor_told((_t.input ->> 'instructor_id')::uuid) then
        return 'This instructor already had a checklist this week.';
      end if;
    when 'grading.share' then
      null; -- The effect checks that the work is still waiting for its grade. The instructor gives the grade.
    when 'discussion.reply' then
      if _p.type is distinct from 'discussion.check' or (_p.output ->> 'passed') is distinct from 'true'
         or (_p.output ->> 'model_review') is distinct from 'true' then
        return 'The answer did not pass Vera''s check.';
      end if;
    when 'fault.reply' then
      select * into _k from ops.tickets where id = (_t.input ->> 'ticket_id')::uuid;
      if _p.type is distinct from 'fault.check' or (_p.output ->> 'tested') is distinct from 'works' then
        return 'The lesson was not tested.';
      end if;
      if _k.user_id::text is distinct from _t.input ->> 'user_id' then
        return 'The request and the reply name different people.';
      end if;
      return coalesce(ops.help_critical(_t.input ->> 'category', (_t.input ->> 'urgent')::boolean, _k.subject || E'\n' || _k.body),
                      ops.auto_blocked('fault.reply', _k.user_id, null));
    else
      return 'This always waits for you.';
  end case;
  return null;
end$$;

-- What the record of a hand-over shows: the words that went out or were saved.
create or replace function ops.hand_over_text(_action text, _input jsonb)
returns text
language sql immutable
set search_path = ''
as $$
  select left(coalesce(nullif(btrim(case _action
    when 'help.notes' then (select string_agg(format('%s%s%s', n ->> 'question', E'\n', n ->> 'answer'), E'\n\n') from jsonb_array_elements(_input -> 'notes') n)
    when 'instructor.send' then concat_ws(E'\n', _input ->> 'draft', (select string_agg('- ' || i, E'\n') from jsonb_array_elements_text(_input -> 'items') i))
    when 'grading.share' then concat_ws(E'\n', format('Suggested points: %s of %s', _input ->> 'points', _input ->> 'max_points'), _input ->> 'draft')
    when 'discussion.reply' then _input ->> 'draft'
    when 'fault.reply' then _input ->> 'draft'
    else _input #>> '{owner_brief,summary}' end), ''), 'Done.'), 4000);
$$;

-- The door. Called once for each new waiting task: when it was created by a schedule, or when the task before it finished.
create or replace function ops.hand_over(_task bigint)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _action text;
  _why text;
  _out jsonb;
begin
  select * into _t from ops.tasks where id = _task for update;
  if _t.id is null or _t.state <> 'awaiting_owner' then
    return false;
  end if;
  _action := ops.hand_over_action(_t.type, _t.input);
  if _action is null or ops.policy_level(_action) <> 'sampled' then
    return false;
  end if;
  -- Whatever goes wrong here must never undo the work of the agent that handed it on: the task then waits, as with the switch off.
  begin
    _why := ops.hand_over_why(_t, _action);
    if _why is null then
      _out := ops.apply_outward(_task, '{"alone": "true"}'::jsonb);
      insert into ops.auto_sent (action, task_id, ticket_id, user_id, reply)
      values (_action, _task, case when _action = 'fault.reply' then (_t.input ->> 'ticket_id')::uuid end,
              case when _action = 'fault.reply' then (_t.input ->> 'user_id')::uuid end, ops.hand_over_text(_action, _t.input));
      update ops.tasks set state = 'handled', output = _out where id = _task;
      perform public.write_audit('ops.task_handled', 'ops_task', _task::text, null, _out, jsonb_build_object('type', _t.type, 'action', _action));
      if _action = 'assessment.draft' then
        perform ops.exam_ready(_task, _t.input, _out);
      end if;
      return true;
    end if;
  exception when others then
    _why := left('It could not be finished: ' || sqlerrm, 300);
  end;
  update ops.tasks set output = jsonb_build_object('waits', _why) where id = _task;
  return false;
end$$;

-- Publishing an exam is the superadmin's: they hear when a new draft exam starts and when one has all its questions.
create or replace function ops.exam_ready(_task bigint, _input jsonb, _out jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer := (_out ->> 'questions')::int;
  _full boolean := _n >= ops.pool_target();
begin
  if not _full and _input ->> 'kind' <> 'exam' then
    return;
  end if;
  perform ops.task_create('owner.report', jsonb_build_object(
    'owner_brief', jsonb_build_object(
      'title', left(case when _full then 'Exam ready to publish: ' else 'New draft exam: ' end || coalesce(_input ->> 'course_title', 'a course'), 120),
      'summary', left(format('The draft exam has %s questions. Nikhil wrote them and Vera answered each one from the lessons.%s Learners see nothing until you publish it.',
                             _n, case when _full then '' else format(' More are added until it has %s.', ops.pool_target()) end), 600),
      'risk', 'low'),
    'sections', jsonb_build_array(jsonb_build_object('label', 'Where',
      'text', format('/instructor/courses/%s/exams/%s', _input ->> 'course_id', _out ->> 'exam_id'))),
    'to', 'The superadmin'), _task, 'exam-ready:' || (_out ->> 'exam_id') || case when _full then ':full' else '' end);
end$$;

-- What a mark of "wrong" takes back. An email or a filed report can't be; a draft exam is still a draft.
create or replace function ops.hand_over_undo(_action text, _task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _thread uuid;
begin
  if _task is null then
    return;
  end if;
  if _action = 'help.notes' then
    delete from ops.memory m where m.scope = 'dept:student-success' and m.key like 'faq.%' and m.source_task = _task and m.written_by = 'agent:support-desk';
  elsif _action = 'grading.share' then
    delete from ops.grading_suggestions g where g.task_id = _task;
  elsif _action = 'discussion.reply' then
    update public.course_replies r set hidden = true
     where r.id = (select (t.output ->> 'reply_id')::uuid from ops.tasks t where t.id = _task) and r.by_agent is not null
    returning r.thread_id into _thread;
    update public.course_threads set status = 'open', updated_at = now() where id = _thread;
  end if;
end$$;

create or replace function ops.task_create(_type text, _input jsonb, _parent bigint, _idem text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  _id bigint;
  _outward boolean;
begin
  select outward into _outward from ops.task_types where key = _type;
  if _outward is null then
    raise exception 'unknown task type %', _type using errcode = '22023';
  end if;
  insert into ops.tasks (type, state, input, parent_id, idem_key)
  values (_type, case when _outward then 'awaiting_owner' else 'queued' end, coalesce(_input, '{}'::jsonb), _parent, _idem)
  on conflict (idem_key) do nothing
  returning id into _id;
  if _id is null then
    select id into _id from ops.tasks where idem_key = _idem;
  -- Work handed on by a task is looked at once that task has finished (ops.task_finish).
  elsif _outward and _parent is null then
    perform ops.hand_over(_id);
  end if;
  return _id;
end$$;

create or replace function ops.task_finish(_task bigint, _output jsonb, _handoffs jsonb default '[]'::jsonb, _memory jsonb default '[]'::jsonb)
returns bigint[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _y ops.task_types;
  _h jsonb;
  _m jsonb;
  _ids bigint[] := '{}';
  _scopes text[];
begin
  select * into _t from ops.tasks where id = _task for update;
  if _t.id is null or _t.state <> 'running' then
    raise exception 'task % is not running', _task using errcode = '55000';
  end if;
  select * into _y from ops.task_types where key = _t.type;
  perform set_config('ops.actor', 'agent:' || _y.agent, true);
  if jsonb_typeof(coalesce(_handoffs, '[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(_memory, '[]'::jsonb)) <> 'array' then
    raise exception 'hand-offs and memory must be lists' using errcode = '22023';
  end if;

  for _h in select * from jsonb_array_elements(coalesce(_handoffs, '[]'::jsonb)) loop
    if not ((_h ->> 'type') = any (_y.handoffs)) then
      raise exception '% may not hand off to %', _t.type, coalesce(_h ->> 'type', 'nothing') using errcode = '42501';
    end if;
    if jsonb_typeof(_h -> 'input') <> 'object' then
      raise exception 'a hand-off needs an input object' using errcode = '22023';
    end if;
    _ids := _ids || ops.task_create(_h ->> 'type', _h -> 'input', _t.id,
      _t.id || ':' || (_h ->> 'type') || ':' || left(coalesce(_h ->> 'key', ''), 60));
  end loop;

  _scopes := ops.resolve_scopes(_y.memory_write, _t.input);
  for _m in select * from jsonb_array_elements(coalesce(_memory, '[]'::jsonb)) loop
    if not ((_m ->> 'scope') = any (_scopes)) then
      raise exception '% may not write memory in %', _t.type, coalesce(_m ->> 'scope', 'nothing') using errcode = '42501';
    end if;
    perform ops.memory_put(_m ->> 'scope', _m ->> 'key', _m -> 'value', _t.id, 'agent:' || _y.agent);
  end loop;

  update ops.tasks set state = 'done', output = coalesce(_output, '{}'::jsonb), lease_until = null, error = null
   where id = _task;
  -- A type's internal effect (saving a draft or a preview inside the academy; never reaching a person), in the same
  -- transaction as the finish.
  if _y.on_done is not null then
    execute format('select ops.%I($1)', _y.on_done) using _task;
  end if;
  -- Last, so the rules see this task's own result.
  perform ops.hand_over(i) from unnest(_ids) i;
  return _ids;
end$$;

-- ---------------------------------------------------------------------------
-- 5. What the agents read
-- ---------------------------------------------------------------------------
-- A course's own lessons that match a question best, at most 3.
create or replace function ops.lessons_about(_course uuid, _question text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with q as (
    -- Any of the question's words may match: the ranking puts the closest lesson first.
    select nullif(array_to_string(array(select quote_literal(w) from unnest(tsvector_to_array(to_tsvector('english', left(coalesce(_question, ''), 4000)))) w), ' | '), '')::tsquery as words)
  select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'title', z.title, 'module', z.module, 'path', z.path, 'text', z.text) order by z.rank desc, z.id), '[]'::jsonb)
    from (select l.id, l.title, m.title as module, '/learn/' || c.slug || '/' || l.slug as path, left(lc.body_md, 12000) as text,
                 ts_rank(to_tsvector('english', l.title || ' ' || left(lc.body_md, 40000)), q.words) as rank
            from q, public.lessons l
            join public.courses c on c.id = l.course_id
            join public.lesson_content lc on lc.lesson_id = l.id
            left join public.course_modules m on m.id = l.module_id
           where l.course_id = _course and btrim(coalesce(lc.body_md, '')) <> ''
             and to_tsvector('english', l.title || ' ' || left(lc.body_md, 40000)) @@ q.words
           order by rank desc, l.id
           limit 3) z;
$$;

-- What a task reads besides its input, or null. Looked up while the agent works on it, so it is never stored twice.
create or replace function ops.task_source(_task bigint)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _d public.course_threads;
  _k ops.tickets;
  _path text[];
begin
  select * into _t from ops.tasks where id = _task;
  if _t.type in ('assessment.check', 'notes.check') then
    -- What the draft was written from.
    return (select p.input from ops.tasks p where p.id = _t.parent_id);
  elsif _t.type in ('discussion.answer', 'discussion.check') then
    select * into _d from public.course_threads where id = (_t.input ->> 'thread_id')::uuid;
    if _d.id is null then
      return null;
    end if;
    return jsonb_build_object('question', jsonb_build_object('title', _d.title, 'body', _d.body),
      'open', _d.status = 'open' and not _d.hidden
              and not exists (select 1 from public.course_replies r where r.thread_id = _d.id and (r.by_staff or r.by_agent is not null)),
      'lessons', ops.lessons_about(_d.course_id, _d.title || ' ' || _d.body));
  elsif _t.type = 'fault.check' then
    select * into _k from ops.tickets where id = (_t.input ->> 'ticket_id')::uuid;
    _path := regexp_match(coalesce(_k.body, ''), '/learn/([a-z0-9]+(?:-[a-z0-9]+)*)/([a-z0-9]+(?:-[a-z0-9]+)*)');
    -- Only a lesson the person themselves can open.
    return (select jsonb_build_object('title', l.title, 'course', c.title, 'path', '/learn/' || c.slug || '/' || l.slug,
                                      'video_provider', nullif(lc.video_provider, ''), 'video_ref', nullif(lc.video_ref, ''))
              from public.lessons l join public.courses c on c.id = l.course_id left join public.lesson_content lc on lc.lesson_id = l.id
             where _path is not null and c.slug = _path[1] and l.slug = _path[2] and public.can_access_lesson(l.id, _k.user_id));
  end if;
  return null;
end$$;

create or replace function ops.desk_facts(_task bigint)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _k ops.tickets;
  _path text[];
  _lesson uuid;
begin
  select * into _t from ops.tasks where id = _task;
  if _t.type = 'resources.find' then
    return jsonb_build_object('lesson', ops.lesson_facts((_t.input ->> 'lesson_id')::uuid));
  end if;
  if _t.type is null or _t.type not in ('support.reply', 'quality.check', 'fault.check') then
    return null;
  end if;
  select * into _k from ops.tickets where id = (_t.input ->> 'ticket_id')::uuid;
  if _k.id is null then
    return null;
  end if;
  _path := regexp_match(_k.body, '/learn/([a-z0-9]+(?:-[a-z0-9]+)*)/([a-z0-9]+(?:-[a-z0-9]+)*)');
  if _path is not null then
    select l.id into _lesson from public.lessons l join public.courses c on c.id = l.course_id
     where c.slug = _path[1] and l.slug = _path[2] and public.can_access_lesson(l.id, _k.user_id);
  end if;
  return jsonb_build_object(
    'critical', ops.help_critical(_t.input ->> 'category', (_t.input ->> 'urgent')::boolean, _k.subject || E'\n' || _k.body),
    'auto', ops.policy_level('help.answer_routine') = 'sampled',
    'style', (select s.style from learn.learner_styles s where s.user_id = _k.user_id),
    'lesson', case when _lesson is not null then ops.lesson_facts(_lesson) end,
    'learning', coalesce((select jsonb_agg(z.j order by z.at desc) from (
        select e.enrolled_at as at, jsonb_build_object('course', c.title, 'tier', case e.tier when 'cohort' then 'live cohort' else 'self-paced' end,
                 'lessons_done', (select count(*) from public.lesson_progress p where p.user_id = e.user_id and p.course_id = e.course_id and p.completed_at is not null),
                 'lessons_total', (select count(*) from public.lessons l where l.course_id = e.course_id),
                 'finished', e.completed_at is not null, 'page', '/dashboard/courses/' || c.slug) as j
          from public.enrollments e join public.courses c on c.id = e.course_id
         where e.user_id = _k.user_id order by e.enrolled_at desc limit 8) z), '[]'::jsonb),
    'certificates', coalesce((select jsonb_agg(z.j order by z.at desc) from (
        select ce.issued_at as at, jsonb_build_object('course', ce.course_title, 'issued_on', to_char(ce.issued_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY'),
                 'revoked', ce.revoked_at is not null) as j
          from public.certificates ce where ce.user_id = _k.user_id order by ce.issued_at desc limit 5) z), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(z.j order by z.at desc) from (
        select o.created_at as at, jsonb_build_object('course', o.course_title, 'total_rupees', round(o.total_paise / 100.0, 2), 'status', o.status,
                 'placed_on', to_char(o.created_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY'),
                 'paid_on', to_char(o.paid_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY')) as j
          from public.orders o where o.user_id = _k.user_id order by o.created_at desc limit 5) z), '[]'::jsonb),
    'catalogue', coalesce((select jsonb_agg(z.j order by z.at) from (
        select c.published_at as at, jsonb_build_object('course', c.title, 'about', left(coalesce(c.subtitle, ''), 200), 'level', c.level,
                 'price', case when c.price_paise = 0 then 'free' else 'see the course page' end, 'page', '/courses/' || c.slug) as j
          from public.courses c where c.status = 'published' and not ops.is_test_course(c.title, c.slug)
         order by c.published_at limit 15) z), '[]'::jsonb),
    'site', coalesce((select jsonb_agg(h.key order by h.key) from ops.health_checks h
                       where not h.ok and h.key in ('email', 'private-model', 'tutor')), '[]'::jsonb));
end$$;

create or replace function ops.task_context(_task bigint)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _y ops.task_types;
begin
  select * into _t from ops.tasks where id = _task;
  if _t.id is null then
    raise exception 'unknown task %', _task using errcode = 'P0002';
  end if;
  select * into _y from ops.task_types where key = _t.type;
  return jsonb_build_object(
    'chain', coalesce((
      with recursive up as (
        select p.id, p.parent_id, p.type, p.output, p.owner_note, 1 as depth
          from ops.tasks p where p.id = _t.parent_id
        union all
        select p.id, p.parent_id, p.type, p.output, p.owner_note, up.depth + 1
          from ops.tasks p join up on p.id = up.parent_id
         where up.depth < 20
      )
      select jsonb_agg(jsonb_build_object('id', up.id, 'type', up.type, 'output', up.output, 'owner_note', up.owner_note)
                       order by up.depth desc)
        from up), '[]'::jsonb),
    'memory', coalesce((
      select jsonb_agg(jsonb_build_object('scope', m.scope, 'key', m.key, 'value', m.value, 'version', m.version)
                       order by m.scope, m.key)
        from ops.memory m
       where m.scope = any (ops.resolve_scopes(_y.memory_read, _t.input))), '[]'::jsonb),
    -- Agents that are on (built, switched on, not stopped), so a hand-off can skip an optional step that is off.
    'on', coalesce((select jsonb_agg(a.key order by a.key) from ops.agents a
                     where a.built and a.enabled and a.stopped_at is null), '[]'::jsonb),
    -- What the specialists' tools show for a help request or a resource search (20270108000000); null for other types.
    'desk', ops.desk_facts(_task),
    -- What the superadmin handed over (20270113000000), so an agent adds a step such as a second check only when it is needed.
    'handed', ops.handed_over(),
    -- What a check, a course question or a fault test reads besides its input.
    'source', ops.task_source(_task));
end$$;

-- ---------------------------------------------------------------------------
-- 6. Exam questions and help notes
-- ---------------------------------------------------------------------------
-- The saving part of public.staff_save_exam, without the question who is asking: its callers have settled that.
create or replace function ops.save_exam_questions(_exam_id uuid, _questions jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  _q jsonb; _i int := 0; _opts jsonb; _ids text[]; _correct text[]; _multi boolean; _points int; _status public.content_status;
begin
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

create or replace function public.staff_save_exam(_exam_id uuid, _questions jsonb)
returns integer
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.can_edit_exam(_exam_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return ops.save_exam_questions(_exam_id, _questions);
end$$;

create or replace function ops.effect_assessment_save(_task bigint, _edited jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _qs jsonb;
  _exam uuid;
  _n integer;
  _title text;
  _count integer;
  _e public.exams;
  _old jsonb;
  _new jsonb;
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
    _n := ops.save_exam_questions(_exam, _qs);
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
  elsif _t.input ->> 'kind' = 'pool' then
    select * into _e from public.exams e
     where e.id = (_t.input ->> 'exam_id')::uuid and e.course_id = (_t.input ->> 'course_id')::uuid;
    if _e.id is null then
      raise exception 'The exam no longer exists. Reject this draft.' using errcode = 'P0002';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('prompt', q.prompt, 'multi', q.multi, 'options', q.options,
                                                 'correct_option_ids', to_jsonb(q.correct_option_ids),
                                                 'explanation', q.explanation, 'points', q.points) order by q.position), '[]'::jsonb)
      into _old from public.exam_questions q where q.exam_id = _e.id;
    select coalesce(jsonb_agg(x.v order by x.ord), '[]'::jsonb) into _new
      from (select distinct on (ops.prompt_key(v ->> 'prompt')) v, ord
              from jsonb_array_elements(_qs) with ordinality n (v, ord)
             where ops.prompt_key(v ->> 'prompt') <> ''
               and not exists (select 1 from jsonb_array_elements(_old) o
                                where ops.prompt_key(o ->> 'prompt') = ops.prompt_key(n.v ->> 'prompt'))
             order by ops.prompt_key(v ->> 'prompt'), ord) x;
    if jsonb_array_length(_new) = 0 then
      raise exception 'Every one of these questions is in the exam already. Reject this draft.' using errcode = '55000';
    end if;
    if _e.status = 'draft' and not public.exam_has_attempts(_e.id) then
      -- A pool: learners keep getting as many questions per attempt as the exam had.
      update public.exams set questions_per_attempt = jsonb_array_length(_old), updated_at = now()
       where id = _e.id and questions_per_attempt is null and jsonb_array_length(_old) > 0;
      _n := ops.save_exam_questions(_e.id, _old || _new);
      return jsonb_build_object('exam_id', _e.id, 'added', jsonb_array_length(_new), 'questions', _n, 'status', 'draft',
                                'copy', false);
    end if;
    insert into public.exams (course_id, title, instructions_md, duration_minutes, pass_pct, max_attempts,
                              questions_per_attempt, shuffle_questions, shuffle_options, show_answers, status)
    values (_e.course_id, left(left(_e.title, 135) || ' (more questions)', 160), _e.instructions_md, _e.duration_minutes,
            _e.pass_pct, _e.max_attempts,
            least(200, greatest(1, coalesce(_e.questions_per_attempt, nullif(jsonb_array_length(_old), 0), jsonb_array_length(_new)))),
            _e.shuffle_questions, _e.shuffle_options, _e.show_answers, 'draft')
    returning id into _exam;
    _n := ops.save_exam_questions(_exam, _old || _new);
    return jsonb_build_object('exam_id', _exam, 'from_exam', _e.id, 'added', jsonb_array_length(_new), 'questions', _n,
                              'status', 'draft', 'copy', true);
  end if;
  raise exception 'Unknown assessment kind.' using errcode = '22023';
end$$;

create or replace function ops.effect_help_notes_save(_task bigint, _edited jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _n record;
  _saved integer := 0;
  -- Saved without the superadmin: the note keeps Sam's name, and never replaces one that is there.
  _alone boolean := coalesce(_edited ->> 'alone', '') = 'true';
begin
  select * into _t from ops.tasks where id = _task;
  for _n in
    select left(btrim(n ->> 'key'), 76) as key, left(btrim(n ->> 'question'), 300) as q, left(btrim(n ->> 'answer'), 1500) as a
      from jsonb_array_elements(coalesce(_t.input -> 'notes', '[]')) n
     where coalesce(n ->> 'key', '') ~ '^[a-z0-9][a-z0-9-]{1,70}$'
       and char_length(btrim(coalesce(n ->> 'answer', ''))) >= 20
       and (_edited is null or jsonb_typeof(_edited -> 'notes') is distinct from 'array'
            or exists (select 1 from jsonb_array_elements(_edited -> 'notes') e where e ->> 'key' = n ->> 'key'))
  loop
    continue when _alone and exists (select 1 from ops.memory m where m.scope = 'dept:student-success' and m.key = 'faq.' || _n.key);
    perform ops.memory_put('dept:student-success', 'faq.' || _n.key,
                           jsonb_build_object('text', format('Q: %s%sA: %s', _n.q, E'\n', _n.a)), _task,
                           case when _alone then 'agent:support-desk' else 'owner' end);
    _saved := _saved + 1;
  end loop;
  return jsonb_build_object('saved', _saved);
end$$;

-- ---------------------------------------------------------------------------
-- 7. Instructor checklists
-- ---------------------------------------------------------------------------
create or replace function ops.scan_instructors()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  _r record;
  _n integer := 0;
  -- Handed over, a checklist goes out by itself: then no test course, and one instructor hears from us once a week.
  _alone boolean := ops.policy_level('instructor.send') = 'sampled';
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
    continue when _alone and (ops.is_test_course(_r.title, null) or ops.instructor_told(_r.instructor_id, true));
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

-- ---------------------------------------------------------------------------
-- 8. Course questions
-- ---------------------------------------------------------------------------
-- An answer from an agent has its key instead of a person.
alter table public.course_replies add column if not exists by_agent text;
alter table public.course_replies alter column user_id drop not null;
alter table public.course_replies drop constraint if exists course_replies_author_check;
alter table public.course_replies add constraint course_replies_author_check check ((user_id is null) = (by_agent is not null) and (by_agent is null or by_agent = 'tutor'));

create or replace function public.discussion_thread(_thread_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare _uid uuid := auth.uid(); _t public.course_threads; _mod boolean; _author text;
begin
  select * into _t from public.course_threads where id = _thread_id;
  if _t.id is null or not public.discussion_can_join(_t.course_id, _uid) then
    raise exception 'question not found' using errcode = 'P0002';
  end if;
  _mod := public.can_edit_course(_t.course_id, _uid);
  if _t.hidden and not _mod then raise exception 'question not found' using errcode = 'P0002'; end if;
  select public.review_author_label(p.full_name) into _author from public.profiles p where p.id = _t.user_id;
  return jsonb_build_object(
    'can_moderate', _mod,
    'thread', jsonb_build_object('id', _t.id, 'course_id', _t.course_id, 'title', _t.title, 'body', _t.body,
                                 'status', _t.status, 'pinned', _t.pinned, 'hidden', _t.hidden, 'author', _author,
                                 'mine', _t.user_id = _uid, 'created_at', _t.created_at),
    'replies', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'body', r.body, 'by_staff', r.by_staff, 'by_agent', r.by_agent, 'hidden', r.hidden,
                                          'author', case when r.by_agent is null then public.review_author_label(p.full_name) end,
                                          'mine', coalesce(r.user_id = _uid, false),
                                          'created_at', r.created_at) order by r.created_at)
        from public.course_replies r left join public.profiles p on p.id = r.user_id
       where r.thread_id = _thread_id and (_mod or not r.hidden)), '[]'::jsonb));
end$$;

create or replace function public.discussion_reply(_thread_id uuid, _body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare _uid uuid := auth.uid(); _t public.course_threads; _staff boolean; _id uuid;
begin
  select * into _t from public.course_threads where id = _thread_id for update;
  if _t.id is null or not public.discussion_can_join(_t.course_id, _uid) then
    raise exception 'question not found' using errcode = 'P0002';
  end if;
  _staff := public.can_edit_course(_t.course_id, _uid);
  if _t.hidden and not _staff then raise exception 'question not found' using errcode = 'P0002'; end if;
  _body := btrim(coalesce(_body, ''));
  if char_length(_body) not between 2 and 4000 then raise exception 'the reply needs 2 to 4000 characters' using errcode = '22023'; end if;
  if (select count(*) from public.course_replies where user_id = _uid and created_at > now() - interval '1 day') >= 50 then
    raise exception 'you have replied 50 times today; please wait until tomorrow' using errcode = '54000';
  end if;
  insert into public.course_replies (thread_id, user_id, body, by_staff) values (_thread_id, _uid, _body, _staff)
  returning id into _id;
  update public.course_threads
     set reply_count = reply_count + 1, last_activity_at = now(), updated_at = now(),
         status = case when _staff then 'answered'
                       -- Ada's answer didn't settle it: the question goes back to the instructor.
                       when _t.user_id = _uid and exists (select 1 from public.course_replies r where r.thread_id = _thread_id and r.by_agent is not null)
                         then 'open'
                       else status end
   where id = _thread_id;
  if _staff and _t.user_id <> _uid and to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is not null then
    perform notify.enqueue('discussion-answered:' || _id, 'learn.discussion_answered', 'email', p.email, 'discussion_answered',
                           jsonb_build_object('fullName', p.full_name, 'title', _t.title, 'courseSlug', c.slug,
                                              'threadId', _t.id::text))
       from public.profiles p, public.courses c
      where p.id = _t.user_id and c.id = _t.course_id and p.email is not null;
  end if;
  return _id;
end$$;

create or replace function ops.effect_discussion_reply(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _d public.course_threads;
  _body text;
  _id uuid;
begin
  select * into _t from ops.tasks where id = _task;
  select * into _d from public.course_threads where id = (_t.input ->> 'thread_id')::uuid for update;
  if _d.id is null or _d.hidden or _d.status <> 'open'
     or exists (select 1 from public.course_replies r where r.thread_id = _d.id and (r.by_staff or r.by_agent is not null)) then
    raise exception 'The question is answered, hidden or gone. Reject this draft.' using errcode = '55000';
  end if;
  _body := btrim(coalesce(nullif(btrim(coalesce(_edited ->> 'draft', '')), ''), _t.input ->> 'draft', ''));
  if char_length(_body) not between 20 and 4000 then
    raise exception 'The answer must be 20 to 4,000 characters.' using errcode = '22023';
  end if;
  insert into public.course_replies (thread_id, by_agent, body) values (_d.id, 'tutor', _body) returning id into _id;
  update public.course_threads
     set reply_count = reply_count + 1, status = 'answered', last_activity_at = now(), updated_at = now()
   where id = _d.id;
  perform notify.enqueue('discussion-answered:' || _id, 'learn.discussion_answered', 'email', p.email, 'discussion_answered',
                         jsonb_build_object('fullName', p.full_name, 'title', _d.title, 'courseSlug', c.slug, 'threadId', _d.id::text, 'by', 'tutor'))
     from public.profiles p, public.courses c
    where p.id = _d.user_id and c.id = _d.course_id and p.email is not null;
  return jsonb_build_object('reply_id', _id, 'thread_id', _d.id, 'edited', _body is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

-- New questions for Ada, once each. Only while this is handed over: otherwise the instructor answers, as before.
create or replace function ops.scan_discussions()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
  _n integer := 0;
begin
  if ops.policy_level('discussion.reply') <> 'sampled' then
    return 0;
  end if;
  -- A person asked, so the work starts with them on Agent activity.
  perform set_config('ops.actor', 'user', true);
  for _r in
    select t.id, t.course_id, c.title as course_title
      from public.course_threads t join public.courses c on c.id = t.course_id
     where t.status = 'open' and not t.hidden and c.status = 'published' and t.created_at > now() - interval '14 days'
       and not public.can_edit_course(t.course_id, t.user_id)
       and not exists (select 1 from public.course_replies r where r.thread_id = t.id and (r.by_staff or r.by_agent is not null))
       and not exists (select 1 from ops.tasks k where k.idem_key = 'discussion:' || t.id)
       -- Money, marks, complaints and the like are not for an agent to answer in front of the class.
       and ops.help_critical('course', false, t.title || E'\n' || t.body) is null
     order by t.created_at
     limit 10
  loop
    _n := _n + ops.acad_new_task('discussion.answer', jsonb_build_object(
      'thread_id', _r.id, 'course_id', _r.course_id, 'course_title', left(_r.course_title, 120)), 'discussion:' || _r.id);
  end loop;
  return _n;
end$$;
insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('course-questions', 'tutor', 'scan_discussions', 10,
   'Open questions in course discussions, for Ada to answer from the lessons. Finds nothing until course questions are handed over.')
on conflict (key) do update set agent = excluded.agent, fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;

-- ---------------------------------------------------------------------------
-- 9. Site faults
-- ---------------------------------------------------------------------------
create or replace function ops.effect_fault_reply(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _reply text;
begin
  select * into _t from ops.tasks where id = _task;
  _reply := btrim(coalesce(nullif(btrim(coalesce(_edited ->> 'draft', '')), ''), _t.input ->> 'draft', ''));
  if char_length(_reply) not between 20 and 4000 then
    raise exception 'The reply must be 20 to 4,000 characters.' using errcode = '22023';
  end if;
  perform ops.help_save_answer((_t.input ->> 'ticket_id')::uuid, _reply, _t.input ->> 'category', _task::text);
  return jsonb_build_object('reply_sent', _reply, 'edited', _reply is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

create or replace function ops.auto_blocked(_action text, _user uuid, _mail bigint)
returns text
language sql
stable security definer
set search_path = ''
as $$
  select case
    when ops.policy_level(_action) not in ('sampled', 'alone') then 'You approve every reply of this kind.'
    -- Replies only: a filed report or a saved draft uses up nobody's reply.
    when (select count(*) from ops.auto_sent a where a.action in ('help.reply_facts', 'mail.send', 'admissions.send', 'fault.reply')
                                                 and a.sent_at > now() - interval '24 hours') >= 100
      then 'Today''s limit of 100 replies without you is used.'
    when _user is not null and (select count(*) from ops.auto_sent a where a.user_id = _user and a.action <> 'discussion.reply' and a.sent_at > now() - interval '24 hours') >= 5
      then 'This person already got 5 replies today.'
    when _mail is not null and (select count(*) from ops.auto_sent a join ops.mail_in x on x.id = a.mail_id
                                 where x.from_email = (select m.from_email from ops.mail_in m where m.id = _mail)
                                   and a.sent_at > now() - interval '24 hours') >= 3
      then 'This address already got 3 replies today.'
  end;
$$;

-- ---------------------------------------------------------------------------
-- 10. The switches, the record and the marks
-- ---------------------------------------------------------------------------
create or replace function public.ops_owner_hand_over(_action text, _on boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _from text;
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change this.' using errcode = '42501';
  end if;
  if _on is null or _action is null or not (_action = any (ops.hand_over_actions())) then
    raise exception 'That can''t be handed over here.' using errcode = '22023';
  end if;
  select level into _from from ops.action_policy where action = _action for update;
  update ops.action_policy set level = case when _on then 'sampled' else 'ask' end where action = _action;
  perform public.write_audit('ops.hand_over', 'action_policy', _action, jsonb_build_object('level', _from),
                             jsonb_build_object('level', case when _on then 'sampled' else 'ask' end));
end$$;

create or replace function public.ops_admin_hand_overs()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'on', coalesce((select jsonb_agg(p.action) from ops.action_policy p where p.action = any (ops.hand_over_actions()) and p.level = 'sampled'), '[]'::jsonb),
    'stopped', ops.stopped(),
    -- Agents that are off or stopped: their part waits, whatever the switches say.
    'away', coalesce((select jsonb_agg(a.key order by a.key) from ops.agents a where not (a.built and a.enabled and a.stopped_at is null)), '[]'::jsonb),
    'counts', coalesce((select jsonb_object_agg(x.action, jsonb_build_object('done', x.done, 'wrong', x.wrong))
                          from (select a.action, count(*)::int as done, (count(*) filter (where a.verdict = 'wrong'))::int as wrong
                                  from ops.auto_sent a where a.action = any (ops.hand_over_actions()) and a.sent_at > now() - interval '30 days'
                                 group by a.action) x), '{}'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'action', a.action, 'title', coalesce(t.input #>> '{owner_brief,title}', p.label), 'text', a.reply,
               'done_at', a.sent_at, 'verdict', a.verdict,
               'sections', case when a.action = 'owner.report' then coalesce(t.input -> 'sections', '[]'::jsonb) else '[]'::jsonb end,
               'href', case a.action
                 when 'assessment.draft' then '/instructor/courses/' || (t.input ->> 'course_id') || '/exams/' || (t.output ->> 'exam_id')
                 when 'discussion.reply' then (select '/dashboard/courses/' || c.slug || '/discussion/' || (t.input ->> 'thread_id')
                                                 from public.courses c where c.id::text = t.input ->> 'course_id')
                 when 'fault.reply' then '/admin/help' end) order by a.sent_at desc)
        from (select * from ops.auto_sent s where s.action = any (ops.hand_over_actions()) order by s.sent_at desc limit 30) a
        join ops.action_policy p on p.action = a.action
        left join ops.tasks t on t.id = a.task_id), '[]'::jsonb));
end$$;

create or replace function public.ops_owner_auto_mark(_id bigint, _verdict text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _a ops.auto_sent;
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change this.' using errcode = '42501';
  end if;
  if _verdict is null or _verdict not in ('right', 'wrong') then
    raise exception 'Choose right or wrong.' using errcode = '22023';
  end if;
  select * into _a from ops.auto_sent where id = _id for update;
  if _a.id is null then
    raise exception 'That reply no longer exists.' using errcode = 'P0002';
  end if;
  update ops.auto_sent set verdict = _verdict, verdict_at = now() where id = _id;
  if _verdict = 'wrong' then
    update ops.action_policy set level = 'ask' where action = _a.action and level <> 'ask';
    update ops.tickets set status = 'open', answered_at = null, updated_at = now() where id = _a.ticket_id and status = 'answered';
    perform ops.hand_over_undo(_a.action, _a.task_id);
  end if;
  perform public.write_audit('ops.auto_marked', 'auto_sent', _id::text, jsonb_build_object('verdict', _a.verdict),
                             jsonb_build_object('verdict', _verdict, 'action', _a.action));
end$$;

create or replace function public.ops_admin_operations()
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  _since timestamptz := now() - interval '30 days';
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'levels', (select jsonb_object_agg(p.action, p.level) from ops.action_policy p
                where p.action in ('help.reply_facts', 'mail.send', 'admissions.send')),
    'stopped', ops.stopped(),
    'mailbox', (select jsonb_build_object('enabled', m.enabled, 'last_ok_at', m.last_ok_at, 'last_error', m.last_error) from ops.mail_settings m),
    'onboarding', (
      with p as (
        select p.id from public.profiles p
         where p.created_at > _since and p.email::text !~ '\+aa-'
           and not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role in ('admin', 'instructor')))
      select jsonb_build_object(
        'signed_up', count(*),
        'welcomed', count(*) filter (where exists (select 1 from notify.outbox o where o.idempotency_key = 'welcome:' || p.id and o.status = 'sent')),
        'suggested', count(*) filter (where exists (select 1 from notify.outbox o where o.template = 'admissions_suggestion' and o.payload ->> 'userId' = p.id::text)
                                         or exists (select 1 from ops.tasks t where t.type = 'admissions.send' and t.state = 'approved' and t.input ->> 'user_id' = p.id::text)
                                         or exists (select 1 from ops.auto_sent a where a.action = 'admissions.send' and a.user_id = p.id)),
        'joined_course', count(*) filter (where exists (select 1 from public.enrollments e where e.user_id = p.id)),
        'did_lesson', count(*) filter (where exists (select 1 from public.lesson_progress l where l.user_id = p.id and l.completed_at is not null)))
        from p),
    'help', (select jsonb_build_object(
        'received', count(*), 'by_email', count(*) filter (where t.channel = 'email'),
        'open', count(*) filter (where t.status = 'open'),
        'answered', count(*) filter (where t.status = 'answered'),
        'answered_alone', (select count(*) from ops.auto_sent a where a.action = 'help.reply_facts' and a.sent_at > _since))
        from ops.tickets t where t.created_at > _since),
    'mail', (select jsonb_build_object(
        'read', count(*), 'ticket', count(*) filter (where m.outcome = 'ticket'), 'question', count(*) filter (where m.outcome = 'question'),
        'ignored', count(*) filter (where m.outcome = 'ignored'), 'unverified', count(*) filter (where m.outcome = 'unverified'),
        'over_limit', count(*) filter (where m.outcome = 'over_limit'),
        'answered_alone', (select count(*) from ops.auto_sent a where a.action = 'mail.send' and a.sent_at > _since))
        from ops.mail_in m where m.created_at > _since),
    'payments', jsonb_build_object(
        'questions', (select count(*) from ops.tasks t where t.type = 'payment.answer' and t.created_at > _since),
        'open_orders', (select count(*) from public.orders o where o.status = 'created' and o.expires_at > now()),
        'paid', (select count(*) from public.orders o where o.status = 'paid' and o.paid_at > _since),
        'paid_not_opened', (select count(*) from public.orders o where o.status = 'paid'
                              and not exists (select 1 from public.enrollments e where e.user_id = o.user_id and e.course_id = o.course_id))),
    'emails', (select jsonb_build_object('sent', count(*) filter (where o.status = 'sent'),
                                         'waiting', count(*) filter (where o.status in ('pending', 'processing')),
                                         'failed', count(*) filter (where o.status = 'dead'))
                 from notify.outbox o where o.created_at > _since),
    'waiting_for_you', (select coalesce(jsonb_object_agg(x.type, x.n), '{}'::jsonb)
                          from (select t.type, count(*) as n from ops.tasks t where t.state = 'awaiting_owner'
                                   and t.type in ('support.send', 'mail.send', 'admissions.send', 'safety.hold') group by t.type) x),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'reply', a.reply, 'sent_at', a.sent_at, 'verdict', a.verdict,
                                                            'subject', coalesce(k.subject, m.subject)) order by a.sent_at desc)
                          from (select * from ops.auto_sent where action in ('help.reply_facts', 'mail.send', 'admissions.send')
                                 order by sent_at desc limit 20) a
                          left join ops.tickets k on k.id = a.ticket_id left join ops.mail_in m on m.id = a.mail_id), '[]'::jsonb));
end$$;

create or replace function ops.audit_run()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  _r jsonb;
  _n integer;
begin
  select jsonb_build_object(
    -- An outward task that was carried out without the superadmin of the time (or with no decision at all).
    'outward_without_owner', (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                               where y.outward and t.state in ('approved', 'rejected', 'sent_back')
                                 and (t.decided_by is null or t.decided_at is null)
                                 -- Sent by the superadmin's policy: the grant is on record.
                                 and not exists (select 1 from ops.help_checks c where c.task_id = t.id and c.covered
                                                  and c.test_id is not null and c.auto_sent_at is not null))
                            + (select count(*)::int from ops.tasks t where t.state = 'handled'
                                and not exists (select 1 from ops.auto_sent a where a.task_id = t.id)),
    -- Reported only: work the agents carried out because the superadmin handed it over, in the last 7 days.
    'handed_over', (select count(*)::int from ops.tasks t where t.state = 'handled' and t.updated_at > now() - interval '7 days'),
    -- Reported only: help replies the policy sent in the last 7 days.
    'help_sent_by_policy', (select count(*)::int from ops.help_checks c where c.auto_sent_at > now() - interval '7 days'),
    -- Running past the claim by more than an hour, or queued for over two days while the agent is on.
    'stuck_running', (select count(*)::int from ops.tasks t where t.state = 'running' and t.lease_until < now() - interval '1 hour'),
    'stuck_queued', (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                       join ops.agents a on a.key = y.agent
                      where t.state = 'queued' and t.created_at < now() - interval '2 days'
                        and a.enabled and a.stopped_at is null),
    -- Waiting for the owner for more than 7 days (reported, not a rule break).
    'waiting_long', (select count(*)::int from ops.tasks t where t.state = 'awaiting_owner' and t.created_at < now() - interval '7 days'),
    -- Agent memory with no source task.
    'memory_untraced', (select count(*)::int from ops.memory m where m.written_by <> 'owner' and m.source_task is null),
    -- A task with no history row.
    'tasks_without_history', (select count(*)::int from ops.tasks t
                               where not exists (select 1 from ops.task_events e where e.task_id = t.id)),
    -- Reported only.
    'agents_on_not_built', (select count(*)::int from ops.agents a where a.enabled and not a.built),
    'failed_last_week', (select count(*)::int from ops.tasks t where t.state = 'failed' and t.updated_at > now() - interval '7 days'),
    'outward_waiting', (select count(*)::int from ops.tasks t where t.state = 'awaiting_owner')
  ) into _r;
  _n := (_r ->> 'outward_without_owner')::int + (_r ->> 'stuck_running')::int + (_r ->> 'stuck_queued')::int
      + (_r ->> 'memory_untraced')::int + (_r ->> 'tasks_without_history')::int;
  update ops.settings set last_audit = _r || jsonb_build_object('problems', _n), last_audit_at = now() where id;
  return _n;
end$$;

create or replace function ops.desk_verdict(_kind text, _id text)
returns text
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  _s text;
begin
  _s := case _kind
    when 'task' then (select t.state from ops.tasks t where t.id = _id::bigint)
    when 'plan' then (select p.status from ops.plans p where p.id = _id::uuid)
    when 'post' then (select b.status from content.brand_posts b where b.id = _id::uuid)
    when 'video' then (select v.status from content.videos v where v.id = _id::uuid)
    when 'tutor' then (select q.status from learn.questions q where q.id = _id::uuid)
    when 'draft' then (select d.status from learn.drafts d where d.id = _id::uuid)
    when 'review' then (select r.status from public.course_reviews r where r.id = _id::uuid)
    when 'ticket' then (select case k.status when 'closed' then 'rejected' else k.status end from ops.tickets k where k.id = _id::uuid)
    when 'payout' then (select p.status from public.payouts p where p.id = _id::uuid) end;
  return case
    when _s is null or _s = 'cancelled' then 'gone'
    when _s in ('approved', 'publishing', 'published', 'answered', 'accepted', 'paid', 'handled') then 'yes'
    when _s = 'failed' then case when _kind in ('post', 'video') then 'yes' else 'gone' end
    when _s in ('rejected', 'hidden') or (_s = 'closed' and _kind = 'tutor') then 'no'
    when _s = 'review' and _kind in ('post', 'plan') then 'expired'
    else 'changed' end;
end$$;

-- ---------------------------------------------------------------------------
-- 11. Agent activity: what reaches the superadmin, and what the agents lacked
-- ---------------------------------------------------------------------------
-- Requests the agents could not answer, by kind, and the superadmin's own notes on them: where a tool or a fact is missing.
create or replace function ops.tool_gaps(_since timestamptz)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'kinds', coalesce((select jsonb_agg(jsonb_build_object('kind', x.kind, 'n', x.n, 'waiting', x.waiting, 'last_at', x.last_at) order by x.n desc, x.kind)
                         from (select coalesce(t.input ->> 'category', 'other') as kind, count(*)::int as n,
                                      (count(*) filter (where t.state = 'awaiting_owner'))::int as waiting, max(t.created_at) as last_at
                                 from ops.tasks t where t.type = 'support.open' and t.created_at >= _since group by 1) x), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('at', x.decided_at, 'type', x.type, 'note', left(x.owner_note, 300)) order by x.decided_at desc)
                         from (select t.decided_at, t.type, t.owner_note from ops.tasks t
                                where t.type in ('support.open', 'support.send', 'fault.reply') and t.owner_note is not null and t.decided_at >= _since
                                order by t.decided_at desc limit 5) x), '[]'::jsonb));
$$;
create or replace function ops.tool_gaps_text()
returns text
language sql stable security definer
set search_path = ''
as $$
  select coalesce(nullif(concat_ws(E'\n',
           (select string_agg(format('- %s: %s request(s) went to you', k ->> 'kind', k ->> 'n'), E'\n') from jsonb_array_elements(g.j -> 'kinds') k),
           (select string_agg(format('- Your note: %s', n ->> 'note'), E'\n') from jsonb_array_elements(g.j -> 'notes') n)), ''),
         'Nothing. They answered every request they got.')
    from (select ops.tool_gaps(now() - interval '7 days') as j) g;
$$;

create or replace function ops.activity_tasks(_since timestamptz)
returns TABLE(id bigint, type text, state text, agent text, outward boolean, giver text, created_at timestamptz, started_at timestamptz, ended_at timestamptz, last_start timestamptz, tries integer, slips integer, output jsonb)
language sql
stable security definer
set search_path = ''
as $$
  select t.id, t.type, t.state, y.agent, y.outward,
         case
           when p.id is not null then case when py.outward then 'owner' else py.agent end
           when c.actor = 'user' then 'person'
           when c.actor = 'owner' then 'owner'
           when c.actor like 'agent:%' and substr(c.actor, 7) is distinct from y.agent then substr(c.actor, 7)
           else 'schedule'
         end,
         t.created_at, e.started_at, e.ended_at, e.last_start, coalesce(e.tries, 0), coalesce(e.slips, 0), t.output
    from ops.tasks t
    join ops.task_types y on y.key = t.type
    left join ops.tasks p on p.id = t.parent_id
    left join ops.task_types py on py.key = p.type
    left join lateral (select v.actor from ops.task_events v where v.task_id = t.id and v.kind = 'created' order by v.id limit 1) c on true
    left join lateral (
      select min(v.at) filter (where v.to_state = 'running') as started_at,
             max(v.at) filter (where v.to_state = 'running') as last_start,
             max(v.at) filter (where v.to_state in ('done', 'failed', 'cancelled', 'approved', 'rejected', 'sent_back', 'handled')) as ended_at,
             (count(*) filter (where v.to_state = 'running'))::int as tries,
             (count(*) filter (where v.from_state = 'running' and v.to_state in ('queued', 'failed')))::int as slips
        from ops.task_events v where v.task_id = t.id and v.kind = 'moved') e on true
   where t.created_at >= _since;
$$;

create or replace function public.ops_admin_activity(_days integer default 7)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  _n integer := least(greatest(coalesce(_days, 7), 1), 30);
  _since timestamptz := now() - make_interval(days => _n);
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    with t as materialized (select * from ops.activity_tasks(_since)),
    flow as (
      select t.giver, coalesce(t.agent, 'owner') as taker, count(*)::int as n,
             (count(*) filter (where case when t.outward then t.state = 'awaiting_owner' else t.started_at is null end))::int as waiting,
             round(percentile_cont(0.5) within group (order by extract(epoch from
               case when t.outward then t.ended_at else t.started_at end - t.created_at)))::int as wait_s
        from t group by 1, 2),
    worked as (
      select t.agent, (count(*) filter (where t.state = 'done'))::int as done,
             (count(*) filter (where t.state = 'failed'))::int as failed,
             (count(*) filter (where t.state in ('queued', 'running')))::int as open,
             (count(*) filter (where t.state = 'done' and t.tries = 1))::int as first_try,
             sum(t.slips)::int as slips,
             (count(*) filter (where t.output ? 'skipped'))::int as skipped,
             round(percentile_cont(0.5) within group (order by extract(epoch from t.started_at - t.created_at)))::int as wait_s,
             round(percentile_cont(0.5) within group (order by extract(epoch from t.ended_at - t.last_start))
                     filter (where t.state = 'done'))::int as work_s
        from t where t.agent is not null group by 1),
    checked as (
      -- What the Quality gate said about each writer's drafts.
      select t.giver as agent, (count(*) filter (where t.output ->> 'passed' = 'true'))::int as passed,
             (count(*) filter (where t.output ->> 'passed' = 'false'))::int as sent_back
        from t where t.agent = 'quality-gate' and t.state = 'done' group by 1),
    decided as (
      select t.type, t.giver,
             (count(*) filter (where t.state = 'approved' and coalesce(t.output ->> 'edited', '') <> 'true'))::int as as_is,
             (count(*) filter (where t.state = 'approved' and t.output ->> 'edited' = 'true'))::int as edited,
             (count(*) filter (where t.state = 'rejected'))::int as rejected,
             (count(*) filter (where t.state = 'sent_back'))::int as sent_back,
             (count(*) filter (where t.state = 'awaiting_owner'))::int as waiting,
             (count(*) filter (where t.state = 'handled'))::int as handled
        from t where t.outward group by 1, 2),
    runs as (
      select r.agent_key, count(*)::int as runs, (count(*) filter (where r.ok = false))::int as failed, coalesce(sum(r.items), 0)::int as items
        from ops.agent_runs r where r.started_at >= _since group by 1),
    reads as (
      select y.agent, array_agg(distinct s order by s) as scopes
        from ops.task_types y, unnest(y.memory_read) s where y.agent is not null group by 1)
    select jsonb_build_object(
      'days', _n,
      'totals', jsonb_build_object(
        -- Pieces of work: chains that began in the window, counted by their first task.
        'started', (select count(*) from t where t.giver in ('person', 'schedule')),
        'from_people', (select count(*) from t where t.giver = 'person'),
        'steps', (select count(*) from t where t.state = 'done'),
        'handed_on', (select count(*) from t where t.giver not in ('person', 'schedule', 'owner') and not t.outward),
        'to_owner', (select count(*) from t where t.outward),
        'owner_wait_s', (select round(percentile_cont(0.5) within group (order by extract(epoch from t.ended_at - t.created_at)))::int
                           from t where t.outward and t.ended_at is not null),
        'alone', (select count(*) from ops.auto_sent s where s.sent_at >= _since)
                 + (select count(*) from t where t.type = 'support.answer' and t.output ->> 'sent' = 'true')),
      'stuck', coalesce((select jsonb_agg(to_jsonb(s) order by s.since) from ops.activity_stuck() s), '[]'::jsonb),
      'flow', coalesce((select jsonb_agg(to_jsonb(f) order by f.n desc, f.giver, f.taker) from flow f), '[]'::jsonb),
      'decided', coalesce((select jsonb_agg(to_jsonb(d) order by d.type, d.giver) from decided d), '[]'::jsonb),
      'gaps', ops.tool_gaps(_since),
      'agents', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'key', a.key, 'name', a.name, 'department', a.department, 'on', a.built and a.enabled and a.stopped_at is null,
                 'stopped_at', a.stopped_at, 'waiting_on', a.waiting_on, 'last_run_at', a.last_run_at,
                 'work', to_jsonb(w) - 'agent', 'checked', to_jsonb(c) - 'agent', 'runs', to_jsonb(r) - 'agent_key',
                 'reads', coalesce(to_jsonb(m.scopes), '[]'::jsonb)) order by a.position)
          from ops.agents a
          left join worked w on w.agent = a.key
          left join checked c on c.agent = a.key
          left join runs r on r.agent_key = a.key
          left join reads m on m.agent = a.key), '[]'::jsonb)));
end$$;

create or replace function public.ops_admin_traces(_days integer default 7, _agent text default NULL::text, _limit integer default 20)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  _since timestamptz := now() - make_interval(days => least(greatest(coalesce(_days, 7), 1), 30));
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((
    with roots as (
      select t.root_id, max(t.updated_at) as last_at, min(t.created_at) as first_at
        from ops.tasks t join ops.task_types y on y.key = t.type
       where t.root_id in (select r.root_id from ops.tasks r where r.updated_at >= _since)
       group by t.root_id
      having _agent is null or bool_or(y.agent = _agent)
       order by max(t.updated_at) desc
       limit least(greatest(coalesce(_limit, 20), 1), 50))
    select jsonb_agg(jsonb_build_object(
             'root', r.root_id, 'first_at', r.first_at, 'last_at', r.last_at,
             'course', (select left(coalesce(q.input ->> 'course_title', ''), 120) from ops.tasks q where q.id = r.root_id),
             'steps', (
               select jsonb_agg(jsonb_build_object(
                        'id', s.id, 'parent', s.parent_id, 'type', s.type, 'agent', y.agent, 'outward', y.outward, 'state', s.state,
                        'created_at', s.created_at, 'started_at', e.started_at, 'ended_at', e.ended_at,
                        'tries', coalesce(e.tries, 0), 'errors', coalesce(e.errors, '[]'::jsonb),
                        'prompt', s.output #>> '{_meta,prompt}', 'model', s.output #>> '{_meta,model}', 'persona', s.output #>> '{_meta,persona}',
                        'memory', coalesce(e.memory, '[]'::jsonb),
                        -- Results only, by name: never a reply, a request or anything else a person wrote.
                        'result', (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb)
                                     from jsonb_each(case when jsonb_typeof(s.output) = 'object' then s.output else '{}'::jsonb end) k
                                    where k.key in ('category', 'urgent', 'method', 'label', 'held', 'confident', 'handed_over', 'tools', 'passed',
                                                    'findings', 'decision', 'why', 'edited', 'sent', 'skipped', 'questions', 'dropped', 'waits', 'tested', 'covered', 'notes', 'saved')))
                      order by s.id)
                 from ops.tasks s
                 join ops.task_types y on y.key = s.type
                 left join lateral (
                   select min(v.at) filter (where v.to_state = 'running') as started_at,
                          max(v.at) filter (where v.to_state in ('done', 'failed', 'cancelled', 'approved', 'rejected', 'sent_back', 'handled')) as ended_at,
                          (count(*) filter (where v.to_state = 'running'))::int as tries,
                          jsonb_agg(left(v.detail ->> 'error', 200) order by v.id)
                            filter (where v.from_state = 'running' and v.to_state in ('queued', 'failed') and v.detail ? 'error') as errors,
                          jsonb_agg((v.detail ->> 'scope') || ' / ' || (v.detail ->> 'key') order by v.id) filter (where v.kind = 'memory') as memory
                     from ops.task_events v where v.task_id = s.id) e on true
                where s.root_id = r.root_id)) order by r.last_at desc)
      from roots r), '[]'::jsonb);
end$$;

create or replace function ops.morning_report(_day date, _plan jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  _done integer;
  _failed integer;
  _paused integer;
  _missed integer;
  _waiting integer;
  _depts text;
  _agents text;
  _keys text;
  _hub text;
  _cap text := ops.hub_capacity_text();
  _desk text;
  _plan_text text;
  _top jsonb;
  _risk text;
  _summary text;
begin
  -- Per department: agent tasks done and failed, and agent runs, in the last 24 hours.
  select coalesce(sum(x.done), 0), coalesce(sum(x.failed), 0),
         string_agg(format('%s: %s done, %s failed (%s runs, %s failed)', x.name, x.done, x.failed, x.runs, x.runs_failed),
                    E'\n' order by x.position)
    into _done, _failed, _depts
    from (select d.name, d.position,
                 (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                   where y.department = d.key and not y.outward and t.state = 'done' and t.updated_at > now() - interval '24 hours') as done,
                 (select count(*)::int from ops.tasks t join ops.task_types y on y.key = t.type
                   where y.department = d.key and not y.outward and t.state = 'failed' and t.updated_at > now() - interval '24 hours') as failed,
                 (select count(*)::int from ops.agent_runs r join ops.agents a on a.key = r.agent_key
                   where a.department = d.key and r.started_at > now() - interval '24 hours') as runs,
                 (select count(*)::int from ops.agent_runs r join ops.agents a on a.key = r.agent_key
                   where a.department = d.key and r.started_at > now() - interval '24 hours' and r.ok = false) as runs_failed
            from ops.departments d) x;

  -- Agents that stopped themselves after failing, and agents switched off.
  select count(*) filter (where a.stopped_at is not null)::int,
         count(*) filter (where x.state = 'missed')::int,
         string_agg(format('- %s (%s): %s', coalesce(a.persona, a.name), a.name,
                           case x.state
                             when 'stopped' then format('stopped %s ago after failing: %s', ops.age_words(a.stopped_at),
                                                        coalesce(left(a.last_error, 200), 'no error recorded'))
                             when 'off' then 'switched off'
                             when 'waits' then 'waits: ' || a.waiting_on
                             when 'ran' then format('%s run(s)%s%s%s', x.runs,
                                                    case when x.failed > 0 then format(', %s failed', x.failed) else '' end,
                                                    case when x.items > 0 then format(', %s item(s) done', x.items) else '' end,
                                                    case when x.standing > 0 then format(', %s standing task(s)', x.standing) else '' end)
                             when 'checked' then 'checked, nothing to do'
                             when 'on-call' then 'on duty, nothing came in'
                             when 'weekly' then 'on duty, its weekly run is not due'
                             else 'did not run, though it should run every day' end),
                    E'\n' order by d.position, a.position)
    into _paused, _missed, _agents
    from ops.agents a
    join ops.departments d on d.key = a.department
    cross join lateral (
      select r.runs, r.failed, r.items, s.standing,
             case when a.stopped_at is not null then 'stopped'
                  when not a.enabled then 'off'
                  when a.waiting_on is not null then 'waits'
                  when r.runs > 0 then 'ran'
                  when exists (select 1 from ops.scanners s where s.agent = a.key and s.last_error is null
                                and s.last_run_at > now() - interval '24 hours') then 'checked'
                  when a.duty = 'on-call' then 'on-call'
                  when a.duty = 'weekly' then 'weekly'
                  else 'missed' end as state
        from (select count(*)::int as runs, count(*) filter (where ar.ok = false)::int as failed,
                     coalesce(sum(ar.items), 0)::int as items
                from ops.agent_runs ar where ar.agent_key = a.key and ar.started_at > now() - interval '24 hours') r,
             (select count(*)::int as standing from ops.tasks t join ops.task_types y on y.key = t.type
               where y.agent = a.key and t.state = 'done' and t.input ? 'standing'
                 and t.updated_at > now() - interval '24 hours') s) x
   where a.built;

  -- Agents that wait for a key or a model route (what the worker reported), and agents whose tasks sit queued.
  select string_agg(x.line, E'\n' order by x.ord, x.pos)
    into _keys
    from (select 1 as ord, a.position as pos,
                 format('- %s waits: %s (since %s ago)', a.name, a.waiting_on, ops.age_words(a.waiting_since)) as line
            from ops.agents a where a.built and a.enabled and a.waiting_on is not null
          union all
          select 2, a.position, format('- %s has %s task(s) queued for over a day', a.name, q.n)
            from (select y.agent, count(*)::int as n from ops.tasks t join ops.task_types y on y.key = t.type
                   where t.state = 'queued' and t.created_at < now() - interval '24 hours' and y.agent is not null
                   group by y.agent) q
            join ops.agents a on a.key = q.agent
           where a.enabled and a.stopped_at is null and a.waiting_on is null) x;

  -- Hub use yesterday (the hub's UTC day that ended at 05:30 IST) against each team's share.
  select string_agg(format('%s: %s of %s calls%s', b.label, coalesce(s.calls, 0), b.daily_calls,
                           case when b.daily_calls > 0 then format(' (%s%%)', round(coalesce(s.calls, 0) * 100.0 / b.daily_calls)) else '' end),
                    E'\n' order by b.live desc, b.daily_calls desc, b.team)
    into _hub
    from ops.llm_budgets b
    left join ops.llm_spend s on s.team = b.team and s.day = ops.llm_today() - 1;

  -- What waits on the owner: by kind, oldest first.
  select string_agg(format('- %s: %s (oldest %s)', x.type, x.n, ops.age_words(x.oldest)), E'\n' order by x.oldest)
    into _desk
    from (select t.type, sum(1)::int as n, min(t.created_at) as oldest
            from ops.tasks t where t.state = 'awaiting_owner' and t.idem_key <> 'morning-report:' || _day
           group by t.type) x;
  _waiting := coalesce((select count(*)::int from ops.tasks t
                         where t.state = 'awaiting_owner' and t.idem_key <> 'morning-report:' || _day), 0);

  -- Today's plan and last night's top-up.
  select r.summary into _top from ops.day_runs r where r.day = _day and r.kind = 'top-up';
  _plan_text := concat_ws(E'\n',
    case when _plan is null then 'No plan today (the stop switch is on, or the planner did not run).'
         else format('Reviews queued: %s. Exam question batches queued: %s.',
                     coalesce(nullif((select string_agg(v, ', ') from jsonb_array_elements_text(_plan -> 'reviews') v), ''), 'none'),
                     coalesce(nullif((select string_agg(v, ', ') from jsonb_array_elements_text(_plan -> 'pool') v), ''), 'none')) end,
    case when _plan ? 'teams' then format('Learning has %s calls left today; %s lesson drafts wait to be written. Marketing has %s left; %s stories wait for a summary.',
                     _plan #>> '{teams,learning,left}', _plan #>> '{teams,learning,lesson_drafts_waiting}',
                     _plan #>> '{teams,marketing,left}', _plan #>> '{teams,marketing,stories_to_summarise}') end,
    case when _plan ? 'refresh' then format('Standing work: %s lesson refresh draft(s) for Mira, %s help-note batch(es) for Sam. Learners'' own work goes first.',
                     coalesce(_plan ->> 'refresh', '0'), coalesce(_plan ->> 'help_notes', '0')) end,
    (select format('AI news and papers: %s story(ies) written up in the last 24 hours, %s on the site, %s waiting for your yes.',
                   (select count(*) from content.stories s where s.summarised_at > now() - interval '24 hours'),
                   (select count(*) from content.stories s where s.site_published_at is not null),
                   (select count(*) from ops.tasks t where t.type = 'site.publish' and t.state = 'awaiting_owner'))),
    case when _top is null then 'Night top-up: did not run.'
         else format('Night top-up: %s question batch(es), %s review(s)%s.',
                     jsonb_array_length(coalesce(_top -> 'pool', '[]')), jsonb_array_length(coalesce(_top -> 'reviews', '[]')),
                     case when (_top ->> 'news_brought_forward')::boolean then ', news summaries brought forward' else '' end) end);

  _risk := case when _paused > 0 then 'high' when _failed > 0 or _missed > 0 or _keys is not null then 'medium' else 'low' end;
  _summary := format('%s task(s) done and %s failed in the last 24 hours. %s agent(s) stopped after failing%s. %s item(s) wait for you.%s Approving marks this read; nothing leaves the academy.',
                     _done, _failed, _paused,
                     case when _missed > 0 then format(', and %s daily agent(s) did not run', _missed) else '' end, _waiting,
                     case when ops.stopped() then ' The stop switch is on.' else '' end);

  return ops.task_create('owner.report', jsonb_build_object(
    'owner_brief', jsonb_build_object(
      'title', left(format('Agent team, %s: %s done, %s failed, %s paused, %s wait on you',
                           to_char(_day, 'FMDD Mon'), _done, _failed, _paused, _waiting), 120),
      'summary', left(_summary, 600),
      'risk', _risk),
    'sections', jsonb_build_array(
      jsonb_build_object('label', 'Departments, last 24 hours', 'text', left(coalesce(_depts, 'No departments.'), 3000)),
      jsonb_build_object('label', 'Every agent, last 24 hours', 'text', left(coalesce(_agents, 'No agents.'), 3000)),
      jsonb_build_object('label', 'Waiting on a key or stuck', 'text', left(coalesce(_keys, 'Nothing.'), 3000)),
      jsonb_build_object('label', 'Hub use yesterday', 'text', left(coalesce(_hub, 'No budget set.'), 3000)))
    || case when _cap is null then '[]'::jsonb
            else jsonb_build_array(jsonb_build_object('label', 'Hub capacity', 'text', left(_cap, 3000))) end
    || jsonb_build_array(
      jsonb_build_object('label', 'Waiting on you', 'text', left(coalesce(_desk, 'Nothing.'), 3000)),
      jsonb_build_object('label', 'What the agents could not do, last 7 days', 'text', left(ops.tool_gaps_text(), 3000)),
      jsonb_build_object('label', 'Today''s plan', 'text', left(_plan_text, 3000))),
    'to', 'The superadmin', 'day', _day), null, 'morning-report:' || _day);
end$$;

-- ---------------------------------------------------------------------------
-- 12. Taking a write-up off the site's news page
-- ---------------------------------------------------------------------------
create or replace function public.content_admin_on_site(_limit integer default 60)
returns table (id uuid, title text, summary text, kind text, on_site_since timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select s.id, s.title, s.summary, case when s.origin = 'research' then 'paper' else 'news' end, s.site_published_at
      from content.stories s
     where s.site_published_at is not null and s.summary is not null
     order by s.site_published_at desc, s.id
     limit greatest(1, least(coalesce(_limit, 60), 200));
end$$;

-- Dropped as well, so the next morning's list doesn't offer it again. Restore on the same page brings it back as a candidate.
create or replace function public.content_admin_take_off_site(_story uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _s content.stories;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into _s from content.stories where id = _story for update;
  if _s.id is null or _s.site_published_at is null then
    raise exception 'That story is not on the site.' using errcode = 'P0002';
  end if;
  update content.stories
     set site_published_at = null, status = 'dropped', decided_by = auth.uid(), decided_at = now(), updated_at = now()
   where id = _story;
  insert into content.events (story_id, kind, detail)
  values (_story, 'status_changed', jsonb_build_object('from', _s.status, 'to', 'dropped', 'by', auth.uid(), 'off_site', true));
  perform public.write_audit('content.story_taken_off_site', 'content_story', _story::text,
    jsonb_build_object('status', _s.status, 'site_published_at', _s.site_published_at), jsonb_build_object('status', 'dropped'));
end$$;

-- ---------------------------------------------------------------------------
-- 13. Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function
  ops.web_agent(text), ops.hand_over_actions(), ops.hand_over_action(text, jsonb), ops.handed_over(), ops.report_lines(jsonb, text),
  ops.line_numbers(text), ops.line_words(text), ops.line_known(text, text[], boolean), ops.report_why(ops.tasks),
  ops.instructor_told(uuid, boolean), ops.hand_over_why(ops.tasks, text), ops.hand_over_text(text, jsonb), ops.hand_over(bigint),
  ops.exam_ready(bigint, jsonb, jsonb), ops.hand_over_undo(text, bigint), ops.lessons_about(uuid, text), ops.task_source(bigint),
  ops.save_exam_questions(uuid, jsonb), ops.effect_discussion_reply(bigint, jsonb), ops.scan_discussions(),
  ops.effect_fault_reply(bigint, jsonb), ops.tool_gaps(timestamptz), ops.tool_gaps_text()
  from public, anon, authenticated;
revoke execute on function
  public.ops_owner_hand_over(text, boolean), public.ops_admin_hand_overs(), public.content_admin_on_site(integer),
  public.content_admin_take_off_site(uuid)
  from public, anon;
grant execute on function
  public.ops_owner_hand_over(text, boolean), public.ops_admin_hand_overs(), public.content_admin_on_site(integer),
  public.content_admin_take_off_site(uuid)
  to authenticated;
