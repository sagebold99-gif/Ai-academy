-- =============================================================================
-- Agent team, stage S4: the learning team. Plan: docs/automation/agent-team.md;
-- this stage: docs/automation/s4-learning.md.
--
-- * Course builder assistant (job course-draft): an admin asks for lesson notes
--   or quiz questions for one lesson, with an optional brief. The assistant
--   writes a draft; nothing reaches the course until an admin accepts it.
-- * Tutor (job tutor-answer): enrolled learners ask about a lesson. The tutor
--   answers from the course's own lesson text and names the lessons it used.
--   Answers wait for an admin's yes unless "send confident answers myself" is
--   on; anything the tutor isn't sure about always waits.
-- * Learner success (job learner-nudges): a reminder to learners who went quiet
--   for 7 days, and a congratulations with the certificate link. Each kind is
--   switched on separately.
-- Everything starts switched off. The worker (role content_service) uses the
-- learn.* functions; admins use public.learn_admin_*, which re-check
-- has_role('admin') and write audit_log; learners use public.learn_ask and
-- public.learn_my_questions. Idempotent: safe to re-run.
-- =============================================================================

create schema if not exists learn;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists learn.settings (
  id                 boolean primary key default true check (id),
  tutor_enabled      boolean not null default false,
  -- When on, answers the tutor marks as confident go straight to the learner.
  tutor_auto_answer  boolean not null default false,
  nudge_inactive     boolean not null default false,
  nudge_certificate  boolean not null default false,
  updated_by         uuid,
  updated_at         timestamptz not null default now()
);
insert into learn.settings default values on conflict do nothing;

create table if not exists learn.drafts (
  id                 uuid primary key default gen_random_uuid(),
  course_id          uuid not null references public.courses (id) on delete cascade,
  lesson_id          uuid not null references public.lessons (id) on delete cascade,
  kind               text not null check (kind in ('notes', 'quiz')),
  brief              text check (char_length(brief) <= 500),
  status             text not null default 'queued'
                       check (status in ('queued', 'writing', 'review', 'accepted', 'rejected', 'failed')),
  body_md            text check (char_length(body_md) <= 20000),
  questions          jsonb check (questions is null or jsonb_typeof(questions) = 'array'),
  redo_note          text check (char_length(redo_note) <= 300),
  -- The lesson text that accepted notes replaced, so it can be put back.
  replaced_md        text,
  attempts           smallint not null default 0,
  writing_started_at timestamptz,
  last_error         text check (char_length(last_error) <= 300),
  llm_model          text check (char_length(llm_model) <= 100),
  requested_by       uuid,
  decided_by         uuid,
  decided_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists drafts_status_idx on learn.drafts (status, created_at);
create unique index if not exists drafts_one_open_idx on learn.drafts (lesson_id, kind)
  where status in ('queued', 'writing', 'review');

create table if not exists learn.questions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles (id) on delete cascade,
  course_id          uuid not null references public.courses (id) on delete cascade,
  lesson_id          uuid references public.lessons (id) on delete set null,
  question           text not null check (char_length(question) between 5 and 1000),
  status             text not null default 'queued'
                       check (status in ('queued', 'thinking', 'review', 'answered', 'closed', 'failed')),
  answer             text check (char_length(answer) <= 4000),
  answered_by        text check (answered_by in ('tutor', 'staff')),
  confident          boolean,
  sources            uuid[] not null default '{}',
  attempts           smallint not null default 0,
  thinking_started_at timestamptz,
  last_error         text check (char_length(last_error) <= 300),
  decided_by         uuid,
  answered_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check ((status = 'answered') = (answer is not null and answered_at is not null))
);
create index if not exists questions_status_idx on learn.questions (status, created_at);
create index if not exists questions_user_idx on learn.questions (user_id, created_at desc);

-- One row per reminder sent, so nobody gets the same nudge twice.
create table if not exists learn.nudges (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  kind     text not null check (kind in ('inactive', 'certificate')),
  ref      text not null check (char_length(ref) <= 80),
  sent_at  timestamptz not null default now(),
  primary key (user_id, kind, ref)
);

-- ---------------------------------------------------------------------------
-- Worker API (content_service only)
-- ---------------------------------------------------------------------------

