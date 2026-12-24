-- Trust basics on course pages (market gap report, Dec 24 2026).
--
-- * public.course_instructor_profiles: a short headline, a bio and one link per course, written by the course editor.
--   The course page shows "About the instructor" only with what the editor saved; nothing is filled in by default.
-- * public.course_reviews: a learner who finished at least one lesson can leave one rating and review per course.
--   Every review waits for an admin. Course pages show approved reviews only, and show no rating at all until the
--   first one is approved.
-- * public.course_public_extras: one public read for the course page (instructor, approved reviews, next live class).
-- * public.site_live_summary: lets the home page mention live classes only while one is actually scheduled.
-- * ops.inbox_items: reviews waiting for a decision show in the admin inbox.
--
-- Everything goes through security definer functions; the tables themselves are closed to anon and authenticated.

-- ---------------------------------------------------------------------------
-- 1. Instructor profile per course
-- ---------------------------------------------------------------------------
create table if not exists public.course_instructor_profiles (
  course_id   uuid primary key references public.courses(id) on delete cascade,
  headline    text check (headline is null or char_length(headline) between 3 and 160),
  bio         text check (bio is null or char_length(bio) between 20 and 2000),
  link_url    text check (link_url is null or (link_url ~ '^https://[^[:space:]]+$' and char_length(link_url) <= 300)),
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);
create index if not exists course_instructor_profiles_updated_by_idx on public.course_instructor_profiles (updated_by);
alter table public.course_instructor_profiles enable row level security;
revoke all on public.course_instructor_profiles from anon, authenticated;

