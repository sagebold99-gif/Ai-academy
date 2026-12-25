-- =============================================================================
-- Career page phase 1: a short soft-skills practice check with private results (docs/career-skills.md).
--
-- * career_skills: the skills, each pointing at the lesson that starts its module in a free course.
-- * career_situations: the questions WITH their answer key. No API role can read this table; the key reaches a
--   learner only for a check they have submitted. The repo is public, so the questions are loaded by hand.
-- * skill_checks / skill_check_answers: one learner's checks. Only the learner can read them, through the functions
--   below. There is no staff policy on purpose. Staff see totals, and only for groups of 10 or more people.
-- * The check opens when every active skill has a published course and 4 active situations. Staff can try it before.
-- * Results are deleted on request, with the account, and 12 months after the check.
-- =============================================================================

begin;

create table if not exists public.career_skills (
  slug        text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title       text not null check (char_length(title) between 3 and 80),
  summary     text not null check (char_length(summary) between 10 and 300),
  position    int not null default 0,
  course_id   uuid references public.courses(id) on delete set null,
  lesson_id   uuid references public.lessons(id) on delete set null,
  is_active   boolean not null default true
);
create index if not exists career_skills_course_idx on public.career_skills (course_id);
create index if not exists career_skills_lesson_idx on public.career_skills (lesson_id);

create table if not exists public.career_situations (
  id          uuid primary key,
  skill_slug  text not null references public.career_skills(slug) on delete cascade,
  position    int not null default 0,
  body        text not null check (char_length(body) between 20 and 800),
  options     jsonb not null,
  best_id     text not null,
  worst_id    text not null,
  best_why    text not null check (char_length(best_why) between 10 and 600),
  worst_why   text not null check (char_length(worst_why) between 10 and 600),
  is_active   boolean not null default true,
  constraint career_situations_options check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  constraint career_situations_key check (
    best_id <> worst_id
    and options @> jsonb_build_array(jsonb_build_object('id', best_id))
    and options @> jsonb_build_array(jsonb_build_object('id', worst_id)))
);
create index if not exists career_situations_skill_idx on public.career_situations (skill_slug, position);

create table if not exists public.skill_checks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  situation_ids uuid[] not null,
  consented_at  timestamptz not null default now(),
  started_at    timestamptz not null default now(),
  submitted_at  timestamptz
);
create unique index if not exists skill_checks_one_open_idx on public.skill_checks (user_id) where submitted_at is null;
create index if not exists skill_checks_user_idx on public.skill_checks (user_id, submitted_at desc);
create index if not exists skill_checks_started_idx on public.skill_checks (started_at);

create table if not exists public.skill_check_answers (
  check_id      uuid not null references public.skill_checks(id) on delete cascade,
  situation_id  uuid not null references public.career_situations(id) on delete cascade,
  best_id       text not null,
  worst_id      text not null,
  points        int not null check (points between 0 and 2),
  primary key (check_id, situation_id)
);
create index if not exists skill_check_answers_situation_idx on public.skill_check_answers (situation_id);

-- Closed to the API: everything goes through the functions below. RLS on with no policy refuses any later grant too.
alter table public.career_skills        enable row level security;
alter table public.career_situations    enable row level security;
alter table public.skill_checks         enable row level security;
alter table public.skill_check_answers  enable row level security;
revoke all on public.career_skills, public.career_situations, public.skill_checks, public.skill_check_answers
  from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Is the check ready for this person?
-- ---------------------------------------------------------------------------
create or replace function public.skill_check_is_open(_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.career_skills s where s.is_active)
     and not exists (
       select 1 from public.career_skills s left join public.courses c on c.id = s.course_id
        where s.is_active
          and ((select count(*) from public.career_situations q where q.skill_slug = s.slug and q.is_active) <> 4
               or c.id is null or s.lesson_id is null
               or (c.status <> 'published' and not public.is_staff(_uid))));
$$;

create or replace function public.require_skill_check_user()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null or not exists (select 1 from public.profiles p where p.id = _uid and not p.is_suspended) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return _uid;
end$$;