-- Is there anything for the learning agents to do? Lets the workflow skip starting a model.
create or replace function learn.pending_work()
returns integer
language sql stable security definer
set search_path = ''
as $$
  select (select count(*) from learn.drafts where status = 'queued'
                                              or (status = 'writing' and writing_started_at < now() - interval '30 minutes'))::int
       + (select count(*) from learn.questions q, learn.settings s
           where s.tutor_enabled
             and (q.status = 'queued' or (q.status = 'thinking' and q.thinking_started_at < now() - interval '30 minutes')))::int;
$$;

-- Claims drafts to write, with what the assistant needs to know about the lesson.
create or replace function learn.draft_claim(_limit integer default 3)
returns table (id uuid, kind text, brief text, redo_note text, previous_body text, lesson_title text, lesson_kind text,
               module_title text, module_lessons text[], course_title text, course_subtitle text, course_level text,
               course_outcomes text[], lesson_text text, module_text text, attempt smallint)
language plpgsql security definer
set search_path = ''
as $$
begin
  return query
  with claim as (
    select d.id from learn.drafts d
     where d.status = 'queued' or (d.status = 'writing' and d.writing_started_at < now() - interval '30 minutes')
     order by d.created_at
     limit greatest(1, least(coalesce(_limit, 3), 10))
     for update skip locked
  ), upd as (
    update learn.drafts d
       set status = 'writing', writing_started_at = now(), attempts = d.attempts + 1, updated_at = now()
      from claim where d.id = claim.id
    returning d.id, d.kind, d.brief, d.redo_note, d.body_md, d.lesson_id, d.attempts
  )
  select u.id, u.kind, u.brief, u.redo_note, u.body_md, l.title, l.kind::text, m.title,
         (select array_agg(l2.title order by l2.position) from public.lessons l2 where l2.module_id = m.id),
         c.title, c.subtitle, c.level::text, c.outcomes,
         left(coalesce(lc.body_md, ''), 8000),
         left(coalesce((select string_agg(lc2.body_md, E'\n\n' order by l3.position)
                          from public.lessons l3 join public.lesson_content lc2 on lc2.lesson_id = l3.id
                         where l3.module_id = m.id and l3.id <> l.id and lc2.body_md is not null), ''), 8000),
         u.attempts
    from upd u
    join public.lessons l on l.id = u.lesson_id
    join public.course_modules m on m.id = l.module_id
    join public.courses c on c.id = l.course_id
    left join public.lesson_content lc on lc.lesson_id = l.id;
end$$;

