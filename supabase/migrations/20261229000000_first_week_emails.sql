-- First-week emails and a way out of reminder emails (docs/automation/first-week-emails.md). Phase 2 of the agent
-- operations design; Rishi, 2026-12-25: "Build it now, switch on later".
--
-- * Three emails to a new learner, counted from their first course: day 1 (only if no lesson was opened), day 3 (how to
--   ask for help) and day 7 (only if they finished a lesson and are still active). One of each per learner, ever.
-- * The text lives in learn.email_texts and is OFF until a superadmin switches that email on. What they saved is what is
--   sent, word for word; saving a changed text is a new approval, recorded in audit_log.
-- * Every reminder email (first week, quiet learner, live class) now carries an unsubscribe link that needs no sign-in.
--   Answers, receipts, certificates and account emails are not reminders and always go out.
-- Idempotent: safe to re-run.

-- ---------------------------------------------------------------------------
-- Reminder preferences
-- ---------------------------------------------------------------------------
create table if not exists learn.email_prefs (
  user_id           uuid primary key references public.profiles (id) on delete cascade,
  -- In the unsubscribe link. 244 random bits; it can only switch this person's reminders off or on.
  token             text not null unique check (token ~ '^[0-9a-f]{64}$'),
  reminders_off_at  timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table learn.email_prefs enable row level security;
revoke all on learn.email_prefs from public, anon, authenticated;

create or replace function learn.reminders_on(_user uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select not exists (select 1 from learn.email_prefs p where p.user_id = _user and p.reminders_off_at is not null);
$$;

-- The learner's unsubscribe token, made the first time it is needed.
create or replace function learn.reminder_token(_user uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _token text;
begin
  insert into learn.email_prefs (user_id, token)
  values (_user, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  on conflict (user_id) do nothing;
  select p.token into _token from learn.email_prefs p where p.user_id = _user;
  return _token;
end$$;

-- The link in the emails, used without signing in. Off also drops reminders still waiting to go out.
-- False when the token isn't known.
create or replace function public.learn_set_reminders(_token text, _on boolean)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _user uuid;
begin
  if _on is null or coalesce(_token, '') !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  update learn.email_prefs p
     set reminders_off_at = case when _on then null else coalesce(p.reminders_off_at, now()) end, updated_at = now()
   where p.token = _token
  returning p.user_id into _user;
  if _user is null then
    return false;
  end if;
  if not _on then
    delete from notify.outbox o
     where o.status = 'pending' and o.template in ('first_week', 'learner_inactive', 'live_session_reminder')
       and o.payload ->> 'unsubscribeToken' = _token;
  end if;
  return true;
end$$;

-- ---------------------------------------------------------------------------
-- The first-week emails
-- ---------------------------------------------------------------------------
create table if not exists learn.email_texts (
  key          text primary key check (key in ('first_start', 'first_ask', 'first_week')),
  position     smallint not null,
  subject      text not null check (char_length(subject) between 3 and 120),
  body         text not null check (char_length(body) between 20 and 1500),
  enabled      boolean not null default false,
  approved_by  uuid references public.profiles (id) on delete set null,
  approved_at  timestamptz,
  updated_at   timestamptz not null default now(),
  -- An email can only be on once someone has approved its text.
  check (not enabled or approved_at is not null)
);
alter table learn.email_texts enable row level security;
revoke all on learn.email_texts from public, anon, authenticated;

insert into learn.email_texts (key, position, subject, body) values
  ('first_start', 1, 'Start {course} with one lesson',
   E'You''ve joined {course}. The best first step is a small one: open the first lesson and finish it.\n\nThen pick two or three times this week that you can keep, and put them in your calendar.'),
  ('first_ask', 2, 'Stuck on something in {course}?',
   E'If a lesson in {course} doesn''t make sense, use the "Ask the tutor" box under it. The tutor is an AI that answers from the course text.\n\nIf something on the site isn''t working, open Help from your dashboard and tell us what happened.'),
  ('first_week', 3, 'Your first week in {course}',
   E'You''ve finished {done} of {total} lessons in {course} in your first week. Well done for getting started.\n\nThe next lesson is ready when you are.')
on conflict (key) do nothing;

alter table learn.nudges drop constraint if exists nudges_kind_check;
alter table learn.nudges add constraint nudges_kind_check
  check (kind in ('inactive', 'certificate', 'live_24h', 'live_1h', 'first_start', 'first_ask', 'first_week'));

-- Queues the first-week emails that are due and switched on. Returns how many.
create or replace function learn.first_week_run()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  -- The free email plan sends 100 a day in total; sign-in and receipt emails need room too.
  _cap constant integer := 40;
  _left integer;
  _n integer := 0;
  _r record;
begin
  if to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is null then
    return 0;
  end if;
  select _cap - count(*)::int into _left from learn.nudges n
   where n.kind in ('first_start', 'first_ask', 'first_week')
     and n.sent_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  if _left <= 0 then
    return 0;
  end if;
  for _r in
    with firsts as (
      select distinct on (e.user_id) e.user_id, e.course_id, e.enrolled_at, e.completed_at
        from public.enrollments e
       order by e.user_id, e.enrolled_at, e.course_id
    ), due as (
      select f.*, case
               when f.enrolled_at between now() - interval '3 days' and now() - interval '20 hours' then 'first_start'
               when f.enrolled_at between now() - interval '6 days' and now() - interval '3 days' then 'first_ask'
               when f.enrolled_at between now() - interval '10 days' and now() - interval '7 days' then 'first_week'
             end as kind
        from firsts f
       where f.enrolled_at between now() - interval '10 days' and now() - interval '20 hours' and f.completed_at is null
    )
    select d.user_id, d.kind, p.email, p.full_name, c.slug, c.title, t.subject, t.body, s.done, s.total
      from due d
      join learn.email_texts t on t.key = d.kind and t.enabled
      join public.courses c on c.id = d.course_id and c.status = 'published'
      join public.profiles p on p.id = d.user_id and p.email is not null and not p.is_suspended
      cross join lateral (
        select (select count(*) from public.lessons l where l.course_id = d.course_id)::int as total,
               count(*)::int as opened,
               (count(*) filter (where lp.completed_at is not null))::int as done,
               max(lp.last_viewed_at) as seen_at
          from public.lesson_progress lp where lp.user_id = d.user_id and lp.course_id = d.course_id) s
     where learn.reminders_on(d.user_id)
       and case d.kind
             when 'first_start' then s.opened = 0 and s.total > 0
             -- The email is about the tutor, so only while the tutor is on.
             when 'first_ask' then coalesce((select ls.tutor_enabled from learn.settings ls), false)
             -- Quiet learners get the quiet-learner reminder instead, never both.
             when 'first_week' then s.done > 0 and s.seen_at > now() - interval '6 days'
           end
       and not exists (select 1 from learn.nudges n
                        where n.user_id = d.user_id
                          and (n.kind = d.kind
                               -- Never two of these within a day.
                               or (n.kind in ('inactive', 'first_start', 'first_ask', 'first_week') and n.sent_at > now() - interval '20 hours')))
     order by d.enrolled_at, d.user_id
     limit _left
  loop
    insert into learn.nudges (user_id, kind, ref) values (_r.user_id, _r.kind, 'once') on conflict do nothing;
    if found then
      perform notify.enqueue('learn-first-week:' || _r.kind || ':' || _r.user_id, 'learn.first_week', 'email', _r.email, 'first_week',
        jsonb_build_object('fullName', _r.full_name, 'courseSlug', _r.slug,
          'subject', learn.fill_text(_r.subject, _r.title, _r.done, _r.total),
          'body', learn.fill_text(_r.body, _r.title, _r.done, _r.total),
          'unsubscribeToken', learn.reminder_token(_r.user_id)));
      _n := _n + 1;
    end if;
  end loop;
  return _n;
end$$;

-- {done} and {total} first, so a course title can never be read as a placeholder.
create or replace function learn.fill_text(_text text, _course text, _done integer, _total integer)
returns text
language sql immutable
set search_path = ''
as $$
  select replace(replace(replace(_text, '{done}', _done::text), '{total}', _total::text), '{course}', _course);
$$;

-- Scanner: once an hour, daytime in India only.
create or replace function ops.scan_first_week()
returns integer
language plpgsql security definer
set search_path = ''
as $$
begin
  if extract(hour from now() at time zone 'Asia/Kolkata') not between 9 and 19 then
    return 0;
  end if;
  return learn.first_week_run();
end$$;

insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('first-week', 'learner-success', 'scan_first_week', 60,
   'Emails new learners on day 1, 3 and 7 of their first course, for each email switched on in Admin > Learning.')
on conflict (key) do update set fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;

update ops.agents
   set job = 'Emails new learners in their first week and learners who went quiet for 7 days, congratulates new certificate holders, and reminds enrolled learners a day and an hour before live classes.'
 where key = 'learner-success';

-- These wait while the stop switch is on, like the other agent emails.
create or replace function notify.held(_template text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select _template in ('newsletter', 'admissions_suggestion', 'instructor_checklist', 'first_week') and ops.stopped();
$$;

-- ---------------------------------------------------------------------------
-- Admin > Learning
-- ---------------------------------------------------------------------------
create or replace function public.learn_admin_first_week()
returns table (key text, subject text, body text, enabled boolean, approved_at timestamptz, sent_30d integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select t.key, t.subject, t.body, t.enabled, t.approved_at,
           (select count(*)::int from learn.nudges n where n.kind = t.key and n.sent_at > now() - interval '30 days')
      from learn.email_texts t order by t.position;
end$$;

-- Superadmin only: saves the text and whether it goes out. Saving it switched on is the approval of exactly this text.
create or replace function public.learn_owner_save_first_week(_key text, _subject text, _body text, _on boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _old learn.email_texts;
  _s text := btrim(regexp_replace(coalesce(_subject, ''), '\s+', ' ', 'g'));
  _b text := btrim(replace(coalesce(_body, ''), E'\r', ''), E' \n\t');
  _rest text;
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change these emails.' using errcode = '42501';
  end if;
  select * into _old from learn.email_texts t where t.key = _key for update;
  if not found then
    raise exception 'unknown email' using errcode = '22023';
  end if;
  if char_length(_s) not between 3 and 120 or char_length(_b) not between 20 and 1500 then
    raise exception 'The subject needs 3 to 120 characters and the text 20 to 1500.' using errcode = '22023';
  end if;
  _rest := replace(_s || ' ' || _b, '{course}', '');
  if _key = 'first_week' then
    _rest := replace(replace(_rest, '{done}', ''), '{total}', '');
  end if;
  if _rest ~ '[{}]' then
    raise exception 'This email can only use %.', case when _key = 'first_week' then '{course}, {done} and {total}' else '{course}' end
      using errcode = '22023';
  end if;
  update learn.email_texts t
     set subject = _s, body = _b, enabled = coalesce(_on, false),
         approved_by = case when coalesce(_on, false) then auth.uid() end,
         approved_at = case when coalesce(_on, false) then now() end, updated_at = now()
   where t.key = _key;
  perform public.write_audit('learn.first_week_saved', 'learn_email_text', _key,
    jsonb_build_object('subject', _old.subject, 'body', _old.body, 'enabled', _old.enabled),
    jsonb_build_object('subject', _s, 'body', _b, 'enabled', coalesce(_on, false)));
end$$;

-- ---------------------------------------------------------------------------
-- Existing reminders: skip people who opted out, and carry the unsubscribe token
-- ---------------------------------------------------------------------------
create or replace function learn.nudge_run()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _s learn.settings;
  _n integer := 0;
  _r record;
begin
  select * into _s from learn.settings;
  if to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is null then
    return 0;
  end if;
  if _s.nudge_inactive then
    for _r in
      select e.user_id, e.course_id, p.email, p.full_name, c.title, c.slug
        from public.enrollments e
        join public.profiles p on p.id = e.user_id
        join public.courses c on c.id = e.course_id
       where e.completed_at is null and c.status = 'published' and p.email is not null and not p.is_suspended
         and learn.reminders_on(e.user_id)
         and coalesce((select max(lp.last_viewed_at) from public.lesson_progress lp
                        where lp.user_id = e.user_id and lp.course_id = e.course_id), e.enrolled_at)
             between now() - interval '30 days' and now() - interval '7 days'
         -- At most one reminder per course every 14 days.
         and not exists (select 1 from learn.nudges n
                          where n.user_id = e.user_id and n.kind = 'inactive' and n.ref = e.course_id::text
                            and n.sent_at > now() - interval '14 days')
       limit 200
    loop
      insert into learn.nudges (user_id, kind, ref) values (_r.user_id, 'inactive', _r.course_id::text)
      on conflict (user_id, kind, ref) do update set sent_at = now();
      perform notify.enqueue('learn-inactive:' || _r.user_id || ':' || _r.course_id || ':' || (now() at time zone 'Asia/Kolkata')::date,
        'learn.inactive', 'email', _r.email, 'learner_inactive',
        jsonb_build_object('fullName', _r.full_name, 'courseTitle', _r.title, 'courseSlug', _r.slug,
                           'unsubscribeToken', learn.reminder_token(_r.user_id)));
      _n := _n + 1;
    end loop;
  end if;
  if _s.nudge_certificate then
    for _r in
      select ce.id, ce.user_id, ce.code, ce.course_title, p.email, p.full_name
        from public.certificates ce join public.profiles p on p.id = ce.user_id
       where ce.revoked_at is null and ce.issued_at > now() - interval '3 days' and p.email is not null
         and not exists (select 1 from learn.nudges n where n.user_id = ce.user_id and n.kind = 'certificate' and n.ref = ce.id::text)
       limit 200
    loop
      insert into learn.nudges (user_id, kind, ref) values (_r.user_id, 'certificate', _r.id::text) on conflict do nothing;
      perform notify.enqueue('learn-certificate:' || _r.id, 'learn.certificate', 'email', _r.email, 'certificate_congrats',
        jsonb_build_object('fullName', _r.full_name, 'courseTitle', _r.course_title, 'code', _r.code));
      _n := _n + 1;
    end loop;
  end if;
  return _n;
end$$;

create or replace function ops.scan_live_reminders()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer := 0;
  _r record;
  _ref text;
  _when text;
begin
  if not coalesce((select s.nudge_live from learn.settings s), false) then
    return 0;
  end if;
  if to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is null then
    return 0;
  end if;
  for _r in
    select ls.id as session_id, ls.title as session_title, ls.starts_at, ls.duration_minutes,
           c.title as course_title, c.slug as course_slug, e.user_id, p.email, p.full_name,
           case when ls.starts_at <= now() + interval '75 minutes' then 'live_1h' else 'live_24h' end as kind
      from public.live_sessions ls
      join public.courses c on c.id = ls.course_id and c.status = 'published'
      join public.enrollments e on e.course_id = ls.course_id and (ls.audience = 'all' or e.tier = 'cohort')
      join public.profiles p on p.id = e.user_id
     where ls.status = 'scheduled'
       and (ls.starts_at between now() + interval '30 minutes' and now() + interval '75 minutes'
            or ls.starts_at between now() + interval '20 hours' and now() + interval '26 hours')
       and p.email is not null and not p.is_suspended
       and learn.reminders_on(e.user_id)
     order by ls.starts_at, e.user_id
     limit 500
  loop
    _ref := _r.session_id::text || ':' || extract(epoch from _r.starts_at)::bigint::text;
    insert into learn.nudges (user_id, kind, ref) values (_r.user_id, _r.kind, _ref) on conflict do nothing;
    if found then
      _when := to_char(_r.starts_at at time zone 'Asia/Kolkata', 'Dy DD Mon, FMHH12:MI AM') || ' IST';
      perform notify.enqueue('learn-live:' || _r.kind || ':' || _ref || ':' || _r.user_id, 'learn.live_reminder', 'email',
        _r.email, 'live_session_reminder',
        jsonb_build_object('fullName', _r.full_name, 'courseTitle', _r.course_title, 'courseSlug', _r.course_slug,
                           'sessionTitle', _r.session_title, 'startsAt', _r.starts_at, 'startsAtLabel', _when,
                           'durationMinutes', _r.duration_minutes, 'soon', _r.kind = 'live_1h',
                           'unsubscribeToken', learn.reminder_token(_r.user_id)));
      _n := _n + 1;
    end if;
  end loop;
  return _n;
end$$;

create or replace function ops.scan_compliance()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _key text := 'compliance:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
  _s public.billing_settings;
  _facts jsonb;
begin
  if exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  select * into _s from public.billing_settings where id;
  _facts := jsonb_build_object(
    'week', split_part(_key, ':', 2),
    'period', 'day',
    'billing', jsonb_build_object(
      'seller_name', coalesce(btrim(_s.seller_name), ''),
      'gstin_set', _s.seller_gstin is not null,
      'gstin_format_ok', coalesce(_s.seller_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$', false),
      'gstin_matches_state', coalesce(left(_s.seller_gstin, 2) = _s.seller_state_code, false),
      'state_code', _s.seller_state_code,
      'address_set', char_length(btrim(coalesce(_s.seller_address, ''))) >= 10,
      'sac_code', _s.sac_code,
      'gst_rate', _s.gst_rate),
    -- Invoices and credit notes of the last 90 days whose GST maths is off.
    'invoice_errors', coalesce((
      select jsonb_agg(x.v order by x.issued_at) from (
        select i.issued_at, jsonb_build_object(
                 'number', i.number, 'kind', i.kind,
                 'taxable_paise', i.taxable_paise, 'gst_rate', i.gst_rate,
                 'cgst_paise', i.cgst_paise, 'sgst_paise', i.sgst_paise, 'igst_paise', i.igst_paise,
                 'total_paise', i.total_paise, 'intra_state', c.intra,
                 'problems', array_remove(array[
                   case when abs((i.cgst_paise + i.sgst_paise + i.igst_paise) - i.taxable_paise * i.gst_rate / 100.0) > 1
                        then 'tax' end,
                   case when c.intra and i.igst_paise <> 0 then 'igst_in_state' end,
                   case when not c.intra and (i.cgst_paise + i.sgst_paise) <> 0 then 'cgst_sgst_out_of_state' end,
                   case when i.total_paise <> i.taxable_paise + i.cgst_paise + i.sgst_paise + i.igst_paise then 'total' end
                 ], null)) as v
          from public.invoices i
          cross join lateral (
            select (i.seller ->> 'state_code') is null or (i.buyer ->> 'state_code') is null
                   or (i.seller ->> 'state_code') = (i.buyer ->> 'state_code') as intra) c
         where i.issued_at > now() - interval '90 days'
           and (abs((i.cgst_paise + i.sgst_paise + i.igst_paise) - i.taxable_paise * i.gst_rate / 100.0) > 1
                or (c.intra and i.igst_paise <> 0)
                or (not c.intra and (i.cgst_paise + i.sgst_paise) <> 0)
                or i.total_paise <> i.taxable_paise + i.cgst_paise + i.sgst_paise + i.igst_paise)
         order by i.issued_at
         limit 20) x), '[]'::jsonb),
    -- Per numbering series (INV/2026-27, CN/2026-27): issued, highest, missing and repeated numbers.
    'numbering', coalesce((
      select jsonb_agg(jsonb_build_object(
               'series', s.series, 'kind', s.kind, 'issued', s.issued, 'highest', s.highest,
               'counter', coalesce(ic.last, 0),
               'missing', coalesce((
                 select jsonb_agg(g order by g) from (
                   select g from generate_series(1, greatest(s.highest, coalesce(ic.last, 0))) g
                    where not exists (select 1 from public.invoices i2
                                       where split_part(i2.number, '/', 1) || '/' || split_part(i2.number, '/', 2) = s.series
                                         and case when split_part(i2.number, '/', 3) ~ '^[0-9]{1,9}$'
                                                  then split_part(i2.number, '/', 3)::int end = g)
                    order by g limit 20) m), '[]'::jsonb),
               'repeated', s.repeated) order by s.series)
        from (
          select split_part(i.number, '/', 1) || '/' || split_part(i.number, '/', 2) as series,
                 min(i.kind) as kind, count(*)::int as issued,
                 max(split_part(i.number, '/', 3)::int) as highest,
                 (count(*) - count(distinct split_part(i.number, '/', 3)::int))::int as repeated
            from public.invoices i
           where i.number ~ '^(INV|CN)/[0-9]{4}-[0-9]{2}/[0-9]{1,9}$'
           group by 1
        ) s
        left join public.invoice_counters ic on ic.series = s.series), '[]'::jsonb),
    'paid_without_invoice', (
      select count(*)::int from public.orders o
       where o.status in ('paid', 'refunded')
         and not exists (select 1 from public.invoices i where i.order_id = o.id and i.kind = 'invoice')),
    'refunded_without_credit_note', (
      select count(*)::int from public.orders o
       where o.status = 'refunded'
         and not exists (select 1 from public.invoices i where i.order_id = o.id and i.kind = 'credit_note')),
    -- Reminder emails are marketing-type mail: count the ones that went out without an unsubscribe link.
    'marketing_emails_30d', (
      select count(*)::int from notify.outbox o
       where o.template in ('learner_inactive', 'live_session_reminder', 'first_week')
         and not (o.payload ? 'unsubscribeToken') and o.created_at > now() - interval '30 days'));
  perform ops.task_create('compliance.check', _facts, null, _key);
  return 1;
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
revoke execute on function
  learn.reminders_on(uuid), learn.reminder_token(uuid), learn.first_week_run(),
  learn.fill_text(text, text, integer, integer), ops.scan_first_week()
  from public, anon, authenticated;
revoke execute on function
  public.learn_admin_first_week(), public.learn_owner_save_first_week(text, text, text, boolean), public.learn_set_reminders(text, boolean)
  from public, anon, authenticated;
grant execute on function public.learn_admin_first_week(), public.learn_owner_save_first_week(text, text, text, boolean) to authenticated;
grant execute on function public.learn_set_reminders(text, boolean) to anon, authenticated;