-- What the public career page shows. Never the questions.
create or replace function public.career_skills_public()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'open', public.skill_check_is_open(auth.uid()),
    'skills', coalesce((
      select jsonb_agg(jsonb_build_object('slug', s.slug, 'title', s.title, 'summary', s.summary,
                                          'course_slug', c.slug, 'lesson_slug', l.slug) order by s.position, s.slug)
        from public.career_skills s join public.courses c on c.id = s.course_id join public.lessons l on l.id = s.lesson_id
       where s.is_active and (c.status = 'published' or public.is_staff(auth.uid()))), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Take the check
-- ---------------------------------------------------------------------------
-- Starts a check, or returns the open one. Consent and the adults-only confirmation are required each time one starts.
create or replace function public.skill_check_start(_consent boolean, _adult boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.require_skill_check_user(); _id uuid; _ids uuid[];
begin
  if not public.skill_check_is_open(_uid) then raise exception 'the skill check isn''t open yet' using errcode = '22023'; end if;
  if _adult is not true then raise exception 'please confirm that you are 18 or over' using errcode = '22023'; end if;
  if _consent is not true then raise exception 'please agree to how your answers are used' using errcode = '22023'; end if;
  select array_agg(q.id order by s.position, s.slug, q.position, q.id) into _ids
    from public.career_situations q join public.career_skills s on s.slug = q.skill_slug
   where q.is_active and s.is_active;
  insert into public.skill_checks (user_id, situation_ids) values (_uid, _ids)
    on conflict (user_id) where submitted_at is null do nothing;
  select c.id into _id from public.skill_checks c where c.user_id = _uid and c.submitted_at is null;
  return _id;
end$$;

-- The open check's questions, without the key.
create or replace function public.skill_check_open()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := public.require_skill_check_user(); _c public.skill_checks;
begin
  select * into _c from public.skill_checks c where c.user_id = _uid and c.submitted_at is null;
  if _c.id is null then return null; end if;
  return jsonb_build_object('id', _c.id, 'situations', (
    select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'options',
             (select jsonb_agg(jsonb_build_object('id', o->>'id', 'text', o->>'text') order by n)
                from jsonb_array_elements(q.options) with ordinality as t(o, n))) order by x.n)
      from unnest(_c.situation_ids) with ordinality as x(id, n) join public.career_situations q on q.id = x.id));
end$$;

-- _answers: [{"id": situation, "best": option, "worst": option}, ...], one for every question. Sending it twice is harmless.
create or replace function public.skill_check_submit(_check_id uuid, _answers jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.require_skill_check_user(); _c public.skill_checks; _want int; _n int;
begin
  select * into _c from public.skill_checks c where c.id = _check_id and c.user_id = _uid for update;
  if _c.id is null then raise exception 'check not found' using errcode = 'P0002'; end if;
  if _c.submitted_at is not null then return; end if;
  if _answers is null or jsonb_typeof(_answers) <> 'array' or jsonb_array_length(_answers) > 100 then
    raise exception 'answer every question' using errcode = '22023';
  end if;
  select count(*) into _want from public.career_situations q where q.id = any (_c.situation_ids);
  insert into public.skill_check_answers (check_id, situation_id, best_id, worst_id, points)
  select distinct on (q.id) _c.id, q.id, a->>'best', a->>'worst',
         ((a->>'best') = q.best_id)::int + ((a->>'worst') = q.worst_id)::int
    from jsonb_array_elements(_answers) a join public.career_situations q on q.id::text = a->>'id'
   where q.id = any (_c.situation_ids)
     and a->>'best' <> a->>'worst'
     and q.options @> jsonb_build_array(jsonb_build_object('id', a->>'best'))
     and q.options @> jsonb_build_array(jsonb_build_object('id', a->>'worst'));
  get diagnostics _n = row_count;
  if _want = 0 or _n <> _want then
    raise exception 'pick a best and a different worst reply for every question' using errcode = '22023';
  end if;
  update public.skill_checks set submitted_at = now() where id = _c.id;
end$$;

-- ---------------------------------------------------------------------------
-- Results: the learner's own latest check, skills in practice order (fewest points first)
-- ---------------------------------------------------------------------------
create or replace function public.skill_check_result()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := public.require_skill_check_user(); _c public.skill_checks;
begin
  select * into _c from public.skill_checks c
   where c.user_id = _uid and c.submitted_at is not null and c.submitted_at > now() - interval '12 months'
   order by c.submitted_at desc limit 1;
  if _c.id is null then return null; end if;
  return jsonb_build_object('submitted_at', _c.submitted_at, 'skills', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'slug', r.slug, 'title', r.title, 'summary', r.summary, 'points', r.points, 'max', r.max,
             'course_slug', r.course_slug, 'lesson_slug', r.lesson_slug, 'answers', r.answers)
             order by r.points::numeric / r.max, r.position, r.slug), '[]'::jsonb)
      from (
        select s.slug, s.title, s.summary, s.position, sum(a.points)::int as points, (count(*) * 2)::int as max,
               c.slug as course_slug, l.slug as lesson_slug,
               jsonb_agg(jsonb_build_object('body', q.body, 'options', q.options, 'picked_best', a.best_id,
                 'picked_worst', a.worst_id, 'best', q.best_id, 'worst', q.worst_id,
                 'best_why', q.best_why, 'worst_why', q.worst_why) order by q.position, q.id) as answers
          from public.skill_check_answers a
          join public.career_situations q on q.id = a.situation_id
          join public.career_skills s on s.slug = q.skill_slug
          left join public.courses c on c.id = s.course_id
          left join public.lessons l on l.id = s.lesson_id
         where a.check_id = _c.id
         group by s.slug, c.slug, l.slug) r));
