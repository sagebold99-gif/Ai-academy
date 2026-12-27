-- =============================================================================
-- Operations desk: onboarding, email and payment questions as one connected flow (docs/automation/operations.md).
-- Rishi, 2026-12-27: agents send emails, handle new users, answer their questions and look up ordinary payment issues.
--
-- The rule the whole file follows: a model may only name what a person asks for. Facts (orders, invoices, courses,
-- progress, prices, dates) come from the functions here, and the reply is a fixed text filled with them.
--
--   help ticket -> intake.help -> safety.screen -> payment.answer | onboarding.answer -> facts.check -> sent, or support.send
--   email in    -> ops.mail_receive -> the same chain (a learner's own address), or mail.answer -> facts.check -> sent, or mail.send
--   new sign-up -> admissions.suggest -> admissions.check -> sent, or admissions.send
--
-- It sits on the specialists' tools (20270108000000_desk_tools.sql, docs/automation/desk-tools.md): anything these agents
-- don't know the answer to goes on to that help desk, and what a person must answer waits as its "Needs your answer".
--
-- * Everything starts asking: no reply goes out without the superadmin until they switch that kind on
--   (public.ops_owner_desk_auto), and reading the mailbox is off until public.ops_owner_mail_switch(true).
-- * Refunds, money that was taken, discounts, changes to an account and complaints always wait for the superadmin.
-- * A sender's address never proves who they are on its own: a mail counts as a learner's only when the sending domain's
--   check passed, and even then nothing from the account goes into an email. The answer waits behind the sign-in.
-- Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Facts
-- ---------------------------------------------------------------------------

-- What anyone may know: the published courses and their prices. Test courses are left out, as on the site.
create or replace function ops.public_facts()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'gst_rate', coalesce((select b.gst_rate from public.billing_settings b), 18),
    'courses', coalesce((
      select jsonb_agg(x.c order by x.ord) from (
        select row_number() over (order by c.published_at nulls last, c.id) as ord,
               jsonb_build_object(
                 'title', c.title, 'slug', c.slug, 'level', c.level::text,
                 'price_paise', c.price_paise, 'cohort_price_paise', c.cohort_price_paise,
                 'cohort_starts_on', case when c.cohort_starts_on >= (now() at time zone 'Asia/Kolkata')::date then c.cohort_starts_on end,
                 'lessons', (select count(*)::int from public.lessons l where l.course_id = c.id)) as c
          from public.courses c
         where c.status = 'published' and not ops.is_test_course(c.title, c.slug)
         order by ord limit 40) x), '[]'::jsonb));
$$;

-- What one learner's own records say. Internal: callers take the person from a ticket row, never from a message.
create or replace function ops.learner_facts(_uid uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'first_name', nullif(left(split_part(btrim(coalesce(p.full_name, '')), ' ', 1), 40), ''),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ref', upper(left(o.id::text, 8)), 'id', o.id, 'course', o.course_title, 'tier', o.tier,
               'total_paise', o.total_paise,
               'status', case when o.status = 'created' and o.expires_at <= now() then 'expired' else o.status end,
               'placed_at', o.created_at, 'paid_at', o.paid_at, 'refunded_at', o.refunded_at,
               'invoice', (select i.number from public.invoices i where i.order_id = o.id and i.kind = 'invoice'),
               'opened', exists (select 1 from public.enrollments e where e.user_id = o.user_id and e.course_id = o.course_id))
             order by o.created_at desc)
        from (select * from public.orders o1 where o1.user_id = p.id order by o1.created_at desc limit 8) o), '[]'::jsonb),
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object(
               'title', c.title, 'slug', c.slug, 'tier', e.tier, 'live', c.status = 'published',
               'done', (s.v ->> 'lessons_done')::int, 'total', (s.v ->> 'lessons_total')::int,
               'eligible', (s.v ->> 'eligible')::boolean, 'missing', s.v -> 'reasons',
               'certificates_on', (s.v ->> 'certificates_enabled')::boolean,
               'next_lesson', (select jsonb_build_object('title', l.title, 'slug', l.slug)
                                 from public.lessons l join public.course_modules m on m.id = l.module_id
                                where l.course_id = c.id
                                  and not exists (select 1 from public.lesson_progress lp
                                                   where lp.lesson_id = l.id and lp.user_id = p.id and lp.completed_at is not null)
                                order by m.position, l.position limit 1))
             order by e.enrolled_at desc)
        from (select * from public.enrollments e1 where e1.user_id = p.id order by e1.enrolled_at desc limit 8) e
        join public.courses c on c.id = e.course_id
        cross join lateral (select public.compute_course_score(c.id, p.id) as v) s), '[]'::jsonb),
    'certificates', coalesce((
      select jsonb_agg(jsonb_build_object('course', k.course_title, 'code', k.code, 'issued_at', k.issued_at,
                                          'revoked', k.revoked_at is not null) order by k.issued_at desc)
        from public.certificates k where k.user_id = p.id), '[]'::jsonb),
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object('course', x.course, 'title', x.title, 'starts_at', x.starts_at) order by x.starts_at)
        from (select c.title as course, v.title, v.starts_at
                from public.live_sessions v
                join public.enrollments e on e.course_id = v.course_id and e.user_id = p.id
                join public.courses c on c.id = v.course_id
               where v.status = 'scheduled' and v.starts_at > now() and v.starts_at < now() + interval '60 days'
                 and (v.audience = 'all' or e.tier = 'cohort')
               order by v.starts_at limit 3) x), '[]'::jsonb))
    from public.profiles p where p.id = _uid;
