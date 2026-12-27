-- =============================================================================
-- Learners' questions get a real answer (docs/automation/desk-tools.md). Rishi, 2026-12-27: "agent team can handel
-- this request they can suggest more resourses by reserching on internet according to user prefrences"; "all agents
-- team should colllbrate to adress users issues"; "agents from specialised team can use tools".
--
-- 1. Tools: ops.desk_facts gathers, for one help request, what each specialist can look up (the lesson, the learner's
--    courses, orders, certificates, the course list, site problems). Read only, and only the asker's own records.
-- 2. Routine answers: support.answer sends a checked reply without the superadmin, only while they have switched that
--    on (action_policy help.answer_routine, "ask" until then) and never for anything ops.help_critical names.
-- 3. No filler: a request the agents can't answer waits as support.open ("needs your answer"), not as a holding line.
-- 4. Resources: resources.find looks on the web for one lesson; learners pick read, watch or try it.
--
-- Does not touch any function of 20261228000000, 20261229000000 or 20270105000000, so the order they are applied in
-- does not matter. Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. How a learner likes to learn, and the resources found for a lesson
-- ---------------------------------------------------------------------------
create table if not exists learn.learner_styles (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  style      text not null check (style in ('read', 'watch', 'try')),
  updated_at timestamptz not null default now()
);
alter table learn.learner_styles enable row level security;

create table if not exists learn.lesson_resources (
  id         uuid primary key default gen_random_uuid(),
  lesson_id  uuid not null references public.lessons(id) on delete cascade,
  kind       text not null check (kind in ('read', 'watch', 'try')),
  url        text not null check (url ~ '^https://[^\s<>"'']+$' and char_length(url) <= 500),
  title      text not null check (char_length(title) between 3 and 200),
  source     text not null check (char_length(source) between 2 and 80),
  why        text not null default '' check (char_length(why) <= 240),
  -- waiting: the superadmin checks it first. hidden: an admin took it off; it is never added again.
  status     text not null default 'waiting' check (status in ('live', 'waiting', 'hidden')),
  task_id    bigint references ops.tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (lesson_id, url)
);
create index if not exists lesson_resources_task_idx on learn.lesson_resources (task_id);
alter table learn.lesson_resources enable row level security;
revoke all on learn.learner_styles, learn.lesson_resources from public, anon, authenticated;

create or replace function public.learn_my_style()
returns text language sql stable security definer set search_path = ''
as $$ select s.style from learn.learner_styles s where s.user_id = auth.uid() $$;

