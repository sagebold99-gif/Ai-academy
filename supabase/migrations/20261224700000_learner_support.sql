-- Learner support (market gap report, Dec 24 2026): people around the course, not just lessons.
--
-- * Course discussion: enrolled learners ask questions per course; the course's instructor or an admin answers.
--   Staff answers mark the question answered and email the person who asked (notify outbox, template
--   discussion_answered). Editors can pin, hide and reopen. Open questions show in the admin inbox.
-- * 1:1 sessions: learners enrolled in a paid course request a capstone review, mock interview, resume review,
--   career chat or doubt session. An admin schedules, declines or closes each one; the learner sees the time and
--   link on their page and gets an email (template session_request_updated). Requests show in the admin inbox.
--
-- Tables are closed to anon and authenticated; every read and write goes through the functions below.

-- ---------------------------------------------------------------------------
-- 1. Course discussion
-- ---------------------------------------------------------------------------
create table if not exists public.course_threads (
  id                uuid primary key default gen_random_uuid(),
  course_id         uuid not null references public.courses(id) on delete cascade,
  user_id           uuid not null references public.profiles(id) on delete cascade,
  title             text not null check (char_length(title) between 5 and 160),
  body              text not null check (char_length(body) between 10 and 4000),
  status            text not null default 'open' check (status in ('open', 'answered')),
  pinned            boolean not null default false,
  hidden            boolean not null default false,
  reply_count       integer not null default 0,
  last_activity_at  timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists course_threads_course_idx on public.course_threads (course_id, pinned desc, last_activity_at desc);
create index if not exists course_threads_user_idx on public.course_threads (user_id, created_at desc);
create index if not exists course_threads_open_idx on public.course_threads (created_at) where status = 'open' and not hidden;
alter table public.course_threads enable row level security;
revoke all on public.course_threads from anon, authenticated;

create table if not exists public.course_replies (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid not null references public.course_threads(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  body        text not null check (char_length(body) between 2 and 4000),
  by_staff    boolean not null default false,
  hidden      boolean not null default false,
  created_at  timestamptz not null default clock_timestamp()  -- keeps order inside one transaction
);
create index if not exists course_replies_thread_idx on public.course_replies (thread_id, created_at);
create index if not exists course_replies_user_idx on public.course_replies (user_id);
alter table public.course_replies enable row level security;
revoke all on public.course_replies from anon, authenticated;

-- Who may read and post in a course's discussion: its editors, and enrolled learners of a published course.
create or replace function public.discussion_can_join(_course_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select _uid is not null and (
    public.can_edit_course(_course_id, _uid)
    or (public.is_enrolled(_course_id, _uid)
        and exists (select 1 from public.courses c where c.id = _course_id and c.status = 'published')));
$$;

create or replace function public.discussion_threads(_course_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _mod boolean;
begin
  if not public.discussion_can_join(_course_id, _uid) then
    raise exception 'enroll in this course to join its discussion' using errcode = '42501';
  end if;
  _mod := public.can_edit_course(_course_id, _uid);
  return jsonb_build_object('can_moderate', _mod, 'threads', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', t.id, 'title', t.title, 'status', t.status, 'pinned', t.pinned, 'hidden', t.hidden,
             'reply_count', t.reply_count, 'author', public.review_author_label(p.full_name), 'mine', t.user_id = _uid,
             'created_at', t.created_at, 'last_activity_at', t.last_activity_at)
           order by t.pinned desc, t.last_activity_at desc)
      from public.course_threads t join public.profiles p on p.id = t.user_id
     where t.course_id = _course_id and (_mod or not t.hidden)), '[]'::jsonb));
end$$;

create or replace function public.discussion_thread(_thread_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      select jsonb_agg(jsonb_build_object('id', r.id, 'body', r.body, 'by_staff', r.by_staff, 'hidden', r.hidden,
                                          'author', public.review_author_label(p.full_name), 'mine', r.user_id = _uid,
                                          'created_at', r.created_at) order by r.created_at)
        from public.course_replies r join public.profiles p on p.id = r.user_id
       where r.thread_id = _thread_id and (_mod or not r.hidden)), '[]'::jsonb));
end$$;

