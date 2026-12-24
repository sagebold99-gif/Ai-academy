/* Phase 1 of the agent-run academy: one approval desk (docs/automation/approval-desk.md).

   * ops.action_policy   what each kind of action may do without the owner, and the most it may ever do.
                         An action that is not listed always asks. Only a migration can raise a ceiling.
   * the stop switch     ops.settings.stopped_at: nothing goes out by itself while it is set.
   * ops.waiting_items() everything that waits for the owner, whatever table it lives in.
   * ops.desk_*          the owner's private Telegram chat: notices, single-use buttons, reminders.

   No agent gains freedom here: every level below is what the code already did.
   Safe to run twice. Existing decision functions are called, not replaced. */

-- ---------------------------------------------------------------------------
-- Policy
-- ---------------------------------------------------------------------------
create table if not exists ops.action_policy (
  action      text primary key check (action ~ '^[a-z][a-z_]*(\.[a-z_]+)+$'),
  label       text not null check (char_length(label) between 3 and 120),
  level       text not null default 'ask' check (level in ('ask', 'delayed', 'sampled', 'alone')),
  ceiling     text not null default 'ask' check (ceiling in ('ask', 'delayed', 'sampled', 'alone')),
  -- Decided on the signed-in page only: the phone gets a link, never an approve button.
  critical    boolean not null default false,
  -- The whole draft may be shown in Telegram: public content only, never what a learner wrote or will read.
  on_phone    boolean not null default false,
  reminders   text not null default 'daily' check (reminders in ('critical', 'help', 'dated', 'plan', 'daily')),
  position    smallint not null default 100,
  updated_at  timestamptz not null default now(),
  check (not critical or (ceiling = 'ask' and not on_phone))
);

create or replace function ops.level_rank(_level text)
returns integer language sql immutable set search_path = ''
as $$ select array_position(array['ask', 'delayed', 'sampled', 'alone'], _level) $$;

create or replace function ops.action_policy_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  _migration boolean := coalesce(current_setting('ops.policy_migration', true), '') = 'on';
begin
  if tg_op = 'DELETE' then
    if not _migration then
      raise exception 'only a migration removes a policy row' using errcode = '42501';
    end if;
    return old;
  end if;
  if ops.level_rank(new.level) > ops.level_rank(new.ceiling) then
    raise exception '% may not go above %', new.action, new.ceiling using errcode = '42501';
  end if;
  if not _migration and (tg_op = 'INSERT' or new.action <> old.action
       or ops.level_rank(new.ceiling) > ops.level_rank(old.ceiling)
       or (old.critical and not new.critical) or (new.on_phone and not old.on_phone)) then
    raise exception 'only a migration gives an action more freedom' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end$$;
drop trigger if exists action_policy_guard on ops.action_policy;
create trigger action_policy_guard before insert or update or delete on ops.action_policy
  for each row execute function ops.action_policy_guard();

do $$
begin
  perform set_config('ops.policy_migration', 'on', true);
  insert into ops.action_policy (position, action, label, level, ceiling, critical, on_phone, reminders) values
    ( 1, 'money.payout',         'Affiliate payout',                                        'ask', 'ask', true,  false, 'critical'),
    ( 2, 'money.change',         'Refund, manual payment, price, coupon or GST change',     'ask', 'ask', true,  false, 'critical'),
    ( 3, 'exam.publish',         'Exam questions, pass mark or publishing an exam',         'ask', 'ask', true,  false, 'critical'),
    ( 4, 'quiz.change',          'Quiz questions for a course',                             'ask', 'ask', true,  false, 'critical'),
    ( 5, 'grade.deciding',       'A mark that decides a pass, or a changed grade',          'ask', 'ask', true,  false, 'critical'),
    ( 6, 'certificate.change',   'Revoking or reissuing a certificate',                     'ask', 'ask', true,  false, 'critical'),
    ( 7, 'post.linkedin',        'LinkedIn post',                                           'ask', 'ask', true,  false, 'dated'),
    ( 8, 'email.broadcast',      'Newsletter or broadcast email',                           'ask', 'ask', true,  false, 'critical'),
    ( 9, 'account.change',       'Suspending or deleting an account, or a data request',    'ask', 'ask', true,  false, 'critical'),
    (10, 'legal.page',           'Legal or policy page',                                    'ask', 'ask', true,  false, 'critical'),
    (11, 'system.change',        'Migration, merge, key or paid service',                   'ask', 'ask', true,  false, 'critical'),
    (20, 'help.reply',           'Help reply on billing, or not covered by a help note',    'ask', 'ask', false, false, 'help'),
    (21, 'tutor.answer_uncited', 'Tutor answer that cites no lesson',                       'ask', 'ask', false, false, 'help'),
    (22, 'content.week_plan',    'Weekly content plan',                                     'ask', 'ask', false, true,  'plan'),
    (23, 'review.show',          'Course review from a learner',                            'ask', 'ask', false, false, 'daily'),
    (30, 'post.academy',         'Instagram post',                                          'ask', 'delayed', false, true,  'dated'),
    (31, 'video.publish',        'News video (Reel and Short)',                             'ask', 'delayed', false, false, 'daily'),
    (32, 'comment.reply',        'Reply to a public comment',                               'ask', 'delayed', false, false, 'daily'),
    (33, 'lesson.text',          'New text for a lesson',                                   'ask', 'delayed', false, true,  'daily'),
    (34, 'help.reply_covered',   'Help reply fully covered by a help note',                 'ask', 'sampled', false, false, 'help'),
    (35, 'grade.feedback',       'Assignment feedback without a deciding mark',             'ask', 'sampled', false, false, 'daily'),
    (36, 'news.publish',         'News item',                                               'ask', 'sampled', false, true,  'daily'),
    (37, 'email.template',       'Welcome, reminder or congratulation email',               'ask', 'sampled', false, true,  'daily'),
    (40, 'tutor.answer_cited',   'Tutor answer that cites a lesson',                        'sampled', 'sampled', false, false, 'daily'),
    (41, 'comment.hide',         'Hiding spam, or a 24 hour mute',                          'ask', 'sampled', false, false, 'daily'),
    (50, 'draft.write',          'Writing a draft nobody outside sees',                     'alone', 'alone', false, false, 'daily'),
    (51, 'record.issue',         'Certificate when the rules are met, invoice for a verified payment', 'alone', 'alone', false, false, 'daily')
  on conflict (action) do nothing;
  perform set_config('ops.policy_migration', '', true);