create or replace function public.learn_set_style(_style text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into learn.learner_styles (user_id, style) values (auth.uid(), _style)
  on conflict (user_id) do update set style = excluded.style, updated_at = now();
end$$;

-- The resources of a lesson the caller may read. The kind they like comes first.
create or replace function public.learn_lesson_resources(_lesson uuid)
returns table (id uuid, kind text, url text, title text, source text, why text)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.kind, r.url, r.title, r.source, r.why
    from learn.lesson_resources r
   where r.lesson_id = _lesson and r.status = 'live' and auth.uid() is not null and public.can_access_lesson(_lesson)
   order by r.kind is distinct from (select s.style from learn.learner_styles s where s.user_id = auth.uid()), r.created_at, r.id
   limit 24;
$$;

/* Asks for resources of one kind for a lesson. Returns 'ready' (there are some), 'looking' (Ada is on it), 'waiting' (the
   superadmin checks them first) or 'none' (she looked this week and found nothing good, or she is off). One search per
   lesson, kind and week, whoever asks; the search never carries who asked or their words. */
create or replace function public.learn_find_resources(_lesson uuid, _kind text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _idem text := 'resources:' || _lesson || ':' || _kind || ':' || to_char(now(), 'IYYY-IW');
  _state text;
begin
  if _uid is null or not public.can_access_lesson(_lesson) then
    raise exception 'Open a lesson you are enrolled in first.' using errcode = '42501';
  end if;
  if _kind is null or _kind not in ('read', 'watch', 'try') then
    raise exception 'Pick read, watch or try.' using errcode = '22023';
  end if;
  if exists (select 1 from learn.lesson_resources r where r.lesson_id = _lesson and r.kind = _kind and r.status = 'live') then
    return 'ready';
  end if;
  if exists (select 1 from learn.lesson_resources r join ops.tasks t on t.parent_id = r.task_id
              where r.lesson_id = _lesson and r.kind = _kind and r.status = 'waiting'
                and t.type = 'resources.share' and t.state = 'awaiting_owner') then
    return 'waiting';
  end if;
  select t.state into _state from ops.tasks t where t.idem_key = _idem;
  if _state is not null then
    return case when _state in ('queued', 'running') then 'looking' else 'none' end;
  end if;
  if not public.learn_tutor_enabled() or not ops.agent_on('tutor') or ops.stopped() then
    return 'none';
  end if;
  if not public.check_rate_limit('learn.resources', 10, 86400) then
    raise exception 'You can ask for resources 10 times a day. Please try again tomorrow.' using errcode = '55000';
  end if;
  perform set_config('ops.actor', 'user', true);
  perform ops.task_create('resources.find', jsonb_build_object('lesson_id', _lesson, 'kind', _kind), null, _idem);
  return 'looking';
end$$;

create or replace function public.learn_hide_resource(_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update learn.lesson_resources set status = 'hidden' where id = _id;
  perform public.write_audit('learn.resource_hidden', 'lesson_resource', _id::text, null, null, null);
end$$;

revoke execute on function public.learn_my_style(), public.learn_set_style(text), public.learn_lesson_resources(uuid),
  public.learn_find_resources(uuid, text), public.learn_hide_resource(uuid) from public, anon;
grant execute on function public.learn_my_style(), public.learn_set_style(text), public.learn_lesson_resources(uuid),
  public.learn_find_resources(uuid, text), public.learn_hide_resource(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. What is critical: these always reach the superadmin. The one list, read by the agents and by the sending door.
-- ---------------------------------------------------------------------------
create or replace function ops.help_critical(_category text, _urgent boolean, _text text)
returns text language sql immutable set search_path = ''
as $$
  -- "(Sent from the AI assistant on /dashboard/orders)" is the page they were on, not what they asked.
  with x as (select regexp_replace(coalesce(_text, ''), '\(Sent from the AI assistant on [^)]*\)', '', 'g') as t)
  select case
    when x.t ~* ('\m(suicid\w*|self.?harm\w*|kill (myself|you)|want to die|harass\w*|threat\w*|abus(e|ed|ive)|unsafe|bully\w*)\M')
      then 'Someone''s safety.'
    when x.t ~* '\m(complain\w*|scam\w*|fraud\w* (charge|payment|course|site)|cheated me|legal (action|notice)|lawyer|lawsuit|sue|court|police|consumer (court|forum)|cyber ?crime)\M'
      then 'A complaint or a legal matter.'
    when _category = 'billing'
      or x.t ~* '\m(refund\w*|money back|charged|deducted|debited|invoices?|gst|receipt|coupons?|discounts?|payments?|paid|upi|emi|transaction)\M' or x.t ~ '₹'
      then 'Money: a payment, refund, invoice or discount.'
    when x.t ~* ('\m(my|wrong|exam|quiz|final|assignment) (marks?|grades?|scores?|results?)\M|\m(regrad\w*|re-?evaluat\w*|re-?check my|appeal|revoke\w*|reissue\w*)\M'
             || '|\mfailed (the|my) (exam|quiz|test|course)\M|\m(wrong|change|correct|misspel\w*) .{0,30}(name|certificate)\M|\mcertificate .{0,30}(wrong|not (received|issued|come)|missing)\M')
      then 'A mark or a certificate to change.'
    when _category = 'account'
      or x.t ~* '\m(delete|close|deactivate|suspend\w*|banned|hacked|stolen|leak\w*|locked out) .{0,20}\m(account|data|profile)\M|\m(my|personal) data\M|\mprivacy\M|\motp\M|\mpassword\M|\m(hacked|locked out|account (is |was )?(suspended|banned|blocked))\M'
      then 'Their account or personal data.'
    when coalesce(_urgent, false) then 'They need it urgently.'
    when x.t ~ '[\u0600-\u06ff\u0900-\u0dff]' then 'Written in a script this check can''t read.'
  end from x
$$;

-- ---------------------------------------------------------------------------
-- 3. The specialists' tools: one read-only look-up per help request
-- ---------------------------------------------------------------------------
create or replace function ops.lesson_facts(_lesson uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', l.id, 'title', l.title, 'kind', l.kind, 'module', m.title, 'course', c.title,
           'path', '/learn/' || c.slug || '/' || l.slug, 'text', left(coalesce(lc.body_md, ''), 24000),
           'resources', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'title', r.title, 'url', r.url, 'source', r.source, 'why', r.why)
                                                   order by r.created_at, r.id)
                                    from learn.lesson_resources r where r.lesson_id = l.id and r.status = 'live'), '[]'::jsonb))
    from public.lessons l join public.courses c on c.id = l.course_id
    left join public.course_modules m on m.id = l.module_id
    left join public.lesson_content lc on lc.lesson_id = l.id
   where l.id = _lesson
