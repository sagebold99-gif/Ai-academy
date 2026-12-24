-- Bug B33 (functional test round 2): the tutor's "your answer is ready" email went out even when the instant tutor had
-- just shown the answer on screen. An answer the tutor gave within two minutes of the instant claim was shown to the
-- learner as they waited, so it gets no email. Answers that come later (a person's, or the worker's after a failed
-- instant try) still send the email.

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
  if exists (select 1 from learn.questions q
              where q.id = _id and q.answered_by = 'tutor' and q.instant_at is not null
                and q.answered_at is not null and q.answered_at < q.instant_at + interval '2 minutes') then
    return;  -- shown on screen already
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

revoke execute on function learn.notify_answered(uuid) from public, anon, authenticated;