end$$;

alter table ops.settings add column if not exists stopped_at timestamptz;
alter table ops.settings add column if not exists desk_week_on date;

create or replace function ops.stopped()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select s.stopped_at is not null from ops.settings s), false) $$;

-- The level in force now. Unknown actions ask, and everything asks while the stop switch is on.
create or replace function ops.policy_level(_action text)
returns text language sql stable security definer set search_path = ''
as $$
  select case when ops.stopped() then 'ask'
              else coalesce((select p.level from ops.action_policy p where p.action = _action), 'ask') end
$$;

-- ---------------------------------------------------------------------------
-- The stop switch, checked where work leaves the academy. Same functions as before plus that one check.
-- ---------------------------------------------------------------------------
create or replace function content.brand_due(_limit integer default 10)
returns table (id uuid, platform text, kind text, status text, body text, hashtags text[],
               image_headline text, image_subline text, fact_kind text, with_image boolean,
               external_container_id text, publish_started_at timestamptz, attempts smallint)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.platform, p.kind, p.status, p.body, p.hashtags, p.image_headline, p.image_subline,
         f.kind, c.with_image, p.external_container_id, p.publish_started_at, p.attempts
    from content.brand_posts p
    join content.brand_channels c on c.platform = p.platform and c.enabled
    left join content.brand_facts f on f.id = p.fact_id
   where not ops.stopped()
     and ((p.status = 'approved' and p.scheduled_for <= now()) or p.status = 'publishing')
   order by p.scheduled_for
   limit greatest(1, least(coalesce(_limit, 10), 50));
$$;

create or replace function content.video_due(_limit integer default 5)
returns table (id uuid, status text, caption text, hashtags text[], headline text, video_path text, cover_path text,
               external_container_id text, publish_started_at timestamptz, attempts smallint)
language sql stable security definer
set search_path = ''
as $$
  select v.id, v.status, v.caption, v.hashtags, v.headline, v.video_path, v.cover_path,
         v.external_container_id, v.publish_started_at, v.attempts
    from content.videos v
    cross join content.video_settings s
   where s.instagram_enabled and not ops.stopped()
     and ((v.status = 'approved' and v.scheduled_for <= now()) or v.status = 'publishing')
   order by v.scheduled_for
   limit greatest(1, least(coalesce(_limit, 5), 20));
$$;

create or replace function content.yt_due(_limit integer default 3)
returns table (
  id uuid, status text, yt_status text, upload_uri text, attempts smallint, started_at timestamptz,
  title text, description text, hashtags text[], headline text, caption text, video_path text, size_bytes integer,
  privacy text, category text, synthetic boolean)
language sql stable security definer
set search_path = ''
as $$
  select v.id, v.status, y.status, y.upload_uri, coalesce(y.attempts, 0::smallint), y.started_at,
         v.youtube_title, v.youtube_description, v.hashtags, v.headline, v.caption, v.video_path, v.size_bytes,
         s.youtube_privacy, s.youtube_category, s.youtube_synthetic
    from content.videos v
    cross join content.video_settings s
    left join content.video_youtube y on y.video_id = v.id
   where s.youtube_enabled and not ops.stopped()
     and s.youtube_enabled_at is not null
     and v.status in ('approved', 'publishing', 'published', 'failed')
     and v.scheduled_for is not null and v.scheduled_for <= now()
     and v.scheduled_for >= s.youtube_enabled_at
     and v.video_path is not null and v.files_removed_at is null
     and (y.video_id is null
       or y.status = 'uploading'
       or (y.status = 'pending' and coalesce(y.next_attempt_at, now()) <= now()))
   order by v.scheduled_for
   limit greatest(1, least(coalesce(_limit, 3), 10));
$$;

