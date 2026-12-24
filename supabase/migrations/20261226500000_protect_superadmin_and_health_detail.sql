-- Found by the functional test on 2026-12-24 (docs/testing/prod-functional-test-results.md, round 2).
--
-- 1. Any admin could suspend the agent team's superadmin or take away their Admin role, in one click. The superadmin
--    is the one human in the loop (ops.settings.superadmin_id), so only they may now remove their own access; other
--    admins get "only the superadmin can change the superadmin's access". Everything else about the two functions
--    is unchanged (self-revoke and last-admin guards stay).
-- 2. Health check "The private model route answers" showed OK with the detail "not tested yet": the outer coalesce
--    turned a healthy (NULL) detail into the not-set-up text. It now says "not tested yet" only when no test exists.

create or replace function public.admin_set_role(_target uuid, _role public.app_role, _grant boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _actor uuid := auth.uid();
begin
  if not public.has_role('admin', _actor) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = _target) then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  -- Serialise role mutations so the last-admin check can't race.
  perform pg_advisory_xact_lock(hashtext('public.user_roles'));

  if _grant then
    insert into public.user_roles (user_id, role, granted_by) values (_target, _role, _actor)
    on conflict do nothing;
    if found then
      perform public.write_audit('role.granted', 'user', _target::text, null, jsonb_build_object('role', _role));
    end if;
  else
    if _role = 'admin' and _target = _actor then
      raise exception 'cannot revoke your own admin role' using errcode = '42501';
    end if;
    if _target <> _actor and exists (select 1 from ops.settings s where s.superadmin_id = _target) then
      raise exception 'only the superadmin can change the superadmin''s access' using errcode = '42501';
    end if;
    -- Defence in depth: never leave zero active admins.
    if _role = 'admin' and not exists (
         select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
         where r.role = 'admin' and not p.is_suspended and r.user_id <> _target) then
      raise exception 'cannot remove the last admin' using errcode = '42501';
    end if;
    delete from public.user_roles where user_id = _target and role = _role;
    if found then
      perform public.write_audit('role.revoked', 'user', _target::text, jsonb_build_object('role', _role), null);
    end if;
  end if;
end$$;

create or replace function public.admin_set_suspended(_target uuid, _suspended boolean, _reason text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _actor uuid := auth.uid();
begin
  if not public.has_role('admin', _actor) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if _target = _actor then
    raise exception 'cannot suspend yourself' using errcode = '42501';
  end if;
  if _suspended and exists (select 1 from ops.settings s where s.superadmin_id = _target) then
    raise exception 'only the superadmin can change the superadmin''s access' using errcode = '42501';
  end if;
  update public.profiles
     set is_suspended = _suspended,
         suspended_at = case when _suspended then now() else null end
   where id = _target and is_suspended is distinct from _suspended;
  if found then
    perform public.write_audit(case when _suspended then 'user.suspended' else 'user.reinstated' end,
                               'user', _target::text, null, null,
                               jsonb_build_object('reason', left(_reason, 500)));
  end if;
end$$;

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