$$;

/* Ada (the lesson), Kiran (courses and progress, certificates), Lekha (orders), Neha (the course list) and Ojas (site
   problems). The person is the one on the ticket itself, never one named in the text, and the lesson is only one they
   can open. The agents' code picks which of these a request needs; the rest never reaches a model. */
create or replace function ops.desk_facts(_task bigint)
returns jsonb
language plpgsql stable security definer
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
  if _t.type is null or _t.type not in ('support.reply', 'quality.check') then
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
language plpgsql stable security definer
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
    'desk', ops.desk_facts(_task));
end$$;

-- ---------------------------------------------------------------------------
-- 4. Task types and who may hand what to whom
-- ---------------------------------------------------------------------------
insert into ops.task_types (key, department, agent, outward, handoffs, max_attempts, lease_seconds, description, effect, on_done, leaves, revise_type) values
  ('support.answer', 'student-success', 'support-desk', false, '{}', 3, 300,
   'Sends a routine help reply that passed the Quality gate, while the superadmin allows it. Otherwise it goes to the superadmin.',
   null, 'help_answer_send', true, null),
  ('support.open', 'student-success', null, true, '{}', 1, 600,
   'A help request the agents could not answer. The superadmin writes the answer, or sends a note back for the Help desk to use.',
   'effect_help_own_answer', null, false, 'support.reply'),
  ('resources.find', 'student-success', 'tutor', false, '{}', 2, 300,
   'The tutor looks on the web for resources that fit one lesson, checks each link and saves the good ones.',
   null, 'resources_save', false, null),
  ('resources.share', 'student-success', null, true, '{}', 1, 600,
   'Web resources found for a lesson. Approving shows them to learners under the lesson.',
   'effect_resources_share', null, false, null)
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      max_attempts = excluded.max_attempts, lease_seconds = excluded.lease_seconds, description = excluded.description,
      effect = excluded.effect, on_done = excluded.on_done, leaves = excluded.leaves, revise_type = excluded.revise_type;

update ops.task_types set handoffs = '{quality.check,support.open}',
       description = 'The Help desk answers from the lesson, the help pages and notes, and what the specialists looked up.'
 where key = 'support.reply';
update ops.task_types set handoffs = '{support.answer,support.send,support.reply,support.open}',
       description = 'The Quality gate checks the draft: routine ones are sent, critical ones go to the superadmin, a failed one goes back once.',
       memory_read = '{team,dept:student-success}'
 where key = 'quality.check';

do $$
begin
  perform set_config('ops.policy_migration', 'on', true);
  insert into ops.action_policy (position, action, label, level, ceiling, critical, on_phone, reminders) values
    (19, 'support.open',        'Help request the agents could not answer',        'ask', 'ask',     false, false, 'help'),
    (33, 'help.answer_routine', 'Routine help reply that passed the Quality gate', 'ask', 'sampled', false, false, 'help'),
    (54, 'resources.share',     'Web resources for a lesson',                      'ask', 'ask',     false, false, 'daily')
  on conflict (action) do nothing;
  perform set_config('ops.policy_migration', '', true);
end$$;
insert into ops.llm_jobs (tag, team) values ('lesson-resources', 'live') on conflict (tag) do nothing;