create or replace function content.brand_mark_publishing(_id uuid, _container_id text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  update content.brand_posts
     set status = 'publishing', external_container_id = coalesce(_container_id, external_container_id),
         publish_started_at = coalesce(publish_started_at, now()), updated_at = now()
   where id = _id and (status = 'publishing' or (status = 'approved' and not ops.stopped()));
  if not found then
    return false;
  end if;
  insert into content.events (brand_post_id, kind, detail)
  values (_id, 'brand_publishing', jsonb_build_object('container', left(_container_id, 200)));
  return true;
end$$;

create or replace function content.video_mark_publishing(_id uuid, _container_id text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  update content.videos
     set status = 'publishing', external_container_id = coalesce(_container_id, external_container_id),
         publish_started_at = coalesce(publish_started_at, now()), updated_at = now()
   where id = _id and (status = 'publishing' or (status = 'approved' and not ops.stopped()));
  if not found then
    return false;
  end if;
  insert into content.events (video_id, kind, detail)
  values (_id, 'video_publishing', jsonb_build_object('container', left(_container_id, 200)));
  return true;
end$$;

create or replace function content.yt_begin(_id uuid, _upload_uri text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _n integer;
  _privacy text := (select youtube_privacy from content.video_settings);
begin
  -- An upload already under way finishes; a new one waits.
  if ops.stopped() and not exists (select 1 from content.video_youtube y where y.video_id = _id and y.status = 'uploading') then
    return false;
  end if;
  insert into content.video_youtube (video_id, status, upload_uri, privacy)
  values (_id, 'uploading', _upload_uri, _privacy)
  on conflict (video_id) do update
     set status = 'uploading',
         upload_uri = coalesce(excluded.upload_uri, content.video_youtube.upload_uri),
         privacy = case when excluded.upload_uri is not null then excluded.privacy
                        else coalesce(content.video_youtube.privacy, excluded.privacy) end,
         started_at = case when content.video_youtube.status = 'pending' then now() else content.video_youtube.started_at end,
         updated_at = now()
   where content.video_youtube.status in ('pending', 'uploading');
  get diagnostics _n = row_count;
  if _n > 0 then
    insert into content.events (video_id, kind, detail)
    values (_id, 'youtube_upload_started', jsonb_build_object('resumable', _upload_uri is not null));
  end if;
  return _n > 0;
end$$;

create or replace function learn.question_save(_id uuid, _answer text, _confident boolean, _sources uuid[])
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _auto boolean;
  _status text;
begin
  select s.tutor_auto_answer and ops.policy_level('tutor.answer_cited') <> 'ask' into _auto from learn.settings s;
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

-- ---------------------------------------------------------------------------
-- Everything that waits for the owner, in one shape
--   action    the policy row. An unknown one counts as critical.
--   private   a learner's words, or words meant for one learner: never leaves the signed-in pages
--   decidable the desk can carry out yes and no itself; the rest is decided on its own page (href)
--   stamp     changes with the draft, so a decision only ever counts for the text that was shown
-- ---------------------------------------------------------------------------
create or replace function ops.waiting_items()
returns table (kind text, id text, action text, title text, body text, private boolean, decidable boolean,
               can_reject boolean, created_at timestamptz, due_at timestamptz, href text, stamp text)
language sql stable security definer
set search_path = ''
as $$
  select w.kind, w.id, w.action, w.title, w.body, w.private, w.decidable, w.can_reject, w.created_at, w.due_at, w.href,
         md5(jsonb_build_array(w.kind, w.id, w.title, w.body, w.extra)::text)
    from (
      select 'task', t.id::text, case t.type when 'support.send' then 'help.reply' else t.type end,
             coalesce(t.input #>> '{owner_brief,title}', t.type), t.input #>> '{owner_brief,summary}',
             true, false, false, t.created_at, null::timestamptz, '/admin/approvals', t.input::text
        from ops.tasks t where t.state = 'awaiting_owner'
      union all
      select 'plan', p.id::text, 'content.week_plan', 'Content plan for the week of ' || to_char(p.week_start, 'DD Mon'),
             (select string_agg(to_char(i.slot_at at time zone 'Asia/Kolkata', 'Dy HH24:MI') || ' ' || i.channel || ', ' || i.kind
                       || coalesce(': ' || nullif(concat_ws('. ', f.title, i.brief), ''), ''), E'\n' order by i.slot_at, i.channel)
                from ops.work_items i left join content.brand_facts f on f.id = i.fact_id
               where i.plan_id = p.id and not i.dropped),
             false, true, false, p.created_at, null, '/admin/plan', ''
        from ops.plans p
       where p.status = 'review' and p.week_start + 6 >= (now() at time zone 'Asia/Kolkata')::date
      union all
      select 'post', b.id::text, case b.platform when 'instagram' then 'post.academy' else 'post.linkedin' end,
             case b.platform when 'instagram' then 'Instagram post' else 'LinkedIn post' end,
             concat_ws(E'\n\n', b.body, (select string_agg('#' || h, ' ') from unnest(b.hashtags) h),
                       'On the picture: ' || nullif(concat_ws(' / ', b.image_headline, b.image_subline), '')),
             false, true, true, b.created_at, b.scheduled_for, '/admin/content/brand', b.scheduled_for::text
        from content.brand_posts b where b.status = 'review' and b.scheduled_for > now()
      union all
      select 'video', v.id::text, 'video.publish', coalesce(v.headline, 'News video'), v.caption,
             false, false, false, v.updated_at, null, '/admin/content/videos', v.video_path
        from content.videos v where v.status = 'review'
      union all
      select 'tutor', q.id::text, 'tutor.answer_uncited', 'Tutor answer to check',
             'Question: ' || q.question || E'\n\nAnswer: ' || q.answer,
             true, true, false, q.created_at, null, '/admin/learning', ''
        from learn.questions q where q.status = 'review' and q.answer is not null
      union all
      select 'draft', d.id::text, case d.kind when 'quiz' then 'quiz.change' else 'lesson.text' end,
             case d.kind when 'quiz' then 'Quiz questions for ' else 'New text for ' end || l.title,
             case d.kind when 'quiz' then (select string_agg(n || '. ' || (x ->> 'prompt'), E'\n' order by n)
                                             from jsonb_array_elements(d.questions) with ordinality e (x, n))
                         else d.body_md end,
             false, d.kind = 'notes', true, d.updated_at, null, '/admin/learning', d.questions::text
        from learn.drafts d join public.lessons l on l.id = d.lesson_id where d.status = 'review'
      union all
      select 'review', r.id::text, 'review.show', r.rating || ' star review of ' || c.title, r.body,
             true, true, true, r.updated_at, null, '/admin/reviews', r.rating::text
        from public.course_reviews r join public.courses c on c.id = r.course_id where r.status = 'pending'
      union all
      select 'payout', p.id::text, 'money.payout', 'Affiliate payout request', null,
             true, false, false, p.requested_at, null, '/admin/referrals', ''
        from public.payouts p where p.status = 'requested'
    ) w (kind, id, action, title, body, private, decidable, can_reject, created_at, due_at, href, extra)
$$;

-- What became of an item that no longer waits: yes, no, changed, expired or gone.
create or replace function ops.desk_verdict(_kind text, _id text)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _s text;
begin
  _s := case _kind
    when 'task' then (select t.state from ops.tasks t where t.id = _id::bigint)
    when 'plan' then (select p.status from ops.plans p where p.id = _id::uuid)
    when 'post' then (select b.status from content.brand_posts b where b.id = _id::uuid)
    when 'video' then (select v.status from content.videos v where v.id = _id::uuid)
    when 'tutor' then (select q.status from learn.questions q where q.id = _id::uuid)
    when 'draft' then (select d.status from learn.drafts d where d.id = _id::uuid)
    when 'review' then (select r.status from public.course_reviews r where r.id = _id::uuid)
    when 'payout' then (select p.status from public.payouts p where p.id = _id::uuid) end;
  return case
    when _s is null or _s = 'cancelled' then 'gone'
    when _s in ('approved', 'publishing', 'published', 'answered', 'accepted', 'paid') then 'yes'
    when _s = 'failed' then case when _kind in ('post', 'video') then 'yes' else 'gone' end
    when _s in ('rejected', 'hidden') or (_s = 'closed' and _kind = 'tutor') then 'no'
    when _s = 'review' and _kind in ('post', 'plan') then 'expired'
    else 'changed' end;
end$$;

/* Yes or no to one waiting item, through the function its own page uses, so the effect and the audit row are the same.
   The caller must already be the superadmin (auth.uid()). _stamp is what the owner was shown. */
create or replace function ops.desk_decide(_kind text, _id text, _decision text, _stamp text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _w record;
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can decide agent work.' using errcode = '42501';
  end if;
  if _decision is null or _decision not in ('approve', 'reject') then
    raise exception 'Unknown decision.' using errcode = '22023';
  end if;
  -- Hold the row, so the draft can't change between the check and the decision.
  case _kind
    when 'plan' then perform 1 from ops.plans where id = _id::uuid for update;
    when 'post' then perform 1 from content.brand_posts where id = _id::uuid for update;
    when 'tutor' then perform 1 from learn.questions where id = _id::uuid for update;
    when 'draft' then perform 1 from learn.drafts where id = _id::uuid for update;
    when 'review' then perform 1 from public.course_reviews where id = _id::uuid for update;
    else raise exception 'Decide this one on its own page.' using errcode = '22023';
  end case;
  select * into _w from ops.waiting_items() w where w.kind = _kind and w.id = _id;
  if _w.id is null then
    raise exception 'This is not waiting for you any more.' using errcode = '55000';
  end if;
  if not _w.decidable then
    raise exception 'Decide this one on its own page.' using errcode = '22023';
  end if;
  if _w.stamp is distinct from _stamp then
    raise exception 'The draft changed after you saw it. Look at the new one first.' using errcode = '55000';
  end if;
  if _decision = 'reject' and not _w.can_reject then
    raise exception 'Open the page to change or close this one.' using errcode = '22023';
  end if;
  case _kind
    when 'plan' then perform public.ops_admin_plan_decide(_id::uuid, 'approve');
    when 'post' then perform public.content_admin_brand_decide(_id::uuid, _decision, null);
    when 'tutor' then
      perform public.learn_admin_question_answer(_id::uuid, (select q.answer from learn.questions q where q.id = _id::uuid));
    when 'draft' then
      perform public.learn_admin_draft_decide(_id::uuid, case _decision when 'approve' then 'accept' else 'reject' end, null);
    when 'review' then
      perform public.review_admin_decide(_id::uuid, case _decision when 'approve' then 'approve' else 'hide' end);
  end case;
end$$;

-- ---------------------------------------------------------------------------
-- The owner's Telegram chat
-- ---------------------------------------------------------------------------
create table if not exists ops.desk_link (
  id               boolean primary key default true check (id),
  user_id          uuid not null references public.profiles (id) on delete cascade,
  chat_id          bigint,
  code_hash        text,
  code_expires_at  timestamptz,
  linked_at        timestamptz
);

-- One row per draft that waited: what was sent about it, its button code (hashed) and how it ended. No draft text.
create table if not exists ops.desk_notices (
  id               bigint generated always as identity primary key,
  kind             text not null,
  item_id          text not null,
  action           text not null,
  stamp            text not null,
  created_at       timestamptz not null default now(),
  due_at           timestamptz,
  code_hash        text unique,
  code_expires_at  timestamptz,
  claimed_at       timestamptz,
  attempts         smallint not null default 0,
  last_error       text check (char_length(last_error) <= 300),
  sent_at          timestamptz,
  message_id       bigint,
  remind_at        timestamptz,
  closed_at        timestamptz,
  verdict          text check (verdict in ('yes', 'no', 'changed', 'expired', 'gone')),
  via              text check (via in ('phone', 'website')),
  -- The message in the chat still shows buttons for something already decided.
  tidy             boolean not null default false,
  check ((closed_at is null) = (verdict is null))
);
create unique index if not exists desk_notices_open_idx on ops.desk_notices (kind, item_id) where closed_at is null;
create index if not exists desk_notices_closed_idx on ops.desk_notices (closed_at);

alter table ops.action_policy enable row level security;
alter table ops.desk_link enable row level security;
alter table ops.desk_notices enable row level security;

create or replace function ops.desk_hash(_code text)
returns text language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(_code, 'UTF8')), 'hex') $$;

-- 160 random bits as 40 hex characters: with a prefix it fits Telegram's 64 bytes of button data and its start links.
create or replace function ops.desk_code()
returns text language sql volatile set search_path = ''
as $$ select left(ops.desk_hash(gen_random_uuid()::text || gen_random_uuid()::text), 40) $$;

-- The superadmin behind a chat, or null. A chat linked by someone who is no longer the superadmin counts for nothing.
create or replace function ops.desk_owner(_chat bigint)
returns uuid language sql stable security definer set search_path = ''
as $$ select l.user_id from ops.desk_link l where l.chat_id = _chat and public.is_superadmin(l.user_id) $$;

-- The next 08:00 in India.
create or replace function ops.desk_morning(_after timestamptz)
returns timestamptz language sql stable set search_path = ''
as $$
  select (d + case when t < time '08:00' then 0 else 1 end + time '08:00') at time zone 'Asia/Kolkata'
    from (select (_after at time zone 'Asia/Kolkata')::date d, (_after at time zone 'Asia/Kolkata')::time t) x
$$;

-- Messages wait from 22:00 to 08:00 in India.
create or replace function ops.desk_quiet(_at timestamptz default now())
returns boolean language sql stable set search_path = ''
as $$ select (_at at time zone 'Asia/Kolkata')::time >= time '22:00' or (_at at time zone 'Asia/Kolkata')::time < time '08:00' $$;

-- When to remind after a message sent (_first) or after a reminder. Null: no more reminders.
create or replace function ops.desk_next_reminder(_rule text, _first boolean, _at timestamptz, _due timestamptz)
returns timestamptz language sql stable set search_path = ''
as $$
  select case
    when _rule in ('critical', 'help') then case when _first then _at + interval '4 hours' else ops.desk_morning(_at) end
    when _rule = 'dated' then case when _first and _due > _at then _at + (_due - _at) / 2 end
    when _rule = 'plan' then case when _first then
      ((date_trunc('week', _at at time zone 'Asia/Kolkata') + interval '7 days 8 hours') at time zone 'Asia/Kolkata') end
    else case when _first then ops.desk_morning(_at) end end
$$;

-- Brings the notices in line with what waits: opens one per new draft, closes what was decided, changed or expired.
create or replace function ops.desk_sync()
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  with w as materialized (select i.kind, i.id, i.stamp from ops.waiting_items() i)
  update ops.desk_notices n
     set closed_at = now(),
         verdict = case when exists (select 1 from w where w.kind = n.kind and w.id = n.item_id)
                        then 'changed' else ops.desk_verdict(n.kind, n.item_id) end,
         via = 'website', tidy = n.message_id is not null, code_hash = null, remind_at = null
   where n.closed_at is null
     and not exists (select 1 from w where w.kind = n.kind and w.id = n.item_id and w.stamp = n.stamp);
  insert into ops.desk_notices (kind, item_id, action, stamp, created_at, due_at)
  select w.kind, w.id, w.action, w.stamp, w.created_at, w.due_at from ops.waiting_items() w
  on conflict (kind, item_id) where closed_at is null do nothing;
  delete from ops.desk_notices n where n.closed_at < now() - interval '180 days';
end$$;

/* What the website should send now. Claims everything it returns, so two ticks never send the same message twice; a
   message that could not be sent is given back (ops_svc_desk_sent) and tried again after 5 minutes.
   Only public drafts that fit one message carry text and an approve button. The rest is a label and a link. */
create or replace function public.ops_svc_desk_turn()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _chat bigint;
  _send jsonb := '[]'::jsonb;
  _remind jsonb := '[]'::jsonb;
  _tidy jsonb;
  _week boolean := false;
  _ist timestamp := now() at time zone 'Asia/Kolkata';
  _r record;
  _code text;
  _buttons boolean;
begin
  if not pg_try_advisory_xact_lock(hashtext('ops.desk')) then
    return jsonb_build_object('chat', null);
  end if;
  perform ops.desk_sync();
  select l.chat_id into _chat from ops.desk_link l where l.chat_id is not null and ops.desk_owner(l.chat_id) is not null;
  if _chat is null then
    return jsonb_build_object('chat', null);
  end if;

  with t as (
    select n.id from ops.desk_notices n where n.tidy order by n.closed_at limit 10 for update
  ), u as (
    update ops.desk_notices n set tidy = false from t where n.id = t.id returning n.message_id, n.action, n.verdict
  )
  select coalesce(jsonb_agg(jsonb_build_object('message_id', u.message_id, 'verdict', u.verdict,
                                               'label', coalesce(p.label, 'Agent work'))), '[]'::jsonb)
    into _tidy from u left join ops.action_policy p on p.action = u.action;

  if not ops.desk_quiet() then
    for _r in
      select n.id nid, n.stamp, w.kind, w.title, w.body, w.can_reject, w.href, n.due_at,
             coalesce(p.label, 'Agent work of a new kind') as label, coalesce(p.critical, true) as critical,
             w.decidable and not w.private and coalesce(p.on_phone, false) and not coalesce(p.critical, true)
               and char_length(coalesce(w.body, '')) between 1 and 3000 as shown
        from ops.desk_notices n
        join ops.waiting_items() w on w.kind = n.kind and w.id = n.item_id and w.stamp = n.stamp
        left join ops.action_policy p on p.action = n.action
       where n.closed_at is null and n.sent_at is null
         and (n.claimed_at is null
           or n.claimed_at < now() - case when n.attempts < 5 then interval '5 minutes' else interval '1 day' end)
       order by n.due_at nulls last, n.created_at, n.id
       limit 5
    loop
      _buttons := _r.shown;
      _code := case when _buttons then ops.desk_code() end;
      update ops.desk_notices
         set claimed_at = now(), attempts = least(attempts + 1, 1000), code_hash = ops.desk_hash(_code),
             code_expires_at = case when _buttons then now() + interval '7 days' end
       where id = _r.nid;
      _send := _send || jsonb_build_object('id', _r.nid, 'label', _r.label, 'critical', _r.critical, 'due_at', _r.due_at,
        'title', case when _buttons then _r.title end, 'body', case when _buttons then _r.body end,
        'code', _code, 'can_reject', _buttons and _r.can_reject, 'href', _r.href);
    end loop;

    with d as (
      select n.id from ops.desk_notices n
       where n.closed_at is null and n.sent_at is not null and n.remind_at <= now() for update
    ), u as (
      update ops.desk_notices n
         set remind_at = ops.desk_next_reminder(
               coalesce((select p.reminders from ops.action_policy p where p.action = n.action), 'critical'), false, now(), n.due_at)
        from d where n.id = d.id returning n.action
    )
    select coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'count', x.c) order by x.label), '[]'::jsonb) into _remind
      from (select coalesce(p.label, 'Agent work of a new kind') as label, count(*) as c
              from u left join ops.action_policy p on p.action = u.action group by 1) x;

    if extract(isodow from _ist) = 7 and _ist::time >= time '18:00' then
      update ops.settings set desk_week_on = _ist::date where desk_week_on is distinct from _ist::date;
      _week := found;
    end if;
  end if;
  return jsonb_build_object('chat', _chat, 'quiet', ops.desk_quiet(), 'send', _send, 'remind', _remind, 'tidy', _tidy, 'week', _week);