end$$;

-- Deletes every check of the caller, finished or not.
create or replace function public.skill_check_delete_mine()
returns void language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.require_skill_check_user();
begin
  delete from public.skill_checks where user_id = _uid;
end$$;

-- Runs with the operations clock: results after 12 months, unfinished checks after 30 days.
create or replace function public.skill_check_purge()
returns int language plpgsql security definer set search_path = '' as $$
declare _n int;
begin
  delete from public.skill_checks c
   where c.started_at < now() - interval '30 days'
     and (c.submitted_at is null or c.submitted_at < now() - interval '12 months');
  get diagnostics _n = row_count;
  return _n;
end$$;

-- Totals for admins. A skill shows nothing until 10 different people have finished a check; each counts once.
create or replace function public.skill_check_totals()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _people int;
begin
  if not coalesce(public.has_role('admin', auth.uid()), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select count(distinct c.user_id) into _people from public.skill_checks c where c.submitted_at is not null;
  if _people < 10 then return jsonb_build_object('enough', false, 'skills', '[]'::jsonb); end if;
  return jsonb_build_object('enough', true, 'skills', (
    with latest as (
      select distinct on (c.user_id) c.id from public.skill_checks c where c.submitted_at is not null
       order by c.user_id, c.submitted_at desc),
    per as (
      select q.skill_slug, a.check_id, sum(a.points) as points from public.skill_check_answers a
        join latest l on l.id = a.check_id join public.career_situations q on q.id = a.situation_id group by 1, 2)
    select coalesce(jsonb_agg(jsonb_build_object('title', s.title, 'people', p.people, 'average', p.average) order by s.position), '[]'::jsonb)
      from (select skill_slug, count(*)::int as people, round(avg(points), 1) as average from per group by 1 having count(*) >= 10) p
      join public.career_skills s on s.slug = p.skill_slug));
end$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function
  public.skill_check_is_open(uuid), public.require_skill_check_user(), public.career_skills_public(),
  public.skill_check_start(boolean, boolean), public.skill_check_open(), public.skill_check_submit(uuid, jsonb),
  public.skill_check_result(), public.skill_check_delete_mine(), public.skill_check_purge(), public.skill_check_totals()
  from public, anon, authenticated;
grant execute on function public.career_skills_public() to anon, authenticated;
grant execute on function
  public.skill_check_start(boolean, boolean), public.skill_check_open(), public.skill_check_submit(uuid, jsonb),
  public.skill_check_result(), public.skill_check_delete_mine(), public.skill_check_totals()
  to authenticated;
grant execute on function public.skill_check_purge() to service_role;

commit;