-- ---------------------------------------------------------------------------
-- 5. Sending
-- ---------------------------------------------------------------------------
create or replace function ops.help_save_answer(_ticket uuid, _reply text, _category text, _key text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
begin
  update ops.tickets
     set answer = _reply, status = 'answered', answered_at = now(), updated_at = now(), category = coalesce(category, _category)
   where id = _ticket and status = 'open'
  returning user_id, subject into _r;
  if _r.user_id is null then
    raise exception 'This request is already answered or closed.' using errcode = '55000';
  end if;
  perform notify.enqueue('help-answered:' || _ticket || ':' || _key, 'ops.help_answered', 'email', p.email, 'help_answered',
                         jsonb_build_object('fullName', p.full_name, 'subject', _r.subject))
     from public.profiles p where p.id = _r.user_id and p.email is not null;
end$$;

/* The door for routine replies. Reads the facts, not what the agents say about them: the switch, the ticket's own words,
   the Quality gate's own result on this very reply, and the limits. Any doubt sends it to the superadmin instead. */
create or replace function ops.help_answer_send(_task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _q ops.tasks;
  _k ops.tickets;
  _reply text;
  _why text;
begin
  select * into _t from ops.tasks where id = _task;
  select * into _q from ops.tasks where id = _t.parent_id;
  select * into _k from ops.tickets where id = (_t.input ->> 'ticket_id')::uuid for update;
  if _k.id is null or _k.status <> 'open' then
    update ops.tasks set output = output || '{"sent": false, "why": "answered or closed already"}' where id = _task;
    return;
  end if;
  _reply := btrim(coalesce(_t.input ->> 'reply', ''));
  _why := case
    when ops.policy_level('help.answer_routine') <> 'sampled' then 'You check every reply first.'
    when ops.help_critical(_t.input ->> 'category', (_t.input ->> 'urgent')::boolean, _k.subject || E'\n' || _k.body) is not null
      then ops.help_critical(_t.input ->> 'category', (_t.input ->> 'urgent')::boolean, _k.subject || E'\n' || _k.body)
    when ops.help_critical('other', false, _reply) is not null then 'The reply touches something critical.'
    when _k.user_id::text is distinct from _t.input ->> 'user_id' then 'The request and the reply name different people.'
    when (_t.input ->> 'confident') is distinct from 'true' or coalesce(jsonb_array_length(_t.input -> 'used_notes'), 0) = 0
      then 'The Help desk was not sure.'
    when _q.type is distinct from 'quality.check' or _q.state <> 'done' or (_q.output ->> 'passed') is distinct from 'true'
      or (_q.output ->> 'model_review') is distinct from 'true' or (_q.input ->> 'reply') is distinct from (_t.input ->> 'reply')
      then 'It did not pass every quality check.'
    when char_length(_reply) not between 20 and 4000 then 'The reply is too short or too long.'
    when exists (select 1 from ops.tasks x where x.root_id = _t.root_id and x.type in ('support.send', 'support.open'))
      then 'You already gave a note on this one.'
    when (select count(*) from ops.tasks x where x.type = 'support.answer' and x.output ->> 'sent' = 'true' and x.updated_at > now() - interval '24 hours') >= 100
      then 'The limit of 100 replies a day without you is reached.'
  end;
  if _why is null then
    perform ops.help_save_answer(_k.id, _reply, _t.input ->> 'category', _task::text);
    update ops.tasks set output = output || '{"sent": true}' where id = _task;
    perform public.write_audit('ops.help_answered_by_agents', 'ops_task', _task::text, null, null,
                               jsonb_build_object('action', 'help.answer_routine', 'ticket', _k.id));
    return;
  end if;
  update ops.tasks set output = output || jsonb_build_object('sent', false, 'why', _why) where id = _task;
  perform ops.task_create('support.send', _t.input || jsonb_build_object('findings', '[]'::jsonb, 'owner_brief', jsonb_build_object(
      'title', left('Reply about "' || coalesce(_t.input ->> 'subject', 'a request') || '"', 120),
      'summary', left('The draft passed every check. ' || _why, 600), 'risk', 'low')),
    _task, _task || ':support.send:');
end$$;

-- The superadmin's own answer to a request the agents couldn't answer.
create or replace function ops.effect_help_own_answer(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _reply text := btrim(coalesce(_edited ->> 'draft', ''));
begin
  select * into _t from ops.tasks where id = _task;
  if char_length(_reply) not between 2 and 4000 then
    raise exception 'Write your answer in the box first, or send it back with a note for the Help desk.' using errcode = '22023';
  end if;
  perform ops.help_save_answer((_t.input ->> 'ticket_id')::uuid, _reply, _t.input ->> 'category', _task::text);
  return jsonb_build_object('reply_sent', _reply, 'holding', false);
end$$;

-- ---------------------------------------------------------------------------
-- 6. Resources: saved when the tutor finishes, shown at once or after the superadmin's yes
-- ---------------------------------------------------------------------------
create or replace function ops.resources_save(_task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _live boolean := ops.policy_level('help.answer_routine') = 'sampled';
  _lesson text;
  _n integer;
begin
  select * into _t from ops.tasks where id = _task;
  insert into learn.lesson_resources (lesson_id, kind, url, title, source, why, status, task_id)
  select (_t.input ->> 'lesson_id')::uuid, r ->> 'kind', r ->> 'url', left(btrim(r ->> 'title'), 200), left(btrim(r ->> 'source'), 80),
         left(btrim(coalesce(r ->> 'why', '')), 240), case when _live then 'live' else 'waiting' end, _task
    from jsonb_array_elements(coalesce(_t.output -> 'resources', '[]'::jsonb)) with ordinality e (r, n)
   where n <= 6 and r ->> 'kind' in ('read', 'watch', 'try') and coalesce(r ->> 'url', '') ~ '^https://[^\s<>"'']+$'
     and char_length(r ->> 'url') <= 500 and char_length(btrim(coalesce(r ->> 'title', ''))) >= 3
     and char_length(btrim(coalesce(r ->> 'source', ''))) >= 2
  on conflict (lesson_id, url) do nothing;
  get diagnostics _n = row_count;
  if _live or _n = 0 then
    return;
  end if;
  select l.title into _lesson from public.lessons l where l.id = (_t.input ->> 'lesson_id')::uuid;
  perform ops.task_create('resources.share', jsonb_build_object(
      'owner_brief', jsonb_build_object('title', left(_n || ' web resource(s) for "' || _lesson || '"', 120),
        'summary', 'Ada found these for learners who asked for more. She opened each link and it fits the lesson. Approving shows them under the lesson.',
        'risk', 'low'),
      'sections', (select jsonb_agg(jsonb_build_object('label', r.source, 'text', r.title || E'\n' || r.url || E'\n' || r.why) order by r.created_at, r.id)
                     from learn.lesson_resources r where r.task_id = _task),
      'to', 'Learners on that lesson'),
    _task, _task || ':resources.share:');
end$$;

create or replace function ops.effect_resources_share(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer;
begin
  update learn.lesson_resources r set status = 'live'
   where r.status = 'waiting' and r.task_id = (select t.parent_id from ops.tasks t where t.id = _task);
  get diagnostics _n = row_count;
  return jsonb_build_object('shown', _n);
end$$;

-- ---------------------------------------------------------------------------
-- 7. The superadmin's one switch
-- ---------------------------------------------------------------------------
create or replace function public.ops_admin_routine_answers()
returns table (is_on boolean, sent_7d integer, open_now integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select
    coalesce((select p.level = 'sampled' from ops.action_policy p where p.action = 'help.answer_routine'), false),
    (select count(*)::int from ops.tasks t where t.type = 'support.answer' and t.output ->> 'sent' = 'true' and t.updated_at > now() - interval '7 days'),
    (select count(*)::int from ops.tasks t where t.type = 'support.open' and t.state = 'awaiting_owner');
end$$;

create or replace function public.ops_owner_routine_answers(_on boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change this.' using errcode = '42501';
  end if;
  update ops.action_policy set level = case when _on then 'sampled' else 'ask' end, updated_at = now() where action = 'help.answer_routine';
  perform public.write_audit('ops.routine_answers', 'ops_action_policy', 'help.answer_routine', null, jsonb_build_object('on', _on), null);
end$$;

revoke execute on function public.ops_admin_routine_answers(), public.ops_owner_routine_answers(boolean) from public, anon;
grant execute on function public.ops_admin_routine_answers(), public.ops_owner_routine_answers(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. The clock: a resource search is learners' work, so it starts the fast lane too (same as 20261231200000 otherwise)
-- ---------------------------------------------------------------------------
create or replace function ops.clock_tick(_dispatch boolean default false, _alert boolean default false)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _route ops.beats;
  _waiting boolean;
  _start jsonb := '[]'::jsonb;
  _alerts jsonb := '[]'::jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('ops.clock_tick')) then
    return jsonb_build_object('work', false, 'probe', false, 'start', _start, 'alerts', _alerts);
  end if;
  perform ops.beat('clock', true);
  -- The Auditor is SQL only, so it runs here every day: no GitHub token or runner needed.
  perform ops.audit_if_due();
  -- The agents' scanners: SQL that turns new work in the academy into tasks (ops.scanners). Each is due on its own.
  perform ops.scan_run(false);
  -- The Orchestrator's day: night top-up 03:30 IST, day plan and morning report 06:00 IST (each once a day).
  begin
    perform ops.day_runs_if_due();
  exception when others then
    -- Never stops the tick; the run (if one started) has the error.
    null;
  end;

  insert into ops.health_checks as h (key, ok, detail, failing_since, checked_at)
  select e.key, e.ok, e.detail, case when e.ok then null else now() end, now() from ops.health_eval() e
  on conflict (key) do update
    set ok = excluded.ok, detail = excluded.detail, checked_at = excluded.checked_at,
        failing_since = case when excluded.ok then null else coalesce(h.failing_since, now()) end;

  if _alert then
    with due as (
      select h.key, h.ok, h.detail from ops.health_checks h
       where (h.ok and h.alerted_at is not null)
          or (not h.ok and h.failing_since <= now() - interval '5 minutes'
              and (h.alerted_at is null or h.alerted_at < now() - interval '24 hours'))
    ), marked as (
      update ops.health_checks h set alerted_at = case when d.ok then null else now() end
        from due d where d.key = h.key
      returning h.key
    )
    select coalesce(jsonb_agg(jsonb_build_object('key', d.key, 'label', e.label, 'ok', d.ok, 'detail', d.detail) order by d.key), '[]'::jsonb)
      into _alerts from due d join marked m on m.key = d.key join ops.health_eval() e on e.key = d.key;
  end if;

  if _dispatch then
    with due as (
      select j.key from ops.clock_jobs j where ops.clock_due(j) for update
    ), started as (
      update ops.clock_jobs j
         set prev_started_at = j.last_started_at, last_started_at = now(), retry_at = null, last_error = null
        from due where due.key = j.key
      returning j.key, j.workflow, j.inputs
    )
    select coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'workflow', s.workflow, 'inputs', s.inputs) order by s.key), '[]'::jsonb)
      into _start from started s;
  end if;

  select * into _route from ops.beats b where b.key = 'route:hub-private';
  -- Standing work (input.standing) never starts the fast lane: it waits for the agent job like other daily work.
  _waiting := exists (select 1 from ops.tasks t join ops.task_types y on y.key = t.type
                        join ops.agents a on a.key = y.agent
                       where (t.state = 'queued' or (t.state = 'running' and t.lease_until < now()))
                         and not (y.leaves and ops.stopped()) and not (t.input ? 'standing')
                         and a.built and a.enabled and a.stopped_at is null
                         and y.agent in ('dispatcher', 'trust-safety', 'support-desk', 'quality-gate', 'tutor'))
           or exists (select 1 from learn.questions q, learn.settings s, ops.agents a
                       where s.tutor_enabled and a.key = 'tutor' and a.built and a.enabled and a.stopped_at is null
                         and (q.status = 'queued' or (q.status = 'thinking' and q.thinking_started_at < now() - interval '30 minutes')));
  return jsonb_build_object(
    'work', _waiting and coalesce(_route.ok, false),
    'probe', _route.key is null
             or (_route.ok and _route.last_at < now() - interval '6 hours')
             or (not _route.ok and _route.last_at < now() - interval '1 hour'),
    'start', _start, 'alerts', _alerts);
end$$;

update ops.agents set job = 'Answers learners'' lesson questions from the lessons, and finds and checks web resources for a lesson when they ask for more.'
 where key = 'tutor';
update ops.agents set job = 'Answers help requests with what the specialists look up: the lesson, the learner''s courses and orders, the course list and the help pages. Also three new help notes a day for you to approve.'
 where key = 'support-desk';

revoke execute on all functions in schema ops from public, anon, authenticated;