end$$;

-- The result of one send. Without a notice it is about the Sunday message, which is then tried again.
create or replace function public.ops_svc_desk_sent(_notice bigint, _message bigint, _error text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if _notice is null then
    if _error is not null then
      update ops.settings set desk_week_on = null where id;
    end if;
  elsif _error is null then
    update ops.desk_notices n
       set sent_at = now(), message_id = _message, last_error = null,
           -- Decided on the website while the message was on its way: take its buttons off again.
           tidy = n.closed_at is not null,
           remind_at = case when n.closed_at is null then ops.desk_next_reminder(
             coalesce((select p.reminders from ops.action_policy p where p.action = n.action), 'critical'), true, now(), n.due_at) end
     where n.id = _notice;
  else
    update ops.desk_notices set last_error = left(_error, 300) where id = _notice;
  end if;
end$$;

/* A button press. Valid only from the linked chat, for a code that was never used, is under 7 days old and belongs to
   the draft as it still stands. The decision runs as the superadmin and is recorded as theirs. */
create or replace function public.ops_svc_desk_tap(_chat bigint, _code text, _decision text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := ops.desk_owner(_chat);
  _n ops.desk_notices;
  _p ops.action_policy;
  _claims text := current_setting('request.jwt.claims', true);
  _say text;
begin
  if _uid is null then
    return jsonb_build_object('ok', false, 'say', 'This chat is not linked.');
  end if;
  select * into _n from ops.desk_notices where code_hash = ops.desk_hash(_code) for update;
  if _n.id is null or _n.closed_at is not null then
    return jsonb_build_object('ok', false, 'say', 'Already decided, or this message is out of date.');
  end if;
  select * into _p from ops.action_policy where action = _n.action;
  if _n.code_expires_at < now() or _p.action is null or _p.critical or not _p.on_phone then
    return jsonb_build_object('ok', false, 'say', 'Open the Approvals page to decide this one.');
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  begin
    perform ops.desk_decide(_n.kind, _n.item_id, _decision, _n.stamp);
  exception
    when sqlstate '55000' or sqlstate '22023' or sqlstate '23514' or sqlstate '42501' or sqlstate 'P0002' then
      _say := sqlerrm;
  end;
  perform set_config('request.jwt.claims', coalesce(_claims, ''), true);
  if _say is not null then
    return jsonb_build_object('ok', false, 'say', left(_say, 180));
  end if;
  update ops.desk_notices
     set closed_at = now(), verdict = case _decision when 'approve' then 'yes' else 'no' end, via = 'phone',
         code_hash = null, remind_at = null
   where id = _n.id;
  return jsonb_build_object('ok', true, 'verdict', case _decision when 'approve' then 'yes' else 'no' end,
                            'label', _p.label, 'message_id', _n.message_id);
end$$;

-- "/start <code>" from a private chat: links it, once, within 15 minutes of the superadmin asking for the code.
create or replace function public.ops_svc_desk_link(_chat bigint, _code text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid;
begin
  update ops.desk_link l
     set chat_id = _chat, linked_at = now(), code_hash = null, code_expires_at = null
   where l.code_hash = ops.desk_hash(_code) and l.code_expires_at > now() and public.is_superadmin(l.user_id)
  returning l.user_id into _uid;
  if _uid is null then
    return false;
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id)
  values (_uid, 'ops.desk_linked', 'ops_desk', 'telegram');
  -- What an earlier chat was sent is sent again here.
  update ops.desk_notices set sent_at = null, message_id = null, claimed_at = null, attempts = 0, remind_at = null, code_hash = null
   where closed_at is null;
  update ops.desk_notices set tidy = false where tidy;
  return true;
end$$;

-- "/stop" from the linked chat. There is no way back from the chat: starting again needs the signed-in page.
create or replace function public.ops_svc_desk_stop(_chat bigint)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := ops.desk_owner(_chat);
begin
  if _uid is null then
    return false;
  end if;
  update ops.settings set stopped_at = now(), updated_by = _uid, updated_at = now() where stopped_at is null;
  if found then
    insert into public.audit_log (actor_id, action, entity_type, entity_id) values (_uid, 'ops.stopped', 'ops_settings', 'telegram');
  end if;
  return true;
end$$;

-- "/list" from the linked chat: how many of what wait. Null for any other chat.
create or replace function public.ops_svc_desk_list(_chat bigint)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select case when ops.desk_owner(_chat) is not null then jsonb_build_object('stopped', ops.stopped(), 'items', (
    select coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'count', x.c) order by x.label), '[]'::jsonb)
      from (select coalesce(p.label, 'Agent work of a new kind') as label, count(*) as c
              from ops.waiting_items() w left join ops.action_policy p on p.action = w.action group by 1) x)) end