-- What the editor saved, for the course details form.
create or replace function public.staff_instructor_profile(_course_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _p public.course_instructor_profiles;
begin
  if not public.can_edit_course(_course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into _p from public.course_instructor_profiles where course_id = _course_id;
  return jsonb_build_object('headline', _p.headline, 'bio', _p.bio, 'link_url', _p.link_url, 'updated_at', _p.updated_at);
end$$;

-- Save (or clear, with empty values) the profile. Blank strings become null.
create or replace function public.staff_save_instructor_profile(_course_id uuid, _headline text, _bio text, _link_url text)
returns void language plpgsql security definer set search_path = '' as $$
declare _old jsonb;
begin
  if not public.can_edit_course(_course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  select to_jsonb(p) - 'updated_by' - 'updated_at' into _old from public.course_instructor_profiles p where p.course_id = _course_id;
  insert into public.course_instructor_profiles as p (course_id, headline, bio, link_url, updated_by, updated_at)
  values (_course_id, nullif(btrim(_headline), ''), nullif(btrim(_bio), ''), nullif(btrim(_link_url), ''), auth.uid(), now())
  on conflict (course_id) do update
     set headline = excluded.headline, bio = excluded.bio, link_url = excluded.link_url,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform public.write_audit('course.instructor_profile_saved', 'course', _course_id::text, _old,
    jsonb_build_object('headline', nullif(btrim(_headline), ''), 'has_bio', nullif(btrim(_bio), '') is not null,
                       'link_url', nullif(btrim(_link_url), '')));
end$$;

-- ---------------------------------------------------------------------------
-- 2. Reviews
-- ---------------------------------------------------------------------------
create table if not exists public.course_reviews (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references public.courses(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  rating      smallint not null check (rating between 1 and 5),
  body        text not null check (char_length(body) between 20 and 1500),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'hidden')),
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (course_id, user_id)
);
create index if not exists course_reviews_course_status_idx on public.course_reviews (course_id, status, created_at desc);
create index if not exists course_reviews_user_idx on public.course_reviews (user_id);
create index if not exists course_reviews_decided_by_idx on public.course_reviews (decided_by);
create index if not exists course_reviews_status_idx on public.course_reviews (status, created_at);
alter table public.course_reviews enable row level security;
revoke all on public.course_reviews from anon, authenticated;

-- "Priya S." from the profile's full name; "A learner" when there is none.
create or replace function public.review_author_label(_full_name text)
returns text language sql immutable set search_path = '' as $$
  select case
    when _full_name is null or btrim(_full_name) = '' then 'A learner'
    when array_length(regexp_split_to_array(btrim(_full_name), '\s+'), 1) = 1 then btrim(_full_name)
    else split_part(btrim(_full_name), ' ', 1) || ' ' ||
         upper(left((regexp_split_to_array(btrim(_full_name), '\s+'))[array_length(regexp_split_to_array(btrim(_full_name), '\s+'), 1)], 1)) || '.'
  end;
$$;

-- The caller's own review of a course, and whether they may write one.
create or replace function public.review_mine(_course_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _r public.course_reviews; _can boolean;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  _can := public.is_enrolled(_course_id, _uid)
      and exists (select 1 from public.lesson_progress lp
                   where lp.user_id = _uid and lp.course_id = _course_id and lp.completed_at is not null);
  select * into _r from public.course_reviews where course_id = _course_id and user_id = _uid;
  return jsonb_build_object(
    'can_review', _can,
    'review', case when _r.id is null then null else
      jsonb_build_object('rating', _r.rating, 'body', _r.body, 'status', _r.status, 'updated_at', _r.updated_at) end);
end$$;

-- Write or rewrite the caller's review. Any change goes back to the admin for approval.
create or replace function public.review_submit(_course_id uuid, _rating integer, _body text)
returns text language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _old public.course_reviews;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if not public.is_enrolled(_course_id, _uid) then
    raise exception 'enroll in this course to review it' using errcode = '42501';
  end if;
  if not exists (select 1 from public.lesson_progress lp
                  where lp.user_id = _uid and lp.course_id = _course_id and lp.completed_at is not null) then
    raise exception 'finish at least one lesson before you review this course' using errcode = '42501';
  end if;
  if _rating is null or _rating not between 1 and 5 then raise exception 'rating must be 1 to 5' using errcode = '22023'; end if;
  _body := btrim(coalesce(_body, ''));
  if char_length(_body) not between 20 and 1500 then
    raise exception 'write between 20 and 1500 characters' using errcode = '22023';
  end if;
  select * into _old from public.course_reviews where course_id = _course_id and user_id = _uid for update;
  if _old.id is null then
    insert into public.course_reviews (course_id, user_id, rating, body) values (_course_id, _uid, _rating, _body);
    return 'pending';
  end if;
  if _old.rating = _rating and _old.body = _body then
    return _old.status;  -- nothing changed
  end if;
  update public.course_reviews
     set rating = _rating, body = _body, status = 'pending', decided_by = null, decided_at = null, updated_at = now()
   where id = _old.id;
  return 'pending';
end$$;

-- Admin list. _status: pending, approved, hidden or all.
create or replace function public.review_admin_list(_status text default 'pending', _limit integer default 100)
returns table (id uuid, course_id uuid, course_title text, rating smallint, body text, status text,
               author_label text, email text, created_at timestamptz, updated_at timestamptz, decided_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if _status not in ('pending', 'approved', 'hidden', 'all') then raise exception 'unknown status' using errcode = '22023'; end if;
  return query
    select r.id, r.course_id, c.title, r.rating, r.body, r.status, public.review_author_label(p.full_name), p.email::text,
           r.created_at, r.updated_at, r.decided_at
      from public.course_reviews r
      join public.courses c on c.id = r.course_id
      join public.profiles p on p.id = r.user_id
     where _status = 'all' or r.status = _status
     order by r.updated_at desc
     limit greatest(1, least(coalesce(_limit, 100), 500));
end$$;

-- Approve or hide one review.
create or replace function public.review_admin_decide(_review uuid, _action text)
returns text language plpgsql security definer set search_path = '' as $$
declare _r public.course_reviews; _new text;
begin
  if not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  _new := case _action when 'approve' then 'approved' when 'hide' then 'hidden' end;
  if _new is null then raise exception 'unknown action' using errcode = '22023'; end if;
  select * into _r from public.course_reviews where id = _review for update;
  if _r.id is null then raise exception 'That review no longer exists.' using errcode = 'P0002'; end if;
  update public.course_reviews set status = _new, decided_by = auth.uid(), decided_at = now() where id = _review;
  perform public.write_audit('review.' || _new, 'course_review', _review::text,
    jsonb_build_object('status', _r.status), jsonb_build_object('status', _new));
  return _new;
end$$;

-- ---------------------------------------------------------------------------
-- 3. Public reads
-- ---------------------------------------------------------------------------
-- Instructor profile, approved reviews and the next live class of a published course. Null for anything else.
create or replace function public.course_public_extras(_course_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _ok boolean; _p public.course_instructor_profiles; _reviews jsonb; _stats record; _live jsonb;
begin
  select true into _ok from public.courses c where c.id = _course_id and c.status = 'published';
  if _ok is null then return null; end if;
  select * into _p from public.course_instructor_profiles where course_id = _course_id;
  select count(*)::int as n, round(avg(rating)::numeric, 1) as avg
    into _stats from public.course_reviews where course_id = _course_id and status = 'approved';
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) into _reviews from (
    select r.rating, r.body, public.review_author_label(p.full_name) as author, r.created_at
      from public.course_reviews r join public.profiles p on p.id = r.user_id
     where r.course_id = _course_id and r.status = 'approved'
     order by r.created_at desc limit 20) x;
  select jsonb_build_object('title', s.title, 'starts_at', s.starts_at, 'duration_minutes', s.duration_minutes) into _live
    from public.live_sessions s
   where s.course_id = _course_id and s.status = 'scheduled' and s.starts_at > now()
   order by s.starts_at limit 1;
  return jsonb_build_object(
    'instructor', case when _p.course_id is null or (_p.headline is null and _p.bio is null and _p.link_url is null) then null
                       else jsonb_build_object('headline', _p.headline, 'bio', _p.bio, 'link_url', _p.link_url) end,
    'review_count', _stats.n,
    'rating_avg', _stats.avg,
    'reviews', _reviews,
    'next_live', _live);
end$$;

-- Live classes scheduled in the next 60 days on published courses (test courses don't count).
create or replace function public.site_live_summary()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('upcoming', count(*)::int, 'next_starts_at', min(s.starts_at))
    from public.live_sessions s join public.courses c on c.id = s.course_id
   where c.status = 'published' and c.title !~* '^\s*\[test\]' and s.status = 'scheduled'
     and s.starts_at > now() and s.starts_at < now() + interval '60 days';
$$;

-- ---------------------------------------------------------------------------
-- 4. Admin inbox: reviews waiting (copy of 20261224500000 plus one row)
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
-- 5. Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  public.staff_instructor_profile(uuid),
  public.staff_save_instructor_profile(uuid, text, text, text),
  public.review_mine(uuid),
  public.review_submit(uuid, integer, text),
  public.review_admin_list(text, integer),
  public.review_admin_decide(uuid, text),
  public.review_author_label(text),
  public.course_public_extras(uuid),
  public.site_live_summary()
  from public, anon;
grant execute on function
  public.staff_instructor_profile(uuid),
  public.staff_save_instructor_profile(uuid, text, text, text),
  public.review_mine(uuid),
  public.review_submit(uuid, integer, text),
  public.review_admin_list(text, integer),
  public.review_admin_decide(uuid, text)
  to authenticated;
grant execute on function public.course_public_extras(uuid), public.site_live_summary() to anon, authenticated;
revoke execute on function public.review_author_label(text) from authenticated;