-- Ask a question. At most 10 a day per person.
create or replace function public.discussion_post(_course_id uuid, _title text, _body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _id uuid;
begin
  if not public.discussion_can_join(_course_id, _uid) then
    raise exception 'enroll in this course to join its discussion' using errcode = '42501';
  end if;
  _title := btrim(coalesce(_title, '')); _body := btrim(coalesce(_body, ''));
  if char_length(_title) not between 5 and 160 then raise exception 'the title needs 5 to 160 characters' using errcode = '22023'; end if;
  if char_length(_body) not between 10 and 4000 then raise exception 'the question needs 10 to 4000 characters' using errcode = '22023'; end if;
  if (select count(*) from public.course_threads where user_id = _uid and created_at > now() - interval '1 day') >= 10 then
    raise exception 'you have asked 10 questions today; please wait until tomorrow' using errcode = '54000';
  end if;
  insert into public.course_threads (course_id, user_id, title, body) values (_course_id, _uid, _title, _body)
  returning id into _id;
  return _id;
end$$;

-- Reply. A reply from the course's editor marks the question answered and emails the person who asked.
create or replace function public.discussion_reply(_thread_id uuid, _body text)
returns uuid language plpgsql security definer set search_path = '' as $$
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
         status = case when _staff then 'answered' else status end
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

-- Editors: pin, unpin, hide, show, reopen or mark answered a question; hide or show a reply.
create or replace function public.discussion_moderate(_thread_id uuid, _reply_id uuid, _action text)
returns void language plpgsql security definer set search_path = '' as $$
declare _t public.course_threads; _r public.course_replies;
begin
  if _reply_id is not null then
    select * into _r from public.course_replies where id = _reply_id;
    if _r.id is null then raise exception 'reply not found' using errcode = 'P0002'; end if;
    _thread_id := _r.thread_id;
  end if;
  select * into _t from public.course_threads where id = _thread_id for update;
  if _t.id is null then raise exception 'question not found' using errcode = 'P0002'; end if;
  if not public.can_edit_course(_t.course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  if _reply_id is not null then
    if _action not in ('hide', 'show') then raise exception 'unknown action' using errcode = '22023'; end if;
    update public.course_replies set hidden = (_action = 'hide') where id = _reply_id;
  else
    case _action
      when 'pin' then update public.course_threads set pinned = true, updated_at = now() where id = _thread_id;
      when 'unpin' then update public.course_threads set pinned = false, updated_at = now() where id = _thread_id;
      when 'hide' then update public.course_threads set hidden = true, updated_at = now() where id = _thread_id;
      when 'show' then update public.course_threads set hidden = false, updated_at = now() where id = _thread_id;
      when 'reopen' then update public.course_threads set status = 'open', updated_at = now() where id = _thread_id;
      when 'answered' then update public.course_threads set status = 'answered', updated_at = now() where id = _thread_id;
      else raise exception 'unknown action' using errcode = '22023';
    end case;
  end if;
  perform public.write_audit('discussion.' || _action, case when _reply_id is null then 'course_thread' else 'course_reply' end,
    coalesce(_reply_id, _thread_id)::text, null, jsonb_build_object('course_id', _t.course_id));
end$$;

-- Admins: open questions across every course, oldest first.
create or replace function public.discussion_admin_open(_limit integer default 100)
returns table (id uuid, course_slug text, course_title text, title text, author text, reply_count integer, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
    select t.id, c.slug, c.title, t.title, public.review_author_label(p.full_name), t.reply_count, t.created_at
      from public.course_threads t
      join public.courses c on c.id = t.course_id
      join public.profiles p on p.id = t.user_id
     where t.status = 'open' and not t.hidden
     order by t.created_at
     limit greatest(1, least(coalesce(_limit, 100), 500));
end$$;

-- ---------------------------------------------------------------------------
-- 2. 1:1 session requests
-- ---------------------------------------------------------------------------
create table if not exists public.session_requests (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles(id) on delete cascade,
  course_id        uuid references public.courses(id) on delete set null,
  kind             text not null check (kind in ('capstone_review', 'mock_interview', 'resume_review', 'career_chat', 'doubt_session')),
  note             text not null check (char_length(note) between 10 and 1500),
  preferred_times  text check (preferred_times is null or char_length(preferred_times) <= 300),
  status           text not null default 'requested' check (status in ('requested', 'scheduled', 'done', 'declined', 'cancelled')),
  scheduled_at     timestamptz,
  meeting_url      text check (meeting_url is null or (meeting_url ~ '^https://[^[:space:]]+$' and char_length(meeting_url) <= 500)),
  staff_note       text check (staff_note is null or char_length(staff_note) <= 1000),
  decided_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (status <> 'scheduled' or scheduled_at is not null)
);
create index if not exists session_requests_user_idx on public.session_requests (user_id, created_at desc);
create index if not exists session_requests_course_idx on public.session_requests (course_id);
create index if not exists session_requests_decided_by_idx on public.session_requests (decided_by);
create index if not exists session_requests_status_idx on public.session_requests (status, created_at);
alter table public.session_requests enable row level security;
revoke all on public.session_requests from anon, authenticated;

-- 1:1 sessions come with paid courses: enrolled in at least one course with a price, or staff.
create or replace function public.session_eligible(_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select _uid is not null and (public.is_staff(_uid) or exists (
    select 1 from public.enrollments e join public.courses c on c.id = e.course_id
      join public.profiles p on p.id = e.user_id
     where e.user_id = _uid and c.price_paise > 0 and not p.is_suspended));
$$;

create or replace function public.session_request_submit(_kind text, _course_id uuid, _note text, _preferred_times text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _id uuid;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if not public.session_eligible(_uid) then
    raise exception '1:1 sessions come with paid courses' using errcode = '42501';
  end if;
  if _kind not in ('capstone_review', 'mock_interview', 'resume_review', 'career_chat', 'doubt_session') then
    raise exception 'unknown session type' using errcode = '22023';
  end if;
  if _course_id is not null and not public.is_enrolled(_course_id, _uid) and not public.is_staff(_uid) then
    raise exception 'pick a course you are enrolled in' using errcode = '22023';
  end if;
  _note := btrim(coalesce(_note, ''));
  if char_length(_note) not between 10 and 1500 then raise exception 'tell us a bit more (10 to 1500 characters)' using errcode = '22023'; end if;
  if (select count(*) from public.session_requests where user_id = _uid and status in ('requested', 'scheduled')) >= 2 then
    raise exception 'you already have 2 open requests; cancel one or wait for it to finish' using errcode = '54000';
  end if;
  insert into public.session_requests (user_id, course_id, kind, note, preferred_times)
  values (_uid, _course_id, _kind, _note, nullif(btrim(coalesce(_preferred_times, '')), ''))
  returning id into _id;
  return _id;
end$$;

create or replace function public.session_request_mine()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  return jsonb_build_object(
    'eligible', public.session_eligible(_uid),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'course_title', c.title, 'note', r.note,
                                          'preferred_times', r.preferred_times, 'status', r.status,
                                          'scheduled_at', r.scheduled_at, 'meeting_url', r.meeting_url,
                                          'staff_note', r.staff_note, 'created_at', r.created_at)
                       order by r.created_at desc)
        from public.session_requests r left join public.courses c on c.id = r.course_id
       where r.user_id = _uid), '[]'::jsonb));
end$$;

create or replace function public.session_request_cancel(_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _r public.session_requests;
begin
  select * into _r from public.session_requests where id = _id and user_id = auth.uid() for update;
  if _r.id is null then raise exception 'request not found' using errcode = 'P0002'; end if;
  if _r.status not in ('requested', 'scheduled') then return; end if;
  update public.session_requests set status = 'cancelled', updated_at = now() where id = _id;
end$$;

create or replace function public.session_admin_list(_status text default 'requested', _limit integer default 100)
returns table (id uuid, kind text, course_title text, note text, preferred_times text, status text, scheduled_at timestamptz,
               meeting_url text, staff_note text, full_name text, email text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if _status not in ('requested', 'scheduled', 'done', 'declined', 'cancelled', 'all') then
    raise exception 'unknown status' using errcode = '22023';
  end if;
  return query
    select r.id, r.kind, c.title, r.note, r.preferred_times, r.status, r.scheduled_at, r.meeting_url, r.staff_note,
           p.full_name, p.email::text, r.created_at
      from public.session_requests r
      left join public.courses c on c.id = r.course_id
      join public.profiles p on p.id = r.user_id
     where _status = 'all' or r.status = _status
     order by coalesce(r.scheduled_at, r.created_at)
     limit greatest(1, least(coalesce(_limit, 100), 500));
end$$;

-- Schedule (needs a time), decline, or mark done. The learner sees it on their page and gets an email.
create or replace function public.session_admin_update(_id uuid, _status text, _scheduled_at timestamptz, _meeting_url text, _staff_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare _r public.session_requests;
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if _status not in ('scheduled', 'done', 'declined') then raise exception 'unknown status' using errcode = '22023'; end if;
  if _status = 'scheduled' and _scheduled_at is null then raise exception 'pick a date and time' using errcode = '22023'; end if;
  select * into _r from public.session_requests where id = _id for update;
  if _r.id is null then raise exception 'That request no longer exists.' using errcode = 'P0002'; end if;
  if _r.status = 'cancelled' then raise exception 'The learner cancelled this request.' using errcode = '55000'; end if;
  update public.session_requests
     set status = _status,
         scheduled_at = case when _status = 'scheduled' then _scheduled_at else scheduled_at end,
         meeting_url = coalesce(nullif(btrim(coalesce(_meeting_url, '')), ''), meeting_url),
         staff_note = coalesce(nullif(btrim(coalesce(_staff_note, '')), ''), staff_note),
         decided_by = auth.uid(), updated_at = now()
   where id = _id;
  if _status in ('scheduled', 'declined') and to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is not null then
    perform notify.enqueue('session-' || _status || ':' || _id || ':' || extract(epoch from now())::bigint, 'learn.session_request_updated',
                           'email', p.email, 'session_request_updated',
                           jsonb_build_object('fullName', p.full_name, 'status', _status, 'kind', _r.kind,
                                              'scheduledAt', case when _status = 'scheduled' then _scheduled_at end))
       from public.profiles p where p.id = _r.user_id and p.email is not null;
  end if;
  perform public.write_audit('session_request.' || _status, 'session_request', _id::text,
    jsonb_build_object('status', _r.status), jsonb_build_object('status', _status, 'scheduled_at', _scheduled_at));
end$$;

-- ---------------------------------------------------------------------------
-- 3. Admin inbox (copy of 20261224600000 plus two rows)
-- ---------------------------------------------------------------------------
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
    select 'reviews-pending', 'approve', 'Course reviews to approve before they show', count(*)::int, min(r.updated_at), '/admin/reviews'
      from public.course_reviews r where r.status = 'pending'
    union all
    select 'payouts', 'approve', 'Affiliate payout requests', count(*)::int, min(p.requested_at), '/admin/referrals'
      from public.payouts p where p.status = 'requested'
    union all
    select 'help-open', 'todo', 'Help requests waiting for an answer', count(*)::int, min(h.created_at), '/admin/help'
      from ops.tickets h where h.status = 'open'
    union all
    select 'discussion-open', 'todo', 'Course questions waiting for an answer', count(*)::int, min(t.created_at), '/admin/discussions'
      from public.course_threads t where t.status = 'open' and not t.hidden
    union all
    select 'sessions-requested', 'todo', '1:1 session requests to schedule', count(*)::int, min(s.created_at), '/admin/sessions'
      from public.session_requests s where s.status = 'requested'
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
    select 'health', 'problem', 'Health checks failing', count(*)::int, null::timestamptz, '/admin/team'
      from ops.health_eval() e where not e.ok
    union all
    select 'agents-stopped', 'problem', 'Agents that stopped after failing', count(*)::int, min(a.stopped_at), '/admin/team'
      from ops.agents a where a.stopped_at is not null
  ) i (key, kind, label, count, oldest_at, href)
  where i.count > 0
  order by case i.kind when 'approve' then 1 when 'todo' then 2 else 3 end, i.key;
$$;
revoke execute on function ops.inbox_items() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  public.discussion_can_join(uuid, uuid),
  public.discussion_threads(uuid),
  public.discussion_thread(uuid),
  public.discussion_post(uuid, text, text),
  public.discussion_reply(uuid, text),
  public.discussion_moderate(uuid, uuid, text),
  public.discussion_admin_open(integer),
  public.session_eligible(uuid),
  public.session_request_submit(text, uuid, text, text),
  public.session_request_mine(),
  public.session_request_cancel(uuid),
  public.session_admin_list(text, integer),
  public.session_admin_update(uuid, text, timestamptz, text, text)
  from public, anon;
grant execute on function
  public.discussion_threads(uuid),
  public.discussion_thread(uuid),
  public.discussion_post(uuid, text, text),
  public.discussion_reply(uuid, text),
  public.discussion_moderate(uuid, uuid, text),
  public.discussion_admin_open(integer),
  public.session_request_submit(text, uuid, text, text),
  public.session_request_mine(),
  public.session_request_cancel(uuid),
  public.session_admin_list(text, integer),
  public.session_admin_update(uuid, text, timestamptz, text, text)
  to authenticated;
revoke execute on function public.discussion_can_join(uuid, uuid), public.session_eligible(uuid) from authenticated;
