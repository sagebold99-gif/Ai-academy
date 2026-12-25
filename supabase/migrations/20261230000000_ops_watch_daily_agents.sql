-- Agent team hardening after the 2026-12-25 end-to-end test (docs/automation/clock-and-health.md, section 3).
--   1. An 11th health check: an enabled daily agent with no run for 30 hours fails it, so a GitHub job that starts but
--      dies before its agent runs raises an alert the same day. Until now only the next morning's report showed it.
--   2. The day plan and the night top-up leave [TEST] courses out, the same rule as the public lists.
-- Functions only: no table, no data change. Safe to run twice.

create or replace function ops.is_test_course(_title text, _slug text)
returns boolean
language sql immutable
set search_path = ''
as $$ select coalesce(_title, '') ilike '[TEST]%' or coalesce(_slug, '') like 'test-%' $$;
revoke all on function ops.is_test_course(text, text) from public;

-- As in 20261226500000, plus the check 'daily'.
create or replace function ops.health_eval()
returns table (key text, label text, ok boolean, detail text)
language sql stable security definer
set search_path = ''
as $$
  with b as (select * from ops.beats),
  help as (select count(*)::int n, min(t.created_at) oldest from ops.tasks t
            where t.state in ('queued', 'running') and t.created_at < now() - interval '1 hour'),
  tutor as (select count(*)::int n from learn.questions q
             where q.status in ('queued', 'thinking') and q.created_at < now() - interval '1 hour'),
  mail as (select count(*)::int n from notify.outbox o
            where o.status in ('pending', 'processing') and o.available_at < now() - interval '30 minutes'),
  dead as (select count(*)::int n from notify.outbox o
            where o.status = 'dead' and o.created_at > now() - interval '7 days'),
  news as (select (select max(i.fetched_at) from content.news_items i) as newest,
                  exists (select 1 from content.sources s where s.enabled)
                  and exists (select 1 from ops.agents a where a.key = 'scout' and a.enabled) as wanted),
  bad as (select count(*)::int n, string_agg(a.name, ', ' order by a.position) names from ops.agents a
           where a.built and a.enabled and (a.stopped_at is not null or a.consecutive_failures >= 2)),
  late as (select count(*)::int n, string_agg(a.name, ', ' order by a.position) names from ops.agents a
            where a.built and a.enabled and a.duty = 'daily' and a.stopped_at is null and a.waiting_on is null
              and not ops.stopped()
              and coalesce(a.last_run_at, a.updated_at) < now() - interval '30 hours'),
  starts as (select count(*)::int n, min(j.last_error) err from ops.clock_jobs j where j.enabled and j.last_error is not null)
  select 'clock', 'The clock is ticking',
         coalesce((select b.last_at > now() - interval '15 minutes' from b where b.key = 'clock'), false),
         coalesce((select 'last tick ' || to_char(b.last_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST' from b where b.key = 'clock'),
                  'not set up yet')
  union all
  select 'starts', 'The clock can start GitHub jobs', n = 0,
         case when n = 0 then null else n || ' job(s) could not start: ' || err end from starts
  union all
  select 'private-model', 'The private model route answers',
         coalesce((select b.ok and b.last_ok_at > now() - interval '7 hours' from b where b.key = 'route:hub-private'), false),
         case when exists (select 1 from b where b.key = 'route:hub-private')
              then (select coalesce(b.detail, case when b.last_ok_at > now() - interval '7 hours' then null else 'no recent test' end)
                      from b where b.key = 'route:hub-private')
              else 'not tested yet' end
  union all
  select 'help', 'Help requests are picked up within an hour', n = 0,
         case when n = 0 then null else n || ' waiting for an agent' end from help
  union all
  select 'tutor', 'Tutor questions are answered within an hour', n = 0,
         case when n = 0 then null else n || ' waiting' end from tutor
  union all
  select 'email', 'Emails go out within 30 minutes', mail.n = 0 and dead.n = 0,
         nullif(concat_ws(', ', case when mail.n > 0 then mail.n || ' waiting' end,
                                case when dead.n > 0 then dead.n || ' gave up this week' end), '') from mail, dead
  union all
  select 'news', 'New AI news arrives', not wanted or coalesce(newest > now() - interval '8 hours', false),
         case when not wanted then 'switched off'
              when newest is null then 'none yet'
              when newest > now() - interval '8 hours' then null
              else 'newest is from ' || to_char(newest at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST' end from news
  union all
  select 'agents', 'No agent keeps failing', n = 0, names from bad
  union all
  select 'daily', 'Every daily agent ran in the last day', n = 0, names from late
  union all
  select 'backup', 'A backup was saved in the last day',
         coalesce((select b.ok and b.last_ok_at > now() - interval '26 hours' from b where b.key = 'backup'), false),
         coalesce((select coalesce(b.detail, 'last good backup ' || to_char(b.last_ok_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST')
                     from b where b.key = 'backup'), 'no backup yet')
  union all
  select 'restore', 'A backup was restored and checked this month',
         coalesce((select b.ok and b.last_ok_at > now() - interval '35 days' from b where b.key = 'restore'), false),
         coalesce((select coalesce(b.detail, 'last good restore ' || to_char(b.last_ok_at at time zone 'Asia/Kolkata', 'DD Mon'))
                     from b where b.key = 'restore'), 'never tried');
$$;

-- As in 20261226700000, without test courses.
create or replace function ops.rota_due()
returns table (course_id uuid, title text, last_review timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.title, m.updated_at
    from public.courses c
    left join ops.memory m on m.scope = 'course:' || c.id and m.key = 'review'
   where c.status = 'published' and not ops.is_test_course(c.title, c.slug)
     and exists (select 1 from public.course_modules cm where cm.course_id = c.id)
     and exists (select 1 from public.lessons l where l.course_id = c.id)
     and (m.updated_at is null or m.updated_at < now() - interval '30 days')
     and not exists (select 1 from ops.tasks t
                      where t.type = 'curriculum.review' and t.input ->> 'course_id' = c.id::text
                        and t.created_at > now() - interval '30 days')
   order by m.updated_at nulls first, c.published_at nulls last, c.id;
$$;

create or replace function ops.pool_due()
returns table (course_id uuid, title text, exam_id uuid, questions integer)
language sql stable security definer
set search_path = ''
as $$
  select x.id, x.title, x.exam_id, x.n
    from (select c.id, c.title, c.published_at, ops.final_exam(c.id) as exam_id,
                 (select count(*)::int from public.exam_questions q where q.exam_id = ops.final_exam(c.id)) as n
            from public.courses c
           where c.status = 'published' and not ops.is_test_course(c.title, c.slug)) x
   where x.exam_id is not null and x.n < ops.pool_target()
     and not exists (select 1 from ops.tasks t
                      where t.input ->> 'course_id' = x.id::text
                        and ((t.type = 'assessment.pool' and t.state in ('queued', 'running'))
                          or (t.type = 'assessment.save' and t.input ->> 'kind' = 'pool' and t.state = 'awaiting_owner')))
   order by x.n, x.published_at nulls last, x.id;
$$;
