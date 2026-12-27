-- Warm learners and course suggestions (docs/automation/warm-learners.md). Rishi, 2026-12-27: "track targeted visitors
-- like who visited websites frequently and complete the free course etc. are more prone for buying course keep sending
-- them ads and notifications".
--
-- * Where a sign-up came from (learn.signup_sources): the campaign link a person first arrived with, saved once.
-- * Which course pages a signed-in learner opens (learn.course_views): one row per learner, course and day.
-- * A score per learner from what the academy already knows: free course finished, lessons finished, days studied,
--   paid course pages and checkout opened. Five points or more is a "warm" learner. Staff are never scored.
-- * Two nudges, both OFF until switched on in Admin > Learning:
--     - a card on the learner's own dashboard that points to one paid course;
--     - one email per suggested course, only to learners who ticked "Email me course suggestions", in words the
--       superadmin approved, with the stop link every reminder has. The stop switch holds it.
-- Nothing here reads or stores anything about people who are not signed in.
-- Idempotent: safe to re-run.

-- ---------------------------------------------------------------------------
-- 1. Where a sign-up came from
-- ---------------------------------------------------------------------------
create table if not exists learn.signup_sources (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  source       text not null check (source ~ '^[a-z0-9_.-]{1,40}$'),
  medium       text check (medium is null or medium ~ '^[a-z0-9_.-]{1,40}$'),
  campaign     text check (campaign is null or campaign ~ '^[a-z0-9_.-]{1,40}$'),
  landing      text check (landing is null or (char_length(landing) <= 120 and landing ~ '^/[a-zA-Z0-9/_-]*$')),
  -- True when the account was at most two days old: only these count as sign-ups from that link.
  new_account  boolean not null default false,
  noted_at     timestamptz not null default now()
);
alter table learn.signup_sources enable row level security;
revoke all on learn.signup_sources from public, anon, authenticated;

-- Called once after sign-in with the values of the first-party campaign cookie. The first call wins. Values that
-- don't have the cookie's shape are ignored without an error, so a damaged cookie is simply dropped.
create or replace function public.learn_note_source(_source text, _medium text default null, _campaign text default null, _landing text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _ok constant text := '^[a-z0-9_.-]{1,40}$';
begin
  if _uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if coalesce(_source, '') !~ _ok then
    return;
  end if;
  insert into learn.signup_sources (user_id, source, medium, campaign, landing, new_account)
  select p.id, _source,
         case when _medium ~ _ok then _medium end,
         case when _campaign ~ _ok then _campaign end,
         case when char_length(_landing) <= 120 and _landing ~ '^/[a-zA-Z0-9/_-]*$' then _landing end,
         p.created_at > now() - interval '2 days'
    from public.profiles p where p.id = _uid
  on conflict (user_id) do nothing;
end$$;

-- ---------------------------------------------------------------------------
-- 2. Course pages a signed-in learner opens
-- ---------------------------------------------------------------------------
create table if not exists learn.course_views (
  user_id         uuid not null references public.profiles (id) on delete cascade,
  course_id       uuid not null references public.courses (id) on delete cascade,
  day             date not null,
  views           smallint not null default 0 check (views between 0 and 50),
  checkout_views  smallint not null default 0 check (checkout_views between 0 and 50),
  primary key (user_id, course_id, day)
);
create index if not exists course_views_day_idx on learn.course_views (day);
alter table learn.course_views enable row level security;
revoke all on learn.course_views from public, anon, authenticated;

-- The course page and the checkout page call this for a signed-in person. An unknown or unpublished course is ignored.
create or replace function public.learn_note_course_view(_slug text, _checkout boolean default false)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _course uuid;
begin
  if _uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select c.id into _course from public.courses c where c.slug = _slug and c.status = 'published';
  if _course is null then
    return;
  end if;
  insert into learn.course_views as v (user_id, course_id, day, views, checkout_views)
  values (_uid, _course, (now() at time zone 'Asia/Kolkata')::date,
          case when coalesce(_checkout, false) then 0 else 1 end, case when coalesce(_checkout, false) then 1 else 0 end)
  on conflict (user_id, course_id, day) do update
    set views = least(v.views + excluded.views, 50), checkout_views = least(v.checkout_views + excluded.checkout_views, 50);
end$$;

-- ---------------------------------------------------------------------------
-- 3. "Email me course suggestions": off for everyone until they tick it
-- ---------------------------------------------------------------------------
alter table learn.email_prefs add column if not exists offers_on_at timestamptz;

create or replace function public.learn_my_offers()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from learn.email_prefs p where p.user_id = auth.uid() and p.offers_on_at is not null);
$$;

