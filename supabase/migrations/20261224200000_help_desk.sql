-- Help desk for people (bug B11 in docs/testing/prod-functional-test-results.md).
--
-- Help tickets only had an agent path: the Dispatcher and the Help desk agent draft a reply and the superadmin
-- approves it. With the agents paused, a ticket waited forever and no page showed it. This adds:
-- * public.help_admin_tickets: admins list tickets (open, answered, closed or all) with who asked.
-- * public.help_admin_answer: an admin answers a ticket. The person sees it on their help page and gets an email
--   (notify outbox). Queued or running agent work on that ticket is cancelled.
-- * public.help_admin_close: an admin closes a ticket without an answer.
-- * ops.inbox_items: open help requests show in the admin inbox.
-- * ops.apply_outward: an agent's reply can't overwrite a ticket a person already answered or closed.
-- * public.help_my_tickets: an answer stays visible after the ticket is closed.

create or replace function ops.inbox_items()
returns table (key text, kind text, label text, count integer, oldest_at timestamptz, href text)
language sql stable security definer
set search_path = ''
as $$
  select * from (
    select 'agent-approvals', 'approve', 'Agent work waiting for your approval', count(*)::int, min(t.created_at), '/admin/approvals'
      from ops.tasks t where t.state = 'awaiting_owner'
    union all
    select 'plan-review', 'approve', 'Weekly content plan to approve', count(*)::int, min(p.created_at), '/admin/plan'
      from ops.plans p
     where p.status = 'review' and p.week_start + 6 >= (now() at time zone 'Asia/Kolkata')::date
    union all
    select 'brand-review', 'approve', 'LinkedIn and Instagram posts to approve', count(*)::int, min(p.created_at), '/admin/content/brand'
      from content.brand_posts p where p.status = 'review' and p.scheduled_for > now()
    union all
    select 'video-review', 'approve', 'News videos to approve (Reels and Shorts)', count(*)::int, min(v.updated_at), '/admin/content/videos'
      from content.videos v where v.status = 'review'
    union all
    select 'tutor-review', 'approve', 'Tutor answers to check before learners see them', count(*)::int, min(q.created_at), '/admin/learning'
      from learn.questions q where q.status = 'review'
    union all
    select 'course-drafts', 'approve', 'Lesson and quiz drafts to review', count(*)::int, min(d.updated_at), '/admin/learning'
      from learn.drafts d where d.status = 'review'
    union all
    select 'payouts', 'approve', 'Affiliate payout requests', count(*)::int, min(p.requested_at), '/admin/referrals'
      from public.payouts p where p.status = 'requested'
    union all
    select 'help-open', 'todo', 'Help requests waiting for an answer', count(*)::int, min(h.created_at), '/admin/help'
      from ops.tickets h where h.status = 'open'
    union all
    select 'grading', 'todo', 'Assignments waiting for a grade', count(*)::int, min(s.submitted_at), '/instructor'
      from public.assignment_submissions s where s.status = 'submitted'
    union all
    select 'superadmin-missing', 'todo', 'Nobody is the superadmin yet: agent work can''t be approved', count(*)::int, null::timestamptz, '/admin/team'
      from ops.settings s where s.superadmin_id is null and exists (select 1 from ops.tasks t where t.state = 'awaiting_owner')
    union all
    select 'tasks-failed', 'problem', 'Agent tasks that failed', count(*)::int, min(t.updated_at), '/admin/approvals'
      from ops.tasks t where t.state = 'failed' and t.updated_at > now() - interval '7 days'
    union all
    select 'audit-problems', 'problem', 'Auditor findings', coalesce((s.last_audit ->> 'problems')::int, 0), s.last_audit_at, '/admin/team'
      from ops.settings s
    union all
    select 'posts-failed', 'problem', 'Posts that failed to go out', count(*)::int, min(p.updated_at), '/admin/content/brand'
      from content.brand_posts p where p.status = 'failed'
    union all
    select 'videos-failed', 'problem', 'Videos that failed to make or post', count(*)::int, min(v.updated_at), '/admin/content/videos'
      from content.videos v where v.status = 'failed'
    union all
    select 'youtube-failed', 'problem', 'YouTube uploads that failed', count(*)::int, min(y.updated_at), '/admin/content/videos'
      from content.video_youtube y where y.status = 'failed'
    union all
    select 'drafts-failed', 'problem', 'Lesson drafts the assistant could not write', count(*)::int, min(d.updated_at), '/admin/learning'
      from learn.drafts d where d.status = 'failed' and d.updated_at > now() - interval '7 days'
    union all
    select 'channel-errors', 'problem', 'Channels reporting an error', count(*)::int, null::timestamptz, '/admin/content'
      from (
        select c.platform from content.brand_channels c where c.enabled and c.last_error is not null
        union all select 'instagram-video' from content.video_settings s where s.instagram_enabled and s.last_error is not null
        union all select 'youtube' from content.video_settings s where s.youtube_enabled and s.youtube_last_error is not null
      ) e
    union all
    select 'tokens-ending', 'problem', 'Channel sign-ins ending within 7 days', count(*)::int, null::timestamptz, '/admin/content/brand'
      from content.brand_channels c
     where c.enabled and c.token_expires_on is not null
       and c.token_expires_on <= ((now() at time zone 'Asia/Kolkata')::date + 7)
    union all
    select 'agents-stopped', 'problem', 'Agents that stopped after failing', count(*)::int, min(a.stopped_at), '/admin/team'
      from ops.agents a where a.stopped_at is not null
  ) i (key, kind, label, count, oldest_at, href)
  where i.count > 0
  order by case i.kind when 'approve' then 1 when 'todo' then 2 else 3 end, i.key;