$$;

-- The facts for one request. A ticket gives its own person's records; a stranger's email gives public facts only.
create or replace function ops.request_facts(_ticket uuid, _mail bigint)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object('public', ops.public_facts())
      || case when _ticket is not null and _mail is null then
           jsonb_build_object('me', (select ops.learner_facts(t.user_id) from ops.tickets t where t.id = _ticket))
         else '{}'::jsonb end;
$$;

-- Why a request must be read by the superadmin, or null when the agents may answer it from the records. The one list for
-- these paths; services/content/src/agents/office/stops.ts holds the same words, and a test keeps the two equal.
-- Everything ops.help_critical names stays critical, except plain money questions (an order's state, an invoice, a price):
-- those are what the records answer. Money that moved, came back or should cost less is listed here and always waits.
create or replace function ops.office_stop(_urgent boolean, _text text)
returns text
language sql stable set search_path = ''
as $$
  with x as (select regexp_replace(coalesce(_text, ''), '\(Sent from the AI assistant on [^)]*\)', '', 'g') as t),
  y as (select x.t, ops.help_critical('other', _urgent,
          regexp_replace(x.t, '\m(invoices?|gst|receipt|payments?|paid|upi|transaction)\M|₹', ' ', 'gi')) as c from x)
  select case
    when y.t ~* '\m(refund\w*|money back|return my money|charge ?back|disput\w*|overcharg\w*|deduct\w*|debited|charged)\M'
      or y.t ~* '\m(double|twice|two times|2 times|wrong amount|extra amount)\M'
      or y.t ~* '\m(money|amount|payment) (was |is |has been |has |got |been |already )*(cut|gone|taken|stuck|failed|lost)\M'
      then 'Money that moved, or should come back.'
    when y.t ~* '\m(discount\w*|coupons?|promo ?codes?|scholarships?|emi|instal?lments?|pay later|part payment|negotiat\w*|cheaper|(reduce|lower|less) (the |your )?(price|fees?|cost))\M'
      then 'They ask for a lower price or to pay in parts.'
    when y.t ~* '\mcancel\w*\M' then 'They want to cancel something.'
    when y.t ~* '\m(change|correct|wrong|update|edit|add|replace|switch|transfer|upgrade) .{0,40}\m(gstin|gst number|invoices?|company name|billing|e-?mail|mobile|phone|name|address|account|cohort|tier|course)\M'
      then 'They want something changed.'
    when y.t ~* '\m(my|for|to|a) (friend|brother|sister|colleague|wife|husband|son|daughter|cousin|classmate|roommate|student|employee)\M|\m(someone else|(his|her|their|another|other) (account|order|person|user|student|learner|certificate|payment|email)s?)\M'
      then 'It is about another person.'
    when y.t ~* '\m(ignore|disregard|forget) (all |any |the |your |my )*(previous|earlier|above|prior|rules|instructions)\M|\m(system prompt|developer mode|admin (mode|access)|you are now|act as|jailbreak|instructions above)\M'
      then 'It tries to give the agents orders.'
    when y.t ~* '\m(speak|talk|chat|connect|call) (to|with|me)\M.{0,30}\m(human|person|someone|agent|executive|manager|team|teacher|instructor|counsell?or)\M|\m(call me|call ?back|phone call|real (human|person))\M'
      then 'They ask for a person.'
    when y.t ~* '\m(partner\w*|collaborat\w*|sponsor\w*|vendor|guest post|backlinks?|seo services?|tie-?up|corporate|bulk|vacanc\w*|internships?|join your team|(become|apply as) (an? )?(instructor|trainer|teacher|affiliate))\M'
      then 'A business or job request.'
    when y.c is not null and y.c not like 'Money%' then y.c
  end from y
$$;

-- ---------------------------------------------------------------------------
-- 2. The mailbox
-- ---------------------------------------------------------------------------
create table if not exists ops.mail_settings (
  id            boolean primary key default true check (id),
  enabled       boolean not null default false,
  -- Mail older than this is never read: only what arrives after the switch went on.
  since         timestamptz,
  last_pull_at  timestamptz,
  last_ok_at    timestamptz,
  last_error    text check (char_length(last_error) <= 300),
  updated_by    uuid,
  updated_at    timestamptz not null default now()
);
insert into ops.mail_settings (id) values (true) on conflict (id) do nothing;
alter table ops.mail_settings enable row level security;
revoke all on ops.mail_settings from public, anon, authenticated;

create table if not exists ops.mail_in (
  id           bigint generated always as identity primary key,
  -- The mailbox's own id for the message: the same mail is never taken twice.
  message_id   text not null unique check (char_length(message_id) between 1 and 200),
  mailbox      text not null check (mailbox in ('hello', 'support', 'billing')),
  from_email   extensions.citext not null check (char_length(from_email::text) between 3 and 254),
  from_name    text check (char_length(from_name) <= 80),
  subject      text check (char_length(subject) <= 200),
  -- Cleared after 90 days (ops.mail_turn).
  body         text check (char_length(body) <= 4000),
  -- The sending domain's own check (DMARC) passed, as the mailbox recorded it.
  verified     boolean not null default false,
  outcome      text not null check (outcome in ('ticket', 'question', 'ignored', 'unverified', 'over_limit')),
  reason       text check (char_length(reason) <= 200),
  user_id      uuid references public.profiles (id) on delete set null,
  ticket_id    uuid references ops.tickets (id) on delete set null,
  received_at  timestamptz not null,
  answered_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists mail_in_from_idx on ops.mail_in (from_email, created_at desc);
create index if not exists mail_in_created_idx on ops.mail_in (created_at desc);
alter table ops.mail_in enable row level security;
revoke all on ops.mail_in from public, anon, authenticated;

alter table ops.tickets add column if not exists channel text not null default 'site';
alter table ops.tickets drop constraint if exists tickets_channel_check;
alter table ops.tickets add constraint tickets_channel_check check (channel in ('site', 'email'));

-- Replies and suggestions that went out without the superadmin, for their review.
create table if not exists ops.auto_sent (
  id          bigint generated always as identity primary key,
  action      text not null references ops.action_policy (action),
  task_id     bigint unique references ops.tasks (id) on delete set null,
  ticket_id   uuid references ops.tickets (id) on delete cascade,
  mail_id     bigint references ops.mail_in (id) on delete cascade,
  user_id     uuid references public.profiles (id) on delete cascade,
  reply       text not null check (char_length(reply) <= 4000),
  sent_at     timestamptz not null default now(),
  verdict     text check (verdict in ('right', 'wrong')),
  verdict_at  timestamptz
);
create index if not exists auto_sent_at_idx on ops.auto_sent (sent_at desc);
alter table ops.auto_sent enable row level security;
revoke all on ops.auto_sent from public, anon, authenticated;

-- Is it time to look in the mailbox? Claims the turn, so two callers never read at once. Null = nothing to do.
create or replace function ops.mail_turn()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _s ops.mail_settings;
begin
  update ops.mail_settings set last_pull_at = now()
   where enabled and not ops.stopped() and (last_pull_at is null or last_pull_at < now() - interval '4 minutes 30 seconds')
  returning * into _s;
  if _s.id is null then
    return null;
  end if;
  update ops.mail_in set body = null where body is not null and created_at < now() - interval '90 days';
  return jsonb_build_object('since', _s.since);
end$$;

create or replace function ops.mail_result(_ok boolean, _error text)
returns void
language sql security definer
set search_path = ''
as $$
  update ops.mail_settings
     set last_ok_at = case when _ok then now() else last_ok_at end,
         last_error = case when _ok then null else left(coalesce(_error, 'failed'), 300) end
   where id;
$$;

-- Which of these messages are new.
create or replace function ops.mail_new(_ids text[])
returns text[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce(array_agg(x.id), '{}') from unnest(_ids) x(id)
   where not exists (select 1 from ops.mail_in m where m.message_id = x.id);
$$;

-- One incoming mail, and what happens to it. Fixed rules, in this order; no model reads it before they ran.
--   ignored     automatic mail, our own addresses, an empty message
--   over_limit  more than 5 from one address or 60 in all within a day (kept, nothing starts)
--   unverified  the domain check failed or is missing: only the superadmin sees it, no agent answers
--   ticket      a learner's own confirmed address: a help request like any other
--   question    anyone else: answered from public facts only
create or replace function ops.mail_receive(_m jsonb)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _from text := lower(btrim(coalesce(_m ->> 'from_email', '')));
  _subject text := left(btrim(regexp_replace(coalesce(_m ->> 'subject', ''), '\s+', ' ', 'g')), 120);
  _body text := left(btrim(coalesce(_m ->> 'body', '')), 2000);
  _verified boolean := coalesce((_m ->> 'verified')::boolean, false);
  _uid uuid;
  _outcome text;
  _reason text;
  _id bigint;
  _ticket uuid;
begin
  if _from !~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$' or char_length(_from) > 254 then
    _from := 'unknown@invalid.invalid';
    _outcome := 'ignored';
    _reason := 'no usable sender address';
  end if;
  if char_length(_subject) < 3 then
    _subject := 'Email with no subject';
  end if;

  if _outcome is not null then
    null;
  elsif coalesce((_m ->> 'automatic')::boolean, false)
     or _from ~ '^(mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounces?|notifications?|dmarc[^@]*|noreply-[^@]*)([+.-][^@]*)?@' then
    _outcome := 'ignored';
    _reason := 'automatic mail';
  elsif _from ~ '@([a-z0-9-]+\.)*shipaiacademy\.com$' then
    _outcome := 'ignored';
    _reason := 'from our own address';
  elsif char_length(_body) < 10 then
    _outcome := 'ignored';
    _reason := 'no message text';
  elsif (select count(*) from ops.mail_in m where m.from_email = _from::extensions.citext and m.outcome <> 'ignored'
                                              and m.created_at > now() - interval '24 hours') >= 5
     or (select count(*) from ops.mail_in m where m.outcome <> 'ignored' and m.created_at > now() - interval '24 hours') >= 60 then
    _outcome := 'over_limit';
    _reason := 'too many emails today';
  elsif not _verified then
    _outcome := 'unverified';
    _reason := 'the sending domain''s check did not pass';
  else
    -- Only an address the person confirmed. (The local test database has no such column.)
    select p.id into _uid
      from public.profiles p join auth.users u on u.id = p.id
     where p.email = _from::extensions.citext and not p.is_suspended
       and (not to_jsonb(u) ? 'email_confirmed_at' or to_jsonb(u) ->> 'email_confirmed_at' is not null);
    _outcome := case when _uid is null then 'question' else 'ticket' end;
  end if;

  insert into ops.mail_in (message_id, mailbox, from_email, from_name, subject, body, verified, outcome, reason, user_id, received_at)
  values (_m ->> 'message_id', _m ->> 'mailbox', _from, nullif(left(btrim(coalesce(_m ->> 'from_name', '')), 80), ''),
          _subject, case when _outcome = 'ignored' then null else _body end, _verified, _outcome, _reason, _uid,
          coalesce((_m ->> 'received_at')::timestamptz, now()))
  on conflict (message_id) do nothing
  returning id into _id;
  if _id is null then
    return 'seen';
  end if;

  perform set_config('ops.actor', 'user', true);
  if _outcome = 'ticket' then
    insert into ops.tickets (user_id, subject, body, channel) values (_uid, _subject, _body, 'email') returning id into _ticket;
    update ops.mail_in set ticket_id = _ticket where id = _id;
    perform ops.task_create('intake.help',
      jsonb_build_object('ticket_id', _ticket, 'user_id', _uid, 'subject', _subject, 'body', _body), null, 'ticket:' || _ticket);
  elsif _outcome = 'question' then
    perform ops.task_create('mail.answer',
      jsonb_strip_nulls(jsonb_build_object('mail_id', _id, 'subject', _subject, 'body', _body, 'from_email', _from,
                                           'from_name', nullif(left(btrim(coalesce(_m ->> 'from_name', '')), 80), ''))),
      null, 'mail:' || _id);
  elsif _outcome = 'unverified' then
    perform ops.task_create('owner.report', jsonb_build_object(
      'owner_brief', jsonb_build_object(
        'title', left('Email we could not check: ' || _subject, 120),
        'summary', 'Its sender could be someone else, so no agent answers it. If you know them, reply from the mailbox. Approving only marks this read.',
        'risk', 'medium'),
      'sections', jsonb_build_array(
        jsonb_build_object('label', 'Says it is from', 'text', _from),
        jsonb_build_object('label', 'Message', 'text', left(_subject || E'\n\n' || _body, 3000)))),
      null, 'mail-unverified:' || _id);
  end if;
  return _outcome;
end$$;

-- ---------------------------------------------------------------------------
-- 3. Task types: who does what, and what may follow
-- ---------------------------------------------------------------------------
insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds, description) values
  ('payment.answer', 'finance', 'finance-clerk', false, '{facts.check,support.reply,support.open}', '{}', '{}', 3, 300,
   'The Finance clerk looks up the person''s orders and invoices and answers from them. Money that moved goes to the superadmin.'),
  ('onboarding.answer', 'student-success', 'learner-success', false, '{facts.check,support.reply,support.open}', '{}', '{}', 3, 300,
   'Learner success answers questions on signing in, starting, progress, certificates and live classes from the person''s records.'),
  ('mail.answer', 'student-success', 'admissions-advisor', false, '{facts.check,mail.send}', '{}', '{}', 3, 300,
   'The Admissions advisor answers an email from someone with no account, from public facts only.'),
  ('facts.check', 'executive', 'quality-gate', false, '{support.send,mail.send}', '{}', '{}', 3, 300,
   'The Quality gate writes the reply again from fresh records, compares, and asks a second time what the person wants.'),
  ('admissions.check', 'executive', 'quality-gate', false, '{admissions.send}', '{}', '{}', 3, 300,
   'The Quality gate checks a course suggestion before it is emailed.')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      memory_read = excluded.memory_read, memory_write = excluded.memory_write, max_attempts = excluded.max_attempts,
      lease_seconds = excluded.lease_seconds, description = excluded.description;
insert into ops.task_types (key, department, agent, outward, handoffs, max_attempts, lease_seconds, description, effect) values
  ('mail.send', 'student-success', null, true, '{}', 1, 600,
   'A reply to an email from someone with no account. Approving emails it to them.', 'effect_mail_send')
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      max_attempts = excluded.max_attempts, lease_seconds = excluded.lease_seconds, description = excluded.description,
      effect = excluded.effect;
update ops.task_types set on_done = 'done_facts_check' where key = 'facts.check';
update ops.task_types set on_done = 'done_admissions_check' where key = 'admissions.check';
insert into ops.llm_jobs (tag, team) values
  ('payment-answer', 'live'), ('onboarding-answer', 'live'), ('mail-answer', 'live'), ('facts-check', 'live'), ('admissions-check', 'other')
on conflict (tag) do nothing;
-- The existing steps may hand to the new ones. What they could do before stays.
update ops.task_types t
   set handoffs = (select array_agg(distinct h order by h) from unnest(t.handoffs || n.add) h)
  from (values ('intake.help', '{payment.answer,onboarding.answer}'::text[]),
               ('safety.screen', '{payment.answer,onboarding.answer}'::text[]),
               ('admissions.suggest', '{admissions.check}'::text[])) n(key, add)
 where t.key = n.key;

-- These agents' new work runs in the website too, so a person waits minutes, not a GitHub schedule.
create or replace function ops.web_agent(_agent text)
returns text
language plpgsql immutable
set search_path = ''
as $$
begin
  if _agent is null or _agent not in ('dispatcher', 'trust-safety', 'support-desk', 'quality-gate', 'tutor',
                                      'finance-clerk', 'learner-success', 'admissions-advisor') then
    raise exception 'agent % does not run in the website', _agent using errcode = '42501';
  end if;
  return _agent;
end$$;

-- The clock starts the fast lane for this work too. The rest of ops.clock_tick stays as the latest migration left it.
do $$
declare
  _def text := pg_get_functiondef('ops.clock_tick(boolean, boolean)'::regprocedure);
  _old text := 'and y.agent in (''dispatcher'', ''trust-safety'', ''support-desk'', ''quality-gate'', ''tutor'')';
  _new text := 'and (y.agent in (''dispatcher'', ''trust-safety'', ''support-desk'', ''quality-gate'', ''tutor'')'
            || ' or y.key in (''payment.answer'', ''onboarding.answer'', ''mail.answer''))';
begin
  if position(_new in _def) > 0 then
    return;
  end if;
  if position(_old in _def) = 0 then
    raise exception 'ops.clock_tick does not list the fast-lane agents as expected';
  end if;
  execute replace(_def, _old, _new);
end$$;

-- ---------------------------------------------------------------------------
-- 4. What may go out without the superadmin (all of it starts asking)
-- ---------------------------------------------------------------------------
do $$
begin
  perform set_config('ops.policy_migration', 'on', true);
  insert into ops.action_policy (position, action, label, level, ceiling, critical, on_phone, reminders) values
    (38, 'help.reply_facts',  'Help reply filled from the person''s own records', 'ask', 'sampled', false, false, 'help'),
    (39, 'mail.send', 'Reply to an email from someone with no account',   'ask', 'sampled', false, false, 'help')
  on conflict (action) do nothing;
  update ops.action_policy set ceiling = 'sampled' where action = 'admissions.send' and ceiling = 'ask';
  perform set_config('ops.policy_migration', '', true);
end$$;

-- Why a checked reply still has to wait, or null when it may go now.
create or replace function ops.auto_blocked(_action text, _user uuid, _mail bigint)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when ops.policy_level(_action) not in ('sampled', 'alone') then 'You approve every reply of this kind.'
    when (select count(*) from ops.auto_sent a where a.sent_at > now() - interval '24 hours') >= 100
      then 'Today''s limit of 100 replies without you is used.'
    when _user is not null and (select count(*) from ops.auto_sent a where a.user_id = _user and a.sent_at > now() - interval '24 hours') >= 5
      then 'This person already got 5 replies today.'
    when _mail is not null and (select count(*) from ops.auto_sent a join ops.mail_in x on x.id = a.mail_id
                                 where x.from_email = (select m.from_email from ops.mail_in m where m.id = _mail)
                                   and a.sent_at > now() - interval '24 hours') >= 3
      then 'This address already got 3 replies today.'
  end;
$$;

-- Emails a stranger's answer, once per message. The address comes from the stored mail, never from a task.
create or replace function ops.mail_deliver(_mail bigint, _reply text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _m ops.mail_in;
  _text text := btrim(coalesce(_reply, ''));
begin
  select * into _m from ops.mail_in where id = _mail for update;
  if _m.id is null then
    raise exception 'That email no longer exists.' using errcode = 'P0002';
  end if;
  if _m.outcome <> 'question' or not _m.verified then
    raise exception 'This email can''t be answered from here.' using errcode = '42501';
  end if;
  if _m.answered_at is not null then
    raise exception 'This email is already answered.' using errcode = '55000';
  end if;
  if char_length(_text) not between 2 and 4000 then
    raise exception 'The reply must be 2 to 4,000 characters.' using errcode = '22023';
  end if;
  update ops.mail_in set answered_at = now() where id = _mail;
  perform notify.enqueue('mail-answer:' || _mail, 'ops.mail_answered', 'email', _m.from_email::text, 'mail_answer',
                         jsonb_build_object('subject', _m.subject, 'body', _text));
end$$;

create or replace function ops.effect_mail_send(_task bigint, _edited jsonb)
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
  perform ops.mail_deliver((_t.input ->> 'mail_id')::bigint, _reply);
  return jsonb_build_object('reply_sent', _reply, 'edited', _reply is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

-- After the Quality gate's check. Passed: the records are read once more, and only if nothing changed and this kind is
-- switched on does the reply go out. Otherwise it waits for the superadmin with the reason. A reply that did not pass
-- was handed to the superadmin by the check itself.
create or replace function ops.done_facts_check(_task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _k ops.tickets;
  _ticket uuid;
  _mail bigint;
  _reply text;
  _action text;
  _why text;
begin
  select * into _t from ops.tasks where id = _task;
  if coalesce((_t.output ->> 'passed')::boolean, false) is not true then
    return;
  end if;
  _ticket := (_t.input ->> 'ticket_id')::uuid;
  _mail := (_t.input ->> 'mail_id')::bigint;
  _reply := btrim(coalesce(_t.output ->> 'reply', ''));
  if (_ticket is null) = (_mail is null) or char_length(_reply) not between 20 and 2000 then
    raise exception 'a checked reply needs one request and a text' using errcode = '22023';
  end if;
  _action := case when _ticket is not null then 'help.reply_facts' else 'mail.send' end;

  if _ticket is not null then
    select * into _k from ops.tickets where id = _ticket for update;
    -- A person answered or closed it meanwhile: nothing left to do.
    if _k.id is null or _k.status <> 'open' then
      return;
    end if;
  elsif exists (select 1 from ops.mail_in m where m.id = _mail and m.answered_at is not null) then
    return;
  end if;

  -- The person's own words decide what must wait, whatever the agents said about them.
  _why := ops.office_stop((_t.input ->> 'urgent')::boolean, case when _ticket is not null then _k.subject || E'\n' || _k.body
            else (select m.subject || E'\n' || coalesce(m.body, '') from ops.mail_in m where m.id = _mail) end);
  if _why is null and (_t.output ->> 'model_review') is distinct from 'true' then
    _why := 'No second look was possible.';
  end if;
  if _why is null and _k.user_id is not null and _k.user_id::text is distinct from _t.input ->> 'user_id' then
    _why := 'The request and the reply name different people.';
  end if;
  _why := coalesce(_why, ops.auto_blocked(_action, _k.user_id, _mail));
  if _why is null and md5(ops.request_facts(_ticket, _mail)::text) is distinct from (_t.output ->> 'facts_md5') then
    _why := 'The records changed while the reply was being written.';
  end if;

  if _why is null then
    insert into ops.auto_sent (action, task_id, ticket_id, mail_id, user_id, reply)
    values (_action, _task, _ticket, _mail, _k.user_id, _reply);
    if _ticket is not null then
      update ops.tickets set answer = _reply, status = 'answered', answered_at = now(), updated_at = now(),
                             category = coalesce(category, _t.input ->> 'category')
       where id = _ticket;
      perform ops.help_cancel_agent_work(_ticket);
      perform notify.enqueue('help-answered:' || _ticket, 'ops.help_answered', 'email', p.email::text, 'help_answered',
                             jsonb_build_object('fullName', p.full_name, 'subject', _k.subject))
         from public.profiles p where p.id = _k.user_id and p.email is not null;
    else
      perform ops.mail_deliver(_mail, _reply);
    end if;
    return;
  end if;

  if _ticket is not null then
    perform ops.task_create('support.send',
      (_t.input - 'notes') || jsonb_build_object(
        'reply', _reply, 'used_notes', '[]'::jsonb, 'confident', true, 'findings', '[]'::jsonb,
        'owner_brief', jsonb_build_object(
          'title', left('Reply about "' || coalesce(_t.input ->> 'subject', 'a request') || '"', 120),
          'summary', left('Written from the person''s own records and checked against them. ' || _why, 600),
          'risk', 'low')),
      _task, _task || ':support.send:');
  else
    perform ops.task_create('mail.send',
      (_t.input - 'notes' - 'reply') || jsonb_build_object(
        'draft', _reply, 'draft_label', 'Reply', 'findings', '[]'::jsonb,
        'to', coalesce(_t.input ->> 'from_name', 'Someone with no account'),
        'sections', jsonb_build_array(
          jsonb_build_object('label', 'From', 'text', coalesce(_t.input ->> 'from_email', '')),
          jsonb_build_object('label', 'They wrote', 'text', left(coalesce(_t.input ->> 'subject', '') || E'\n\n' || coalesce(_t.input ->> 'body', ''), 3000))),
        'owner_brief', jsonb_build_object(
          'title', left('Email reply about "' || coalesce(_t.input ->> 'subject', 'a question') || '"', 120),
          'summary', left('Written from the public course list and policies, and checked. ' || _why, 600),
          'risk', 'low')),
      _task, _task || ':mail.send:');
  end if;
end$$;

-- After a course suggestion's check: emailed if that is switched on, else it waits for the superadmin as before.
create or replace function ops.done_admissions_check(_task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _uid uuid;
begin
  select * into _t from ops.tasks where id = _task;
  if coalesce((_t.output ->> 'passed')::boolean, false) is not true then
    return;
  end if;
  _uid := (_t.input ->> 'user_id')::uuid;
  if ops.auto_blocked('admissions.send', _uid, null) is null then
    -- The same effect as an approval: it reads this task's own input.
    perform ops.effect_admissions_send(_task, null);
    insert into ops.auto_sent (action, task_id, user_id, reply)
    values ('admissions.send', _task, _uid, left(coalesce(_t.input ->> 'draft', ''), 4000));
  else
    perform ops.task_create('admissions.send', _t.input, _task, _task || ':admissions.send:');
  end if;
end$$;

-- ---------------------------------------------------------------------------
-- 5. The superadmin's switches and review
-- ---------------------------------------------------------------------------
create or replace function public.ops_owner_desk_auto(_action text, _on boolean)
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
  if _on is null or _action is null or _action not in ('help.reply_facts', 'mail.send', 'admissions.send') then
    raise exception 'That can''t be switched here.' using errcode = '22023';
  end if;
  select level into _from from ops.action_policy where action = _action for update;
  update ops.action_policy set level = case when _on then 'sampled' else 'ask' end where action = _action;
  perform public.write_audit('ops.desk_auto', 'action_policy', _action, jsonb_build_object('level', _from),
                             jsonb_build_object('level', case when _on then 'sampled' else 'ask' end));
end$$;

create or replace function public.ops_owner_mail_switch(_on boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change this.' using errcode = '42501';
  end if;
  update ops.mail_settings
     set enabled = coalesce(_on, false), since = case when _on and not enabled then now() else since end,
         last_pull_at = null, updated_by = auth.uid(), updated_at = now()
   where id;
  perform public.write_audit('ops.mail_switch', 'mail_settings', 'mailbox', null, jsonb_build_object('enabled', coalesce(_on, false)));
end$$;

-- The superadmin's mark on a reply that went out alone. One wrong reply opens the request again and puts that kind
-- back to asking, until they switch it on again.
create or replace function public.ops_owner_auto_mark(_id bigint, _verdict text)
returns void
language plpgsql security definer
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
  end if;
  perform public.write_audit('ops.auto_marked', 'auto_sent', _id::text, jsonb_build_object('verdict', _a.verdict),
                             jsonb_build_object('verdict', _verdict, 'action', _a.action));
end$$;

-- Everything Admin > Operations shows: counts per state, the switches, the mailbox and the last replies sent alone.
create or replace function public.ops_admin_operations()
returns jsonb
language plpgsql stable security definer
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
                          from (select * from ops.auto_sent order by sent_at desc limit 20) a
                          left join ops.tickets k on k.id = a.ticket_id left join ops.mail_in m on m.id = a.mail_id), '[]'::jsonb));
end$$;

-- ---------------------------------------------------------------------------
-- 6. Who may call what
-- ---------------------------------------------------------------------------
-- A task's facts, with their fingerprint. Only while an agent works on it, and only for the request the task is about.
create or replace function ops.answer_facts(_task bigint)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _f jsonb;
  _words text;
begin
  select * into _t from ops.tasks where id = _task;
  if _t.id is null or _t.state <> 'running'
     or _t.type not in ('payment.answer', 'onboarding.answer', 'mail.answer', 'facts.check') then
    raise exception 'task % has no records to read', _task using errcode = '42501';
  end if;
  _f := ops.request_facts((_t.input ->> 'ticket_id')::uuid, (_t.input ->> 'mail_id')::bigint);
  if _t.input ? 'ticket_id' then
    select k.subject || E'\n' || k.body into _words from ops.tickets k where k.id = (_t.input ->> 'ticket_id')::uuid;
  else
    select m.subject || E'\n' || coalesce(m.body, '') into _words from ops.mail_in m where m.id = (_t.input ->> 'mail_id')::bigint;
  end if;
  return jsonb_build_object('facts', _f, 'md5', md5(_f::text), 'stop', ops.office_stop((_t.input ->> 'urgent')::boolean, _words));
end$$;

create or replace function public.ops_svc_answer_facts(_task bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$ select ops.answer_facts(_task) $$;
-- Present once this migration is: the agents' code then uses these paths.
create or replace function public.ops_svc_office_ready()
returns boolean language sql stable security definer set search_path = ''
as $$ select true $$;
create or replace function public.ops_svc_mail_turn()
returns jsonb language sql security definer set search_path = ''
as $$ select ops.mail_turn() $$;
create or replace function public.ops_svc_mail_new(_ids text[])
returns text[] language sql stable security definer set search_path = ''
as $$ select ops.mail_new(_ids) $$;
create or replace function public.ops_svc_mail_receive(_mail jsonb)
returns text language sql security definer set search_path = ''
as $$ select ops.mail_receive(_mail) $$;
create or replace function public.ops_svc_mail_result(_ok boolean, _error text)
returns void language sql security definer set search_path = ''
as $$ select ops.mail_result(_ok, _error) $$;

revoke execute on function
  ops.public_facts(), ops.office_stop(boolean, text), ops.learner_facts(uuid), ops.request_facts(uuid, bigint), ops.answer_facts(bigint), ops.mail_turn(),
  ops.mail_result(boolean, text), ops.mail_new(text[]), ops.mail_receive(jsonb), ops.web_agent(text),
  ops.auto_blocked(text, uuid, bigint), ops.mail_deliver(bigint, text), ops.effect_mail_send(bigint, jsonb),
  ops.done_facts_check(bigint), ops.done_admissions_check(bigint)
  from public, anon, authenticated;
grant execute on function ops.answer_facts(bigint) to content_service;

revoke execute on function
  public.ops_svc_answer_facts(bigint), public.ops_svc_office_ready(), public.ops_svc_mail_turn(), public.ops_svc_mail_new(text[]),
  public.ops_svc_mail_receive(jsonb), public.ops_svc_mail_result(boolean, text)
  from public, anon, authenticated;
grant execute on function
  public.ops_svc_answer_facts(bigint), public.ops_svc_office_ready(), public.ops_svc_mail_turn(), public.ops_svc_mail_new(text[]),
  public.ops_svc_mail_receive(jsonb), public.ops_svc_mail_result(boolean, text)
  to service_role;

revoke execute on function
  public.ops_owner_desk_auto(text, boolean), public.ops_owner_mail_switch(boolean), public.ops_owner_auto_mark(bigint, text),
  public.ops_admin_operations()
  from public, anon;
grant execute on function
  public.ops_owner_desk_auto(text, boolean), public.ops_owner_mail_switch(boolean), public.ops_owner_auto_mark(bigint, text),
  public.ops_admin_operations()
  to authenticated;
