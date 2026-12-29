-- =============================================================================
-- Ojas's lesson test finds the lesson when a help request names it in words (Rishi, 2026-12-29: "Add the agent fix").
--
-- A request that Ada passed on names a lesson the way she writes it, "Intro to LLM Engineering, lesson 3", with no
-- /learn/ link, so the test found nothing and the request went straight to the superadmin. ops.task_source now also
-- reads a course title and a lesson number (counted across the course, as the lesson page shows it), still only for a
-- lesson the person can open, and returns the links under the lesson's Watch section so their videos can be tested too.
--
-- Needs 20270113000000_hand_overs.sql first: this replaces its ops.task_source, unchanged but for the fault.check part.
-- Switches nothing on and sends nothing. Safe to run twice.
-- =============================================================================

create or replace function ops.task_source(_task bigint)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _d public.course_threads;
  _k ops.tickets;
  _path text[];
  _text text;
  _num int;
  _course uuid;
  _lesson uuid;
begin
  select * into _t from ops.tasks where id = _task;
  if _t.type in ('assessment.check', 'notes.check') then
    -- What the draft was written from.
    return (select p.input from ops.tasks p where p.id = _t.parent_id);
  elsif _t.type in ('discussion.answer', 'discussion.check') then
    select * into _d from public.course_threads where id = (_t.input ->> 'thread_id')::uuid;
    if _d.id is null then
      return null;
    end if;
    return jsonb_build_object('question', jsonb_build_object('title', _d.title, 'body', _d.body),
      'open', _d.status = 'open' and not _d.hidden
              and not exists (select 1 from public.course_replies r where r.thread_id = _d.id and (r.by_staff or r.by_agent is not null)),
      'lessons', ops.lessons_about(_d.course_id, _d.title || ' ' || _d.body));
  elsif _t.type = 'fault.check' then
    select * into _k from ops.tickets where id = (_t.input ->> 'ticket_id')::uuid;
    _text := coalesce(_k.subject, '') || E'\n' || coalesce(_k.body, '');
    _path := regexp_match(_text, '/learn/([a-z0-9]+(?:-[a-z0-9]+)*)/([a-z0-9]+(?:-[a-z0-9]+)*)');
    if _path is not null then
      select l.id into _lesson from public.lessons l join public.courses c on c.id = l.course_id
       where c.slug = _path[1] and l.slug = _path[2];
    else
      -- Named in words, as Ada writes it: "Intro to LLM Engineering, lesson 3". The number counts across the course,
      -- as the lesson page shows it ("Lesson 3 of 38"). The course is the one whose title the request names (the longest
      -- match), or the person's only course when it names none. The access rule below still decides.
      _num := (regexp_match(_text, '\mlesson\s+(\d{1,3})\M', 'i'))[1]::int;
      if _num is not null and _num > 0 then
        select c.id into _course
          from public.courses c
         where c.status <> 'archived' and position(lower(c.title) in lower(_text)) > 0
         order by char_length(c.title) desc
         limit 1;
        if _course is null and (select count(*) from public.enrollments e where e.user_id = _k.user_id) = 1 then
          select e.course_id into _course from public.enrollments e where e.user_id = _k.user_id;
        end if;
        if _course is not null then
          select l.id into _lesson
            from public.lessons l join public.course_modules m on m.id = l.module_id
           where l.course_id = _course
           order by m.position, l.position
           offset _num - 1 limit 1;
        end if;
      end if;
    end if;
    -- Only a lesson the person themselves can open. "resources" carries the links shown under Watch, so the test can
    -- check those videos too.
    return (select jsonb_build_object('title', l.title, 'course', c.title, 'path', '/learn/' || c.slug || '/' || l.slug,
                                      'video_provider', nullif(lc.video_provider, ''), 'video_ref', nullif(lc.video_ref, ''),
                                      'resources', coalesce((select jsonb_agg(r ->> 'url') from jsonb_array_elements(
                                        case when jsonb_typeof(lc.resources) = 'array' then lc.resources else '[]'::jsonb end) r
                                        where jsonb_typeof(r) = 'object' and (r ->> 'url') like 'https://%'), '[]'::jsonb))
              from public.lessons l join public.courses c on c.id = l.course_id left join public.lesson_content lc on lc.lesson_id = l.id
             where _lesson is not null and l.id = _lesson and public.can_access_lesson(l.id, _k.user_id));
  end if;
  return null;
end$$;

revoke execute on function ops.task_source(bigint) from public, anon, authenticated;
