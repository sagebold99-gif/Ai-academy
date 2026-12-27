-- =============================================================================
-- Share links for tutor answers (docs/ux-polish.md, item 4).
--
-- A learner can share one of their own answered tutor questions with a link that is hard to guess
-- (/share/answer/<64 hex characters>). The link shows a copy of the question and the answer as they were when it
-- was shared, with the course and lesson names and a link to the course. Nothing else: not who asked, not their
-- other questions, not the lesson text.
--
-- * public.shared_answers holds the copy. RLS is on: the owner can read their own rows and stop sharing
--   (set revoked_at); nobody else can read the table through the API.
-- * Links are made only by public.learn_share_answer, which copies the text from the learner's own answered
--   question. There is no insert grant, so nobody can make a "shared answer" with words the tutor never wrote.
-- * public.shared_answer_by_token is the only way to read a shared answer, for anyone with the link, while it is not
--   revoked and the course is published.
-- * Rows go with the account (on delete cascade). Idempotent: safe to re-run.
-- =============================================================================

begin;

create table if not exists public.shared_answers (
  token        text primary key check (token ~ '^[0-9a-f]{64}$'),
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  question_id  uuid references learn.questions(id) on delete set null,
  course_id    uuid not null references public.courses(id) on delete cascade,
  lesson_id    uuid references public.lessons(id) on delete set null,
  question     text not null check (char_length(question) between 5 and 1000),
  answer       text not null check (char_length(answer) between 1 and 4000),
  answered_by  text not null check (answered_by in ('tutor', 'staff')),
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz
);
create index if not exists shared_answers_owner_idx on public.shared_answers (owner_id, created_at desc);
create index if not exists shared_answers_course_idx on public.shared_answers (course_id);
create index if not exists shared_answers_lesson_idx on public.shared_answers (lesson_id);
-- One live link per question: sharing the same answer again gives back the same link.
create unique index if not exists shared_answers_one_live_idx on public.shared_answers (question_id)
  where revoked_at is null and question_id is not null;

alter table public.shared_answers enable row level security;

drop policy if exists shared_answers_owner_select on public.shared_answers;
create policy shared_answers_owner_select on public.shared_answers
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists shared_answers_owner_revoke on public.shared_answers;
create policy shared_answers_owner_revoke on public.shared_answers
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.shared_answers from public, anon, authenticated;
grant select on public.shared_answers to authenticated;
grant update (revoked_at) on public.shared_answers to authenticated;

-- ---------------------------------------------------------------------------
-- Make (or give back) the link for one of the caller's own answered questions.
-- ---------------------------------------------------------------------------
create or replace function public.learn_share_answer(_question uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid   uuid := auth.uid();
  _q     learn.questions%rowtype;
  _token text;
begin
  if _uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into _q from learn.questions q
   where q.id = _question and q.user_id = _uid and q.status = 'answered' and q.answer is not null;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;

  select s.token into _token from public.shared_answers s
   where s.question_id = _q.id and s.owner_id = _uid and s.revoked_at is null;
  if _token is not null then
    return _token;
  end if;

  -- 64 hex characters from two random UUIDs: 244 random bits.
  _token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.shared_answers (token, owner_id, question_id, course_id, lesson_id, question, answer, answered_by)
  values (_token, _uid, _q.id, _q.course_id, _q.lesson_id, _q.question, _q.answer, coalesce(_q.answered_by, 'tutor'));
  return _token;
end$$;

-- ---------------------------------------------------------------------------
-- Stop sharing. True when a live link of the caller's was turned off.
-- ---------------------------------------------------------------------------
create or replace function public.learn_revoke_shared_answer(_token text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  update public.shared_answers s set revoked_at = now()
   where s.token = _token and s.owner_id = auth.uid() and s.revoked_at is null;
  return found;
end$$;

-- ---------------------------------------------------------------------------
-- The public page's read: the shared copy and the course and lesson names, nothing about the owner.
-- ---------------------------------------------------------------------------
create or replace function public.shared_answer_by_token(_token text)
returns table (question text, answer text, answered_by text, course_title text, course_slug text,
               lesson_title text, lesson_slug text, shared_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select s.question, s.answer, s.answered_by, c.title, c.slug, l.title, l.slug, s.created_at
    from public.shared_answers s
    join public.courses c on c.id = s.course_id and c.status = 'published'
    left join public.lessons l on l.id = s.lesson_id
   where _token ~ '^[0-9a-f]{64}$' and s.token = _token and s.revoked_at is null;
$$;

revoke execute on function public.learn_share_answer(uuid), public.learn_revoke_shared_answer(text),
  public.shared_answer_by_token(text) from public, anon;
grant execute on function public.learn_share_answer(uuid), public.learn_revoke_shared_answer(text) to authenticated;
grant execute on function public.shared_answer_by_token(text) to anon, authenticated;

commit;