create or replace function learn.draft_save(_id uuid, _body_md text, _questions jsonb, _model text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  update learn.drafts
     set status = 'review', body_md = left(_body_md, 20000), questions = _questions, llm_model = left(_model, 100),
         last_error = null, updated_at = now()
   where id = _id and status = 'writing';
end$$;

create or replace function learn.draft_failed(_id uuid, _error text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _status text;
begin
  update learn.drafts
     set status = case when attempts >= 3 then 'failed' else 'queued' end, last_error = left(_error, 300), updated_at = now()
   where id = _id and status = 'writing'
  returning status into _status;
  return _status;
end$$;

-- Claims learner questions, each with the course text most likely to answer it (Postgres full-text search,
-- the asked lesson first). Only while the tutor is switched on.
create or replace function learn.question_claim(_limit integer default 5)
returns table (id uuid, question text, course_title text, lesson_title text, context jsonb, attempt smallint)
language plpgsql security definer
set search_path = ''
as $$
begin
  if not (select s.tutor_enabled from learn.settings s) then
    return;
  end if;
  return query
  with claim as (
    select q.id from learn.questions q
     where q.status = 'queued' or (q.status = 'thinking' and q.thinking_started_at < now() - interval '30 minutes')
     order by q.created_at
     limit greatest(1, least(coalesce(_limit, 5), 20))
     for update skip locked
  ), upd as (
    update learn.questions q
       set status = 'thinking', thinking_started_at = now(), attempts = q.attempts + 1, updated_at = now()
      from claim where q.id = claim.id
    returning q.id, q.question, q.course_id, q.lesson_id, q.attempts
  )
  select u.id, u.question, c.title, l.title,
         coalesce((
           select jsonb_agg(jsonb_build_object('lesson_id', x.id, 'title', x.title, 'text', x.txt) order by x.asked desc, x.rank desc)
             from (
               select l2.id, l2.title, left(lc.body_md, 3000) as txt, (l2.id = u.lesson_id) as asked,
                      ts_rank(to_tsvector('english', l2.title || ' ' || lc.body_md),
                              websearch_to_tsquery('english', u.question)) as rank
                 from public.lessons l2 join public.lesson_content lc on lc.lesson_id = l2.id
                where l2.course_id = u.course_id and lc.body_md is not null
                order by (l2.id = u.lesson_id) desc,
                         ts_rank(to_tsvector('english', l2.title || ' ' || lc.body_md),
                                 websearch_to_tsquery('english', u.question)) desc
                limit 4
             ) x), '[]'::jsonb),
         u.attempts
    from upd u
    join public.courses c on c.id = u.course_id
    left join public.lessons l on l.id = u.lesson_id;
end$$;

-- The learner gets an email when their question is answered.
create or replace function learn.notify_answered(_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _r record;
begin
  if to_regprocedure('notify.enqueue(text,text,text,text,text,jsonb)') is null then
    return;
  end if;
  select p.email, p.full_name, c.title as course_title, c.slug as course_slug, l.slug as lesson_slug
    into _r
    from learn.questions q join public.profiles p on p.id = q.user_id
    join public.courses c on c.id = q.course_id left join public.lessons l on l.id = q.lesson_id
   where q.id = _id;
  if _r.email is null then
    return;
  end if;
  perform notify.enqueue('tutor-answered:' || _id, 'learn.tutor_answered', 'email', _r.email, 'tutor_answered',
    jsonb_build_object('fullName', _r.full_name, 'courseTitle', _r.course_title, 'courseSlug', _r.course_slug,
                       'lessonSlug', _r.lesson_slug));
end$$;

-- Saves the tutor's answer: straight to the learner when confident and allowed, otherwise for an admin.
create or replace function learn.question_save(_id uuid, _answer text, _confident boolean, _sources uuid[])
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _auto boolean;
  _status text;
begin
  select s.tutor_auto_answer into _auto from learn.settings s;
  update learn.questions
     set status = case when coalesce(_auto, false) and coalesce(_confident, false) then 'answered' else 'review' end,
         answer = left(btrim(_answer), 4000), confident = coalesce(_confident, false),
         answered_by = case when coalesce(_auto, false) and coalesce(_confident, false) then 'tutor' end,
         answered_at = case when coalesce(_auto, false) and coalesce(_confident, false) then now() end,
         sources = coalesce(_sources[1:5], '{}'), last_error = null, updated_at = now()
   where id = _id and status = 'thinking'
  returning status into _status;
  if _status = 'answered' then
    perform learn.notify_answered(_id);
  end if;
  return _status;
end$$;

create or replace function learn.question_failed(_id uuid, _error text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _status text;
begin
  -- After 3 tries the question goes to an admin to answer by hand.
  update learn.questions
     set status = case when attempts >= 3 then 'review' else 'queued' end, last_error = left(_error, 300), updated_at = now()
   where id = _id and status = 'thinking'
  returning status into _status;
  return _status;
end$$;

-- Queues the reminder emails that are switched on. Returns how many were queued.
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
        jsonb_build_object('fullName', _r.full_name, 'courseTitle', _r.title, 'courseSlug', _r.slug));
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

-- ---------------------------------------------------------------------------
-- Learner API
-- ---------------------------------------------------------------------------
create or replace function public.learn_tutor_enabled()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select s.tutor_enabled from learn.settings s), false);
$$;

create or replace function public.learn_ask(_lesson uuid, _question text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _course uuid;
  _q text := btrim(coalesce(_question, ''));
  _id uuid;
begin
  if _uid is null then
    raise exception 'Sign in to ask the tutor' using errcode = '42501';
  end if;
  if not public.learn_tutor_enabled() then
    raise exception 'The tutor is not available right now' using errcode = '55000';
  end if;
  select l.course_id into _course from public.lessons l where l.id = _lesson;
  if _course is null or not public.is_enrolled(_course, _uid) then
    raise exception 'Enroll in the course to ask the tutor' using errcode = '42501';
  end if;
  if char_length(_q) not between 5 and 1000 then
    raise exception 'Ask in 5 to 1,000 characters' using errcode = '23514';
  end if;
  if (select count(*) from learn.questions where user_id = _uid and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You can ask 10 questions a day. Please try again tomorrow.' using errcode = '54000';
  end if;
  insert into learn.questions (user_id, course_id, lesson_id, question) values (_uid, _course, _lesson, _q)
  returning id into _id;
  return _id;
end$$;

-- A learner's own questions on one lesson. The answer shows only once it was sent.
create or replace function public.learn_my_questions(_lesson uuid)
returns table (id uuid, question text, status text, answer text, answered_by text, created_at timestamptz,
               answered_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select q.id, q.question,
         case when q.status = 'answered' then 'answered' when q.status = 'closed' then 'closed' else 'waiting' end,
         case when q.status = 'answered' then q.answer end,
         case when q.status = 'answered' then q.answered_by end,
         q.created_at, q.answered_at
    from learn.questions q
   where q.user_id = auth.uid() and q.lesson_id = _lesson
   order by q.created_at desc
   limit 20;
$$;

-- ---------------------------------------------------------------------------
-- Inbox: same as S2 plus drafts and tutor answers waiting for the owner.
-- ---------------------------------------------------------------------------
create or replace function ops.inbox_items()
returns table (key text, kind text, label text, count integer, oldest_at timestamptz, href text)
language sql stable security definer
set search_path = ''
as $$
  select * from (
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
    select 'grading', 'todo', 'Assignments waiting for a grade', count(*)::int, min(s.submitted_at), '/instructor'
      from public.assignment_submissions s where s.status = 'submitted'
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

update ops.agents set built = true,
       job = 'Drafts lesson notes and quiz questions for a lesson when you ask; you accept each draft into the course.'
 where key = 'course-assistant';
update ops.agents set built = true,
       job = 'Answers enrolled learners from the course''s own lessons and names them; you check answers before they go out.'
 where key = 'tutor';
update ops.agents set built = true,
       job = 'Emails learners who went quiet for 7 days, and congratulates new certificate holders with their link.'
 where key = 'learner-success';

-- ---------------------------------------------------------------------------
-- Admin API (public, so PostgREST exposes it; each call re-checks the admin role)
-- ---------------------------------------------------------------------------
create or replace function public.learn_admin_settings()
returns table (tutor_enabled boolean, tutor_auto_answer boolean, nudge_inactive boolean, nudge_certificate boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select s.tutor_enabled, s.tutor_auto_answer, s.nudge_inactive, s.nudge_certificate from learn.settings s;
end$$;

create or replace function public.learn_admin_save_settings(
  _tutor_enabled boolean, _tutor_auto_answer boolean, _nudge_inactive boolean, _nudge_certificate boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before jsonb;
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' into _before from learn.settings s for update;
  update learn.settings
     set tutor_enabled = coalesce(_tutor_enabled, false), tutor_auto_answer = coalesce(_tutor_auto_answer, false),
         nudge_inactive = coalesce(_nudge_inactive, false), nudge_certificate = coalesce(_nudge_certificate, false),
         updated_by = auth.uid(), updated_at = now();
  perform public.write_audit('learn.settings_saved', 'learn_settings', 'settings', _before,
    jsonb_build_object('tutor_enabled', coalesce(_tutor_enabled, false), 'tutor_auto_answer', coalesce(_tutor_auto_answer, false),
                       'nudge_inactive', coalesce(_nudge_inactive, false), 'nudge_certificate', coalesce(_nudge_certificate, false)));
end$$;

-- Courses and their lessons, for picking what to draft.
create or replace function public.learn_admin_lessons()
returns table (course_id uuid, course_title text, course_status text, module_title text, lesson_id uuid, lesson_title text,
               lesson_kind text, has_text boolean, quiz_questions integer, open_draft text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select c.id, c.title, c.status::text, m.title, l.id, l.title, l.kind::text,
           coalesce(char_length(lc.body_md) > 0, false),
           (select count(*)::int from public.quiz_questions qq where qq.lesson_id = l.id),
           (select d.status from learn.drafts d where d.lesson_id = l.id and d.status in ('queued', 'writing', 'review') limit 1)
      from public.courses c
      join public.course_modules m on m.course_id = c.id
      join public.lessons l on l.module_id = m.id
      left join public.lesson_content lc on lc.lesson_id = l.id
     where c.status <> 'archived'
     order by c.title, m.position, l.position;
end$$;

create or replace function public.learn_admin_request_draft(_lesson uuid, _kind text, _brief text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _l record;
  _id uuid;
  _brief_clean text := nullif(btrim(coalesce(_brief, '')), '');
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select l.id, l.course_id, l.kind::text as kind into _l from public.lessons l where l.id = _lesson;
  if _l.id is null then
    raise exception 'lesson not found' using errcode = 'P0002';
  end if;
  if _kind not in ('notes', 'quiz') then
    raise exception 'unknown draft kind' using errcode = '22023';
  end if;
  if (_kind = 'quiz') <> (_l.kind = 'quiz') then
    raise exception '%', case when _kind = 'quiz' then 'Quiz questions go in a quiz lesson' else 'A quiz lesson gets quiz questions, not notes' end
      using errcode = '55000';
  end if;
  if char_length(_brief_clean) > 500 then
    raise exception 'Keep the brief to 500 characters' using errcode = '23514';
  end if;
  insert into learn.drafts (course_id, lesson_id, kind, brief, requested_by)
  values (_l.course_id, _lesson, _kind, _brief_clean, auth.uid())
  on conflict (lesson_id, kind) where status in ('queued', 'writing', 'review') do nothing
  returning id into _id;
  if _id is null then
    raise exception 'This lesson already has a draft on the way' using errcode = '23505';
  end if;
  perform public.write_audit('learn.draft_requested', 'learn_draft', _id::text, null,
    jsonb_build_object('lesson_id', _lesson, 'kind', _kind));
  return _id;
end$$;

create or replace function public.learn_admin_drafts(_status text default 'review', _limit integer default 30)
returns table (id uuid, course_title text, lesson_id uuid, lesson_title text, kind text, brief text, status text, body_md text,
               questions jsonb, last_error text, attempts smallint, created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select d.id, c.title, l.id, l.title, d.kind, d.brief, d.status, d.body_md, d.questions, d.last_error, d.attempts,
           d.created_at, d.updated_at
      from learn.drafts d join public.lessons l on l.id = d.lesson_id join public.courses c on c.id = d.course_id
     where case coalesce(_status, 'review')
             when 'open' then d.status in ('queued', 'writing')
             when 'done' then d.status in ('accepted', 'rejected', 'failed')
             else d.status = 'review' end
     order by d.updated_at desc
     limit least(greatest(coalesce(_limit, 30), 1), 100);
end$$;

-- accept: notes replace the lesson's text; quiz questions are added after the lesson's existing ones.
-- reject: closes the draft. redo: writes it again, with an optional note for the assistant.
create or replace function public.learn_admin_draft_decide(_id uuid, _action text, _note text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _d learn.drafts;
  _pos integer;
  _q jsonb;
  _n integer := 0;
  _note_clean text := nullif(btrim(coalesce(_note, '')), '');
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into _d from learn.drafts where id = _id for update;
  if _d.id is null then
    raise exception 'draft not found' using errcode = 'P0002';
  end if;
  if _d.status <> 'review' then
    raise exception 'Only a draft waiting for review can be decided' using errcode = '55000';
  end if;
  if _action = 'accept' then
    if _d.kind = 'notes' then
      update learn.drafts set replaced_md = (select lc.body_md from public.lesson_content lc where lc.lesson_id = _d.lesson_id)
       where id = _id;
      insert into public.lesson_content (lesson_id, body_md) values (_d.lesson_id, _d.body_md)
      on conflict (lesson_id) do update set body_md = excluded.body_md, updated_at = now();
    else
      select coalesce(max(position), 0) into _pos from public.quiz_questions where lesson_id = _d.lesson_id;
      for _q in select * from jsonb_array_elements(coalesce(_d.questions, '[]'::jsonb)) loop
        _n := _n + 1;
        insert into public.quiz_questions (lesson_id, position, prompt, multi, options, correct_option_ids, explanation)
        values (_d.lesson_id, _pos + _n, _q ->> 'prompt',
                jsonb_array_length(_q -> 'correct') > 1, _q -> 'options',
                array(select jsonb_array_elements_text(_q -> 'correct')), _q ->> 'explanation');
      end loop;
    end if;
    update learn.drafts set status = 'accepted', decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = _id;
  elsif _action = 'reject' then
    update learn.drafts set status = 'rejected', decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = _id;
  elsif _action = 'redo' then
    if char_length(_note_clean) > 300 then
      raise exception 'Keep the note to 300 characters' using errcode = '23514';
    end if;
    update learn.drafts set status = 'queued', redo_note = _note_clean, attempts = 0, updated_at = now() where id = _id;
  else
    raise exception 'unknown action' using errcode = '22023';
  end if;
  perform public.write_audit('learn.draft_' || _action, 'learn_draft', _id::text, jsonb_build_object('status', 'review'),
    jsonb_build_object('lesson_id', _d.lesson_id, 'kind', _d.kind, 'questions_added', _n));
end$$;

create or replace function public.learn_admin_questions(_status text default 'review', _limit integer default 30)
returns table (id uuid, learner_name text, course_title text, lesson_title text, question text, status text, answer text,
               answered_by text, confident boolean, source_titles text[], created_at timestamptz, answered_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select q.id, coalesce(p.full_name, 'Learner'), c.title, l.title, q.question, q.status, q.answer, q.answered_by, q.confident,
           coalesce((select array_agg(l2.title) from public.lessons l2 where l2.id = any (q.sources)), '{}'),
           q.created_at, q.answered_at
      from learn.questions q
      join public.profiles p on p.id = q.user_id
      join public.courses c on c.id = q.course_id
      left join public.lessons l on l.id = q.lesson_id
     where case coalesce(_status, 'review')
             when 'open' then q.status in ('queued', 'thinking')
             when 'done' then q.status in ('answered', 'closed')
             else q.status = 'review' end
     order by q.created_at desc
     limit least(greatest(coalesce(_limit, 30), 1), 100);
end$$;

-- Sends an answer to the learner (the tutor's draft as edited, or the admin's own words).
create or replace function public.learn_admin_question_answer(_id uuid, _answer text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _status text;
  _a text := btrim(coalesce(_answer, ''));
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(_a) not between 2 and 4000 then
    raise exception 'Write an answer of up to 4,000 characters' using errcode = '23514';
  end if;
  select status into _status from learn.questions where id = _id for update;
  if _status is null then
    raise exception 'question not found' using errcode = 'P0002';
  end if;
  if _status in ('answered', 'closed') then
    raise exception 'This question is already %', _status using errcode = '55000';
  end if;
  update learn.questions
     set status = 'answered', answer = _a, answered_by = 'staff', answered_at = now(), decided_by = auth.uid(), updated_at = now()
   where id = _id;
  perform learn.notify_answered(_id);
  perform public.write_audit('learn.question_answered', 'learn_question', _id::text, jsonb_build_object('status', _status), null);
end$$;

create or replace function public.learn_admin_question_close(_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update learn.questions set status = 'closed', decided_by = auth.uid(), updated_at = now()
   where id = _id and status not in ('answered', 'closed');
  if not found then
    raise exception 'Only an open question can be closed' using errcode = '55000';
  end if;
  perform public.write_audit('learn.question_closed', 'learn_question', _id::text, null, null);
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table learn.settings enable row level security;
alter table learn.drafts enable row level security;
alter table learn.questions enable row level security;
alter table learn.nudges enable row level security;
revoke all on all tables in schema learn from public, anon, authenticated;
revoke all on schema learn from public, anon, authenticated;
grant usage on schema learn to content_service;

revoke execute on all functions in schema learn from public, anon, authenticated;
grant execute on function
  learn.pending_work(),
  learn.draft_claim(integer),
  learn.draft_save(uuid, text, jsonb, text),
  learn.draft_failed(uuid, text),
  learn.question_claim(integer),
  learn.question_save(uuid, text, boolean, uuid[]),
  learn.question_failed(uuid, text),
  learn.nudge_run()
  to content_service;

revoke execute on function public.learn_tutor_enabled(), public.learn_ask(uuid, text), public.learn_my_questions(uuid)
  from public, anon;
grant execute on function public.learn_tutor_enabled(), public.learn_ask(uuid, text), public.learn_my_questions(uuid)
  to authenticated;

revoke execute on function
  public.learn_admin_settings(),
  public.learn_admin_save_settings(boolean, boolean, boolean, boolean),
  public.learn_admin_lessons(),
  public.learn_admin_request_draft(uuid, text, text),
  public.learn_admin_drafts(text, integer),
  public.learn_admin_draft_decide(uuid, text, text),
  public.learn_admin_questions(text, integer),
  public.learn_admin_question_answer(uuid, text),
  public.learn_admin_question_close(uuid)
  from public, anon;
grant execute on function
  public.learn_admin_settings(),
  public.learn_admin_save_settings(boolean, boolean, boolean, boolean),
  public.learn_admin_lessons(),
  public.learn_admin_request_draft(uuid, text, text),
  public.learn_admin_drafts(text, integer),
  public.learn_admin_draft_decide(uuid, text, text),
  public.learn_admin_questions(text, integer),
  public.learn_admin_question_answer(uuid, text),
  public.learn_admin_question_close(uuid)
  to authenticated;
