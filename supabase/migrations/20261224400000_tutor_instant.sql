-- Instant tutor (Rishi, 2026-12-22, "Instant tutor"; docs/automation/instant-tutor.md).
-- The website answers a learner's question right after they ask, through the LLM hub's private route, instead of
-- waiting for the hourly worker. It uses the same queue, the same save (review unless auto-answer is on and the
-- answer is confident) and the same retries: anything that fails goes back to the queue for the worker.
-- Only the website's server (service_role) can call these three functions. Each learner gets at most _daily instant
-- answers a day (the website asks for 3); the rest wait for the worker as before.

alter table learn.questions add column if not exists instant_at timestamptz;

create or replace function public.learn_instant_claim(_id uuid, _daily integer default 3)
returns table (id uuid, question text, course_title text, lesson_title text, context jsonb)
language plpgsql security definer
set search_path = ''
as $$
declare
  _uid uuid;
begin
  if not coalesce((select s.tutor_enabled from learn.settings s), false) then
    return;
  end if;
  -- Only a question nobody has tried yet, and only if the worker isn't holding it.
  select q.user_id into _uid from learn.questions q
   where q.id = _id and q.status = 'queued' and q.attempts = 0
   for update skip locked;
  if _uid is null then
    return;
  end if;
  if (select count(*) from learn.questions q
       where q.user_id = _uid and q.instant_at > now() - interval '24 hours')
     >= greatest(0, least(coalesce(_daily, 3), 10)) then
    return;
  end if;
  update learn.questions q
     set status = 'thinking', thinking_started_at = now(), attempts = q.attempts + 1, instant_at = now(), updated_at = now()
   where q.id = _id;
  return query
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
             ) x), '[]'::jsonb)
    from learn.questions u
    join public.courses c on c.id = u.course_id
    left join public.lessons l on l.id = u.lesson_id
   where u.id = _id;
end$$;

-- Saves the answer exactly as the worker does (learn.question_save), for a question the website claimed.
create or replace function public.learn_instant_save(_id uuid, _answer text, _confident boolean, _sources uuid[])
returns text
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from learn.questions q where q.id = _id and q.instant_at is not null and q.status = 'thinking') then
    return null;
  end if;
  return learn.question_save(_id, _answer, _confident, _sources);
end$$;

-- Puts a failed instant answer back in the queue for the worker (learn.question_failed).
create or replace function public.learn_instant_failed(_id uuid, _error text)
returns text
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from learn.questions q where q.id = _id and q.instant_at is not null and q.status = 'thinking') then
    return null;
  end if;
  return learn.question_failed(_id, _error);
end$$;

revoke execute on function
  public.learn_instant_claim(uuid, integer),
  public.learn_instant_save(uuid, text, boolean, uuid[]),
  public.learn_instant_failed(uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.learn_instant_claim(uuid, integer),
  public.learn_instant_save(uuid, text, boolean, uuid[]),
  public.learn_instant_failed(uuid, text)
  to service_role;