$$;

-- ---------------------------------------------------------------------------
-- The signed-in pages
-- ---------------------------------------------------------------------------
create or replace function public.ops_admin_waiting()
returns table (kind text, id text, label text, title text, body text, critical boolean, decidable boolean, can_reject boolean,
               created_at timestamptz, due_at timestamptz, href text, stamp text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select w.kind, w.id, coalesce(p.label, 'Agent work of a new kind'), w.title, left(w.body, 20000), coalesce(p.critical, true),
         w.decidable, w.can_reject, w.created_at, w.due_at, w.href, w.stamp
    from ops.waiting_items() w left join ops.action_policy p on p.action = w.action
   order by coalesce(p.critical, true) desc, w.due_at nulls last, w.created_at;
end$$;

create or replace function public.ops_owner_desk_decide(_kind text, _id text, _decision text, _stamp text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform ops.desk_decide(_kind, _id, _decision, _stamp);
end$$;

create or replace function public.ops_admin_policy()
returns table (action text, label text, level text, ceiling text, critical boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select p.action, p.label, ops.policy_level(p.action), p.ceiling, p.critical from ops.action_policy p order by p.position;
end$$;

create or replace function public.ops_admin_desk()
returns table (stopped_at timestamptz, linked_at timestamptz, send_error text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select s.stopped_at,
         (select l.linked_at from ops.desk_link l where l.chat_id is not null and ops.desk_owner(l.chat_id) is not null),
         (select n.last_error from ops.desk_notices n
           where n.closed_at is null and n.sent_at is null and n.last_error is not null order by n.claimed_at desc limit 1)
    from ops.settings s;
end$$;

-- A code for "connect my phone". Asking again replaces the last one; the chat linked now stays linked until the new one is used.
create or replace function public.ops_owner_desk_code()
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _code text := ops.desk_code();
begin
  if not public.is_superadmin(_uid) then
    raise exception 'Only the superadmin can connect a phone.' using errcode = '42501';
  end if;
  insert into ops.desk_link as l (user_id, code_hash, code_expires_at)
  values (_uid, ops.desk_hash(_code), now() + interval '15 minutes')
  on conflict (id) do update
    set code_hash = excluded.code_hash, code_expires_at = excluded.code_expires_at,
        chat_id = case when l.user_id = excluded.user_id then l.chat_id end,
        linked_at = case when l.user_id = excluded.user_id then l.linked_at end,
        user_id = excluded.user_id;
  return _code;
end$$;

create or replace function public.ops_owner_desk_unlink()
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can disconnect the phone.' using errcode = '42501';
  end if;
  delete from ops.desk_link where id;
  update ops.desk_notices set code_hash = null, tidy = false where code_hash is not null or tidy;
  perform public.write_audit('ops.desk_unlinked', 'ops_desk', 'telegram', null, null, null);
end$$;

create or replace function public.ops_owner_stop(_stop boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can use the stop switch.' using errcode = '42501';
  end if;
  update ops.settings set stopped_at = case when _stop then coalesce(stopped_at, now()) end, updated_by = auth.uid(), updated_at = now()
   where id;
  perform public.write_audit(case when _stop then 'ops.stopped' else 'ops.started' end, 'ops_settings', 'website', null, null, null);
end$$;

-- The Sunday review: the last 7 days of decisions, what still waits, faults now, and 5 answers nobody checked.
create or replace function public.ops_admin_week()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'decided', (select coalesce(jsonb_agg(to_jsonb(x) order by x.label), '[]'::jsonb) from (
      select coalesce(p.label, 'Agent work of a new kind') as label,
             count(*) filter (where n.verdict = 'yes') as yes, count(*) filter (where n.verdict = 'no') as no,
             count(*) filter (where n.verdict = 'changed') as changed, count(*) filter (where n.verdict = 'expired') as expired,
             count(*) filter (where n.via = 'phone') as phone
        from ops.desk_notices n left join ops.action_policy p on p.action = n.action
       where n.closed_at > now() - interval '7 days' and n.verdict <> 'gone' group by 1) x),
    'median_hours', (select round((extract(epoch from percentile_cont(0.5) within group (order by n.closed_at - n.created_at)) / 3600)::numeric, 1)
                       from ops.desk_notices n where n.closed_at > now() - interval '7 days' and n.verdict in ('yes', 'no')),
    'waiting', (select count(*) from ops.waiting_items()),
    'next_plan', (select jsonb_build_object('week_start', p.week_start, 'status', p.status) from ops.plans p
                   where p.week_start > (now() at time zone 'Asia/Kolkata')::date order by p.week_start limit 1),
    'faults', (select coalesce(jsonb_agg(jsonb_build_object('label', e.label, 'detail', e.detail)), '[]'::jsonb) from ops.health_eval() e where not e.ok),
    'samples', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from (
      select q.id, q.question, q.answer, c.title as course, q.answered_at
        from learn.questions q join public.courses c on c.id = q.course_id
       where q.answered_by = 'tutor' and q.answered_at > now() - interval '7 days'
       -- The same 5 all day, different ones next week.
       order by md5(q.id::text || (now() at time zone 'Asia/Kolkata')::date::text) limit 5) s));
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
revoke all on ops.action_policy, ops.desk_link, ops.desk_notices from public, anon, authenticated, service_role;
revoke execute on all functions in schema ops from public, anon, authenticated;
revoke execute on function
  public.ops_svc_desk_turn(), public.ops_svc_desk_sent(bigint, bigint, text), public.ops_svc_desk_tap(bigint, text, text),
  public.ops_svc_desk_link(bigint, text), public.ops_svc_desk_stop(bigint), public.ops_svc_desk_list(bigint)
  from public, anon, authenticated;
grant execute on function
  public.ops_svc_desk_turn(), public.ops_svc_desk_sent(bigint, bigint, text), public.ops_svc_desk_tap(bigint, text, text),
  public.ops_svc_desk_link(bigint, text), public.ops_svc_desk_stop(bigint), public.ops_svc_desk_list(bigint)
  to service_role;
revoke execute on function
  public.ops_admin_waiting(), public.ops_owner_desk_decide(text, text, text, text), public.ops_admin_policy(), public.ops_admin_desk(),
  public.ops_owner_desk_code(), public.ops_owner_desk_unlink(), public.ops_owner_stop(boolean), public.ops_admin_week()
  from public, anon;
grant execute on function
  public.ops_admin_waiting(), public.ops_owner_desk_decide(text, text, text, text), public.ops_admin_policy(), public.ops_admin_desk(),
  public.ops_owner_desk_code(), public.ops_owner_desk_unlink(), public.ops_owner_stop(boolean), public.ops_admin_week()
  to authenticated;