-- The learner's own switch, on their profile and on the dashboard card. Off also drops a suggestion still waiting to go out.
create or replace function public.learn_set_my_offers(_on boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _token text;
begin
  if _uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if _on is null then
    raise exception 'on or off is needed' using errcode = '22023';
  end if;
  _token := learn.reminder_token(_uid);
  update learn.email_prefs p
     set offers_on_at = case when _on then coalesce(p.offers_on_at, now()) end, updated_at = now()
   where p.user_id = _uid;
  if not _on then
    delete from notify.outbox o
     where o.status = 'pending' and o.template = 'course_suggestion' and o.payload ->> 'unsubscribeToken' = _token;
  end if;
end$$;

-- The stop link in reminder emails now also ends course suggestions, and drops one still waiting. Turning reminders
-- back on with the same link does not turn suggestions back on: that needs the learner's own tick again.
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
     set reminders_off_at = case when _on then null else coalesce(p.reminders_off_at, now()) end,
         offers_on_at = case when _on then p.offers_on_at end,
         updated_at = now()
   where p.token = _token
  returning p.user_id into _user;
  if _user is null then
    return false;
  end if;
  if not _on then
    delete from notify.outbox o
     where o.status = 'pending' and o.template in ('first_week', 'learner_inactive', 'live_session_reminder', 'course_suggestion')
       and o.payload ->> 'unsubscribeToken' = _token;
  end if;
  return true;
end$$;

-- ---------------------------------------------------------------------------
-- 4. Settings: the dashboard card and the email, both off
-- ---------------------------------------------------------------------------
create table if not exists learn.suggest_settings (
  id           boolean primary key default true check (id),
  in_app       boolean not null default false,
  subject      text not null check (char_length(subject) between 3 and 120),
  body         text not null check (char_length(body) between 20 and 1500),
  email_on     boolean not null default false,
  approved_by  uuid references public.profiles (id) on delete set null,
  approved_at  timestamptz,
  updated_by   uuid,
  updated_at   timestamptz not null default now(),
  -- The email can only be on once someone has approved its text.
  check (not email_on or approved_at is not null)
);
alter table learn.suggest_settings enable row level security;
revoke all on learn.suggest_settings from public, anon, authenticated;

insert into learn.suggest_settings (subject, body) values
  ('A next step: {course}',
   E'You''ve been learning steadily at Ship AI Academy, so here is one course that could come next: {course}.\n\nThe course page lists every lesson and what you build. Have a look and decide in your own time.')
on conflict (id) do nothing;

alter table learn.nudges drop constraint if exists nudges_kind_check;
alter table learn.nudges add constraint nudges_kind_check
  check (kind in ('inactive', 'certificate', 'live_24h', 'live_1h', 'first_start', 'first_ask', 'first_week',
                  'next_course', 'next_course_hide'));

-- ---------------------------------------------------------------------------
-- 5. The score
-- ---------------------------------------------------------------------------
-- A paid course a learner could be pointed to when they haven't looked at one themselves: the next paid course of a
-- learning path they have started, else the first paid course in the catalogue.
create or replace function learn.next_paid_course(_user uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select c.id
    from public.courses c
    left join public.learning_path_courses pc on pc.course_id = c.id
   where c.status = 'published' and (c.price_paise > 0 or c.cohort_price_paise is not null)
     and c.title !~* '^\s*\[test\]' and c.slug not like 'test-%'
     and not exists (select 1 from public.enrollments e where e.user_id = _user and e.course_id = c.id)
   order by exists (select 1 from public.learning_path_courses mine
                      join public.enrollments e on e.course_id = mine.course_id and e.user_id = _user
                     where mine.path_id = pc.path_id) desc,
            pc.position nulls last, c.published_at nulls last, c.id
   limit 1;
$$;

-- One row per warm learner (five points or more), or for one learner when _only is given. Points:
--   3  finished a free course
--   2  finished three or more lessons in the last 14 days (1 for one or two)
--   2  studied on three or more days in the last 14
--   3  opened the page of a paid course they don't have on two or more days in the last 14 (1 for one day)
--   4  opened the checkout, or started an order, for a paid course they don't have in the last 14 days
-- Left out: suspended accounts, admins and instructors, and people who already have every paid course.
create or replace function learn.warm_scores(_only uuid default null)
returns table (user_id uuid, score integer, reasons text[], course_id uuid)
language sql stable security definer
set search_path = ''
as $$
  with paid as materialized (
    select c.id from public.courses c
     where c.status = 'published' and (c.price_paise > 0 or c.cohort_price_paise is not null)
       and c.title !~* '^\s*\[test\]' and c.slug not like 'test-%'
  ), people as (
    select p.id from public.profiles p
     where (_only is null or p.id = _only) and not p.is_suspended
       and not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role in ('admin', 'instructor'))
       and exists (select 1 from paid c
                    where not exists (select 1 from public.enrollments e where e.user_id = p.id and e.course_id = c.id))
  ), lessons as (
    select x.user_id,
           (count(*) filter (where x.done))::int as done_14d,
           (count(distinct (x.at at time zone 'Asia/Kolkata')::date))::int as days_14d
      from (select lp.user_id, false as done, lp.last_viewed_at as at from public.lesson_progress lp
             where lp.last_viewed_at > now() - interval '14 days' and (_only is null or lp.user_id = _only)
            union all
            select lp.user_id, true, lp.completed_at from public.lesson_progress lp
             where lp.completed_at > now() - interval '14 days' and (_only is null or lp.user_id = _only)) x
     group by x.user_id
  ), free_done as (
    select distinct e.user_id
      from public.enrollments e join public.courses c on c.id = e.course_id
     where e.completed_at is not null and c.price_paise = 0 and (_only is null or e.user_id = _only)
  ), views as (
    select v.user_id, v.course_id,
           (count(*) filter (where v.views > 0))::int as days, sum(v.views)::int as views, sum(v.checkout_views)::int as checkouts
      from learn.course_views v join paid c on c.id = v.course_id
     where v.day > (now() at time zone 'Asia/Kolkata')::date - 14 and (_only is null or v.user_id = _only)
       and not exists (select 1 from public.enrollments e where e.user_id = v.user_id and e.course_id = v.course_id)
     group by v.user_id, v.course_id
  ), started as (
    select o.user_id, o.course_id
      from public.orders o join paid c on c.id = o.course_id
     where o.status in ('created', 'cancelled') and o.created_at > now() - interval '14 days' and (_only is null or o.user_id = _only)
       and not exists (select 1 from public.enrollments e where e.user_id = o.user_id and e.course_id = o.course_id)
     group by o.user_id, o.course_id
  ), interest as (
    select coalesce(v.user_id, s.user_id) as user_id, coalesce(v.course_id, s.course_id) as course_id,
           coalesce(v.days, 0) as days, coalesce(v.views, 0) as views,
           (coalesce(v.checkouts, 0) > 0 or s.user_id is not null) as checkout
      from views v full join started s on s.user_id = v.user_id and s.course_id = v.course_id
  ), top as (
    -- The paid course each person looked at most: checkout first, then days, then visits.
    select distinct on (i.user_id) i.user_id, i.course_id, i.days, i.checkout
      from interest i
     order by i.user_id, i.checkout desc, i.days desc, i.views desc, i.course_id
  ), signals as (
    select p.id as user_id, (f.user_id is not null) as free_done,
           coalesce(l.done_14d, 0) as done_14d, coalesce(l.days_14d, 0) as days_14d,
           coalesce(t.days, 0) as view_days, coalesce(t.checkout, false) as checkout, t.course_id as top_course
      from people p
      left join free_done f on f.user_id = p.id
      left join lessons l on l.user_id = p.id
      left join top t on t.user_id = p.id
  ), scored as (
    select s.*,
           case when s.free_done then 3 else 0 end
           + case when s.done_14d >= 3 then 2 when s.done_14d >= 1 then 1 else 0 end
           + case when s.days_14d >= 3 then 2 else 0 end
           + case when s.view_days >= 2 then 3 when s.view_days = 1 then 1 else 0 end
           + case when s.checkout then 4 else 0 end as score
      from signals s
  )
  select s.user_id, s.score,
         array_remove(array[
           case when s.checkout then 'Opened the checkout for a paid course in the last 14 days' end,
           case when s.view_days >= 2 then 'Opened a paid course page on ' || s.view_days || ' days in the last 14'
                when s.view_days = 1 then 'Opened a paid course page in the last 14 days' end,
           case when s.free_done then 'Finished a free course' end,
           case when s.done_14d = 1 then 'Finished 1 lesson in the last 14 days'
                when s.done_14d > 1 then 'Finished ' || s.done_14d || ' lessons in the last 14 days' end,
           case when s.days_14d >= 3 then 'Studied on ' || s.days_14d || ' days in the last 14' end
         ], null),
         coalesce(s.top_course, learn.next_paid_course(s.user_id))
    from scored s
   where s.score >= 5;
$$;

-- ---------------------------------------------------------------------------
-- 6. The email
-- ---------------------------------------------------------------------------
-- Queues course suggestions that are due. One email per learner and course, ever; at most one suggestion in 14 days;
-- never within 20 hours of another reminder. Returns how many.
create or replace function learn.suggest_run()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  -- The free email plan sends 100 a day in total; sign-in, receipt and first-week emails need room too.
  _cap constant integer := 20;
  _cfg learn.suggest_settings;
  _left integer;
  _n integer := 0;
  _r record;
begin
  select * into _cfg from learn.suggest_settings;
  if not coalesce(_cfg.email_on, false) or to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is null then
    return 0;
  end if;
  select _cap - count(*)::int into _left from learn.nudges n
   where n.kind = 'next_course'
     and n.sent_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  if _left <= 0 then
    return 0;
  end if;
  for _r in
    select w.user_id, w.course_id, p.email, p.full_name, c.slug, c.title
      from learn.warm_scores() w
      join public.profiles p on p.id = w.user_id and p.email is not null
      join public.courses c on c.id = w.course_id
      join learn.email_prefs ep on ep.user_id = w.user_id and ep.offers_on_at is not null
     where not exists (select 1 from learn.nudges n
                        where n.user_id = w.user_id
                          and ((n.kind in ('next_course', 'next_course_hide') and n.ref = w.course_id::text)
                               or (n.kind = 'next_course' and n.sent_at > now() - interval '14 days')
                               or (n.kind in ('inactive', 'first_start', 'first_ask', 'first_week') and n.sent_at > now() - interval '20 hours')))
     order by w.score desc, w.user_id
     limit _left
  loop
    insert into learn.nudges (user_id, kind, ref) values (_r.user_id, 'next_course', _r.course_id::text) on conflict do nothing;
    if found then
      perform notify.enqueue('learn-next-course:' || _r.user_id || ':' || _r.course_id, 'learn.course_suggestion', 'email', _r.email,
        'course_suggestion',
        jsonb_build_object('fullName', _r.full_name, 'courseSlug', _r.slug,
          'subject', replace(_cfg.subject, '{course}', _r.title),
          'body', replace(_cfg.body, '{course}', _r.title),
          'unsubscribeToken', learn.reminder_token(_r.user_id)));
      _n := _n + 1;
    end if;
  end loop;
  return _n;
end$$;

-- Scanner: once an hour, daytime in India only. Also forgets course page visits older than 90 days.
create or replace function ops.scan_course_suggestions()
returns integer
language plpgsql security definer
set search_path = ''
as $$
begin
  delete from learn.course_views v where v.day < (now() at time zone 'Asia/Kolkata')::date - 90;
  if extract(hour from now() at time zone 'Asia/Kolkata') not between 9 and 19 then
    return 0;
  end if;
  return learn.suggest_run();
end$$;

insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('course-suggestions', 'learner-success', 'scan_course_suggestions', 60,
   'Emails one course suggestion to warm learners who asked for suggestions, once the email is switched on in Admin > Learning.')
on conflict (key) do update set fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;

update ops.agents
   set job = 'Emails new learners in their first week and learners who went quiet for 7 days, congratulates new certificate holders, reminds enrolled learners before live classes, and suggests a next course to learners who asked for suggestions.'
 where key = 'learner-success';

-- Course suggestions wait while the stop switch is on, like the other agent emails.
create or replace function notify.held(_template text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select _template in ('newsletter', 'admissions_suggestion', 'instructor_checklist', 'first_week', 'course_suggestion') and ops.stopped();
$$;

-- ---------------------------------------------------------------------------
-- 7. The learner's own card
-- ---------------------------------------------------------------------------
-- The one course to show on the caller's dashboard, or no row: the card is off, they are not warm, or they hid it.
create or replace function public.learn_my_suggestion()
returns table (course_slug text, course_title text, course_subtitle text, offers_on boolean)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not coalesce((select s.in_app from learn.suggest_settings s), false) then
    return;
  end if;
  return query
    select c.slug, c.title, c.subtitle,
           exists (select 1 from learn.email_prefs p where p.user_id = _uid and p.offers_on_at is not null)
      from learn.warm_scores(_uid) w
      join public.courses c on c.id = w.course_id
     where not exists (select 1 from learn.nudges n
                        where n.user_id = _uid and n.kind = 'next_course_hide' and n.ref = w.course_id::text);
end$$;

-- "Not now" on the card: this course is not suggested to the caller again, on the dashboard or by email.
create or replace function public.learn_hide_suggestion(_slug text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _course uuid;
begin
  if _uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select c.id into _course from public.courses c where c.slug = _slug;
  if _course is null then
    return;
  end if;
  insert into learn.nudges (user_id, kind, ref) values (_uid, 'next_course_hide', _course::text) on conflict do nothing;
  delete from notify.outbox o
   where o.status = 'pending' and o.template = 'course_suggestion' and o.idempotency_key = 'learn-next-course:' || _uid || ':' || _course;
end$$;

-- ---------------------------------------------------------------------------
-- 8. Admin > Learning
-- ---------------------------------------------------------------------------
create or replace function public.learn_admin_suggest()
returns table (in_app boolean, subject text, body text, email_on boolean, approved_at timestamptz,
               sent_30d integer, warm integer, opted_in integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select s.in_app, s.subject, s.body, s.email_on, s.approved_at,
           (select count(*)::int from learn.nudges n where n.kind = 'next_course' and n.sent_at > now() - interval '30 days'),
           (select count(*)::int from learn.warm_scores()),
           (select count(*)::int from learn.email_prefs p where p.offers_on_at is not null)
      from learn.suggest_settings s;
end$$;

create or replace function public.learn_admin_warm_learners(_limit integer default 50)
returns table (user_id uuid, full_name text, email text, score integer, reasons text[], course_title text, course_slug text,
               offers_on boolean, suggested_at timestamptz, source text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select w.user_id, p.full_name, p.email::text, w.score, w.reasons, c.title, c.slug,
           exists (select 1 from learn.email_prefs ep where ep.user_id = w.user_id and ep.offers_on_at is not null),
           (select max(n.sent_at) from learn.nudges n where n.user_id = w.user_id and n.kind = 'next_course'),
           (select ss.source from learn.signup_sources ss where ss.user_id = w.user_id)
      from learn.warm_scores() w
      join public.profiles p on p.id = w.user_id
      left join public.courses c on c.id = w.course_id
     order by w.score desc, p.full_name nulls last, w.user_id
     limit least(greatest(coalesce(_limit, 50), 1), 200);
end$$;

-- New accounts by the campaign link they first arrived with.
create or replace function public.learn_admin_signup_sources(_days integer default 30)
returns table (source text, medium text, campaign text, signups integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select s.source, s.medium, s.campaign, count(*)::int
      from learn.signup_sources s
     where s.new_account and s.noted_at > now() - make_interval(days => least(greatest(coalesce(_days, 30), 1), 365))
     group by s.source, s.medium, s.campaign
     order by count(*) desc, s.source, s.medium nulls first, s.campaign nulls first
     limit 100;
end$$;

create or replace function public.learn_admin_save_suggest_card(_on boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _old boolean;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select s.in_app into _old from learn.suggest_settings s for update;
  update learn.suggest_settings s set in_app = coalesce(_on, false), updated_by = auth.uid(), updated_at = now()
   where s.id;
  perform public.write_audit('learn.suggest_card_saved', 'learn_suggest_settings', 'card',
    jsonb_build_object('in_app', _old), jsonb_build_object('in_app', coalesce(_on, false)));
end$$;

-- Superadmin only: saves the email's text and whether it goes out. Saving it switched on is the approval of exactly this text.
create or replace function public.learn_owner_save_suggest_email(_subject text, _body text, _on boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _old learn.suggest_settings;
  _s text := btrim(regexp_replace(coalesce(_subject, ''), '\s+', ' ', 'g'));
  _b text := btrim(replace(coalesce(_body, ''), E'\r', ''), E' \n\t');
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change this email.' using errcode = '42501';
  end if;
  select * into _old from learn.suggest_settings s for update;
  if char_length(_s) not between 3 and 120 or char_length(_b) not between 20 and 1500 then
    raise exception 'The subject needs 3 to 120 characters and the text 20 to 1500.' using errcode = '22023';
  end if;
  if replace(_s || ' ' || _b, '{course}', '') ~ '[{}]' then
    raise exception 'This email can only use {course}.' using errcode = '22023';
  end if;
  update learn.suggest_settings s
     set subject = _s, body = _b, email_on = coalesce(_on, false),
         approved_by = case when coalesce(_on, false) then auth.uid() end,
         approved_at = case when coalesce(_on, false) then now() end,
         updated_by = auth.uid(), updated_at = now()
   where s.id;
  perform public.write_audit('learn.suggest_email_saved', 'learn_suggest_settings', 'email',
    jsonb_build_object('subject', _old.subject, 'body', _old.body, 'enabled', _old.email_on),
    jsonb_build_object('subject', _s, 'body', _b, 'enabled', coalesce(_on, false)));
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
revoke execute on function
  learn.next_paid_course(uuid), learn.warm_scores(uuid), learn.suggest_run(), ops.scan_course_suggestions()
  from public, anon, authenticated;
revoke execute on function
  public.learn_admin_save_suggest_card(boolean), public.learn_admin_signup_sources(integer), public.learn_admin_suggest(),
  public.learn_admin_warm_learners(integer), public.learn_hide_suggestion(text), public.learn_my_offers(),
  public.learn_my_suggestion(), public.learn_note_course_view(text, boolean), public.learn_note_source(text, text, text, text),
  public.learn_owner_save_suggest_email(text, text, boolean), public.learn_set_my_offers(boolean),
  public.learn_set_reminders(text, boolean)
  from public, anon, authenticated;
grant execute on function
  public.learn_admin_save_suggest_card(boolean), public.learn_admin_signup_sources(integer), public.learn_admin_suggest(),
  public.learn_admin_warm_learners(integer), public.learn_hide_suggestion(text), public.learn_my_offers(),
  public.learn_my_suggestion(), public.learn_note_course_view(text, boolean), public.learn_note_source(text, text, text, text),
  public.learn_owner_save_suggest_email(text, text, boolean), public.learn_set_my_offers(boolean)
  to authenticated;
grant execute on function public.learn_set_reminders(text, boolean) to anon, authenticated;
