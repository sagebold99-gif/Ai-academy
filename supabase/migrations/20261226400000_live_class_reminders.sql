-- Live class reminders (docs/automation/live-ops.md, item A1). Asked for by Rishi on 2026-12-24: "what more automation
-- can be possible to run live academy ... implementation and execute".
--
-- * The Learner success agent emails enrolled learners before each scheduled live class: once about a day before
--   (20 to 26 hours) and once about an hour before (30 to 75 minutes). Classes marked "cohort only" go to cohort
--   learners only. Cancelled classes, unpublished courses and suspended accounts get nothing.
-- * It runs as an agent scanner (ops.scanners, every 10 minutes inside the clock tick), so it needs no GitHub runner.
--   Two switches: the agent on Admin > Agent team, and "Remind learners before live classes" on Admin > Learning,
--   which is OFF by default.
-- * learn.nudges keeps one row per learner, class time and kind, so nobody gets the same reminder twice. Moving a
--   class to a new time counts as a new class time, so learners are reminded of the new time.
-- * The email links to the course page, where the join button opens 15 minutes before; the join link itself is not
--   put in the email.
-- Idempotent: safe to re-run.

alter table learn.settings add column if not exists nudge_live boolean not null default false;

alter table learn.nudges drop constraint if exists nudges_kind_check;
alter table learn.nudges add constraint nudges_kind_check
  check (kind in ('inactive', 'certificate', 'live_24h', 'live_1h'));

-- Scanner: queues the reminders that are due. Returns how many emails it queued.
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
                           'durationMinutes', _r.duration_minutes, 'soon', _r.kind = 'live_1h'));
      _n := _n + 1;
    end if;
  end loop;
  return _n;
end$$;

insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('live-reminders', 'learner-success', 'scan_live_reminders', 10,
   'Emails enrolled learners a day and an hour before each live class, when switched on in Admin > Learning.')
on conflict (key) do update set fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;

update ops.agents
   set job = 'Emails learners who went quiet for 7 days, congratulates new certificate holders, and reminds enrolled learners a day and an hour before live classes.'
 where key = 'learner-success';

-- Admin > Learning: the live class reminder switch, read and saved on its own so the existing settings form and its
-- callers keep their signature.
create or replace function public.learn_admin_live_reminders()
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((select s.nudge_live from learn.settings s), false);
end$$;

create or replace function public.learn_admin_save_live_reminders(_on boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before boolean;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select s.nudge_live into _before from learn.settings s for update;
  update learn.settings set nudge_live = coalesce(_on, false), updated_by = auth.uid(), updated_at = now() where id;
  perform public.write_audit('learn.live_reminders_saved', 'learn_settings', 'settings',
    jsonb_build_object('nudge_live', _before), jsonb_build_object('nudge_live', coalesce(_on, false)));
end$$;

revoke execute on function ops.scan_live_reminders() from public, anon, authenticated;
revoke execute on function public.learn_admin_live_reminders(), public.learn_admin_save_live_reminders(boolean) from public, anon;
grant execute on function public.learn_admin_live_reminders(), public.learn_admin_save_live_reminders(boolean) to authenticated;