$$;

create or replace function ops.apply_outward(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _reply text;
  _r record;
begin
  select * into _t from ops.tasks where id = _task;
  if _t.type = 'support.send' then
    _reply := btrim(coalesce(nullif(_edited ->> 'reply', ''), _t.input ->> 'reply', ''));
    if char_length(_reply) not between 2 and 4000 then
      raise exception 'The reply must be 2 to 4,000 characters.' using errcode = '22023';
    end if;
    -- A person may have answered or closed the ticket from Admin > Help while this draft waited.
    if exists (select 1 from ops.tickets k where k.id = (_t.input ->> 'ticket_id')::uuid and k.status <> 'open') then
      raise exception 'A person already answered or closed this ticket. Reject this draft.' using errcode = '55000';
    end if;
    update ops.tickets set answer = _reply, status = 'answered', answered_at = now(), updated_at = now(),
                           category = coalesce(category, _t.input ->> 'category')
     where id = (_t.input ->> 'ticket_id')::uuid
    returning user_id, subject into _r;
    if _r.user_id is null then
      raise exception 'The ticket no longer exists.' using errcode = 'P0002';
    end if;
    if to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is not null then
      perform notify.enqueue('help-answered:' || (_t.input ->> 'ticket_id'), 'ops.help_answered', 'email', p.email,
                             'help_answered', jsonb_build_object('fullName', p.full_name, 'subject', _r.subject))
         from public.profiles p where p.id = _r.user_id and p.email is not null;
    end if;
    return jsonb_build_object('reply_sent', _reply, 'edited', _reply is distinct from btrim(coalesce(_t.input ->> 'reply', '')));
  end if;
  raise exception 'no effect is defined for %', _t.type using errcode = '22023';
end$$;

create or replace function public.help_my_tickets()
returns table (id uuid, subject text, body text, status text, answer text, answered_at timestamptz, created_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select t.id, t.subject, t.body, t.status, case when t.status in ('answered', 'closed') then t.answer end, t.answered_at, t.created_at
    from ops.tickets t
   where t.user_id = auth.uid()
   order by t.created_at desc
   limit 30;
$$;

create or replace function public.help_admin_tickets(_status text default 'open', _limit integer default 50)
returns table (id uuid, user_id uuid, email text, full_name text, subject text, body text, status text, category text,
               answer text, answered_at timestamptz, created_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(_status, 'open') not in ('open', 'answered', 'closed', 'all') then
    raise exception 'unknown status' using errcode = '22023';
  end if;
  return query
    select t.id, t.user_id, p.email::text, p.full_name, t.subject, t.body, t.status, t.category, t.answer, t.answered_at,
           t.created_at
      from ops.tickets t
      left join public.profiles p on p.id = t.user_id
     where coalesce(_status, 'open') = 'all' or t.status = coalesce(_status, 'open')
     order by case when t.status = 'open' then t.created_at end asc nulls last, t.created_at desc
     limit least(greatest(coalesce(_limit, 50), 1), 200);
end$$;

-- Cancels agent work on a ticket that hasn't reached the superadmin yet. Internal.
create or replace function ops.help_cancel_agent_work(_ticket uuid)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _root bigint;
  _n integer;
begin
  select t.id into _root from ops.tasks t where t.idem_key = 'ticket:' || _ticket;
  perform set_config('ops.actor', 'user', true);
  update ops.tasks t
     set state = 'cancelled', lease_until = null, error = 'A person handled this ticket in Admin > Help.'
   where t.state in ('queued', 'running')
     and ((_root is not null and t.root_id = _root) or t.input ->> 'ticket_id' = _ticket::text);
  get diagnostics _n = row_count;
  return _n;
end$$;

create or replace function public.help_admin_answer(_ticket uuid, _answer text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _answer_clean text := btrim(coalesce(_answer, ''));
  _t ops.tickets;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(_answer_clean) not between 2 and 4000 then
    raise exception 'Write an answer of 2 to 4,000 characters.' using errcode = '22023';
  end if;
  select * into _t from ops.tickets where id = _ticket for update;
  if _t.id is null then
    raise exception 'That ticket no longer exists.' using errcode = 'P0002';
  end if;
  if _t.status <> 'open' then
    raise exception 'This ticket is already answered or closed.' using errcode = '55000';
  end if;
  update ops.tickets set answer = _answer_clean, status = 'answered', answered_at = now(), updated_at = now()
   where id = _ticket;
  perform ops.help_cancel_agent_work(_ticket);
  if to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is not null then
    perform notify.enqueue('help-answered:' || _ticket, 'ops.help_answered', 'email', p.email,
                           'help_answered', jsonb_build_object('fullName', p.full_name, 'subject', _t.subject))
       from public.profiles p where p.id = _t.user_id and p.email is not null;
  end if;
  perform public.write_audit('help.answered', 'help_ticket', _ticket::text, jsonb_build_object('status', _t.status),
    jsonb_build_object('status', 'answered', 'answered_by', _uid));
end$$;

create or replace function public.help_admin_close(_ticket uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tickets;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into _t from ops.tickets where id = _ticket for update;
  if _t.id is null then
    raise exception 'That ticket no longer exists.' using errcode = 'P0002';
  end if;
  if _t.status = 'closed' then
    return;
  end if;
  update ops.tickets set status = 'closed', updated_at = now() where id = _ticket;
  perform ops.help_cancel_agent_work(_ticket);
  perform public.write_audit('help.closed', 'help_ticket', _ticket::text, jsonb_build_object('status', _t.status),
    jsonb_build_object('status', 'closed'));
end$$;

revoke execute on function ops.help_cancel_agent_work(uuid) from public, anon, authenticated;
revoke execute on function
  public.help_admin_tickets(text, integer),
  public.help_admin_answer(uuid, text),
  public.help_admin_close(uuid)
  from public, anon;
grant execute on function
  public.help_admin_tickets(text, integer),
  public.help_admin_answer(uuid, text),
  public.help_admin_close(uuid)
  to authenticated;
