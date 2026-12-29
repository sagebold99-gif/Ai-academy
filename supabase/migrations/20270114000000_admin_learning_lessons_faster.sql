-- =============================================================================
-- Admin > Learning: a lighter lesson list.
--
-- The 3-day live test (Dec 28, 10:02 PM IST) saw Admin > Learning fail when one of its requests hit the 8-second
-- limit. learn_admin_lessons ran two small queries per lesson and read every lesson's full text to learn whether it
-- had any. This version counts quiz questions and open drafts once for all lessons, and checks the text's stored
-- size instead of reading it: 558 lessons went from 0.41 s to 0.08 s on the live data. Same columns, same order,
-- same rule (admins only). Changes nothing else. Safe to run twice.
-- =============================================================================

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
    with q as (
      select qq.lesson_id, count(*)::int as n from public.quiz_questions qq group by qq.lesson_id
    ), d as (
      select distinct on (dr.lesson_id) dr.lesson_id, dr.status
        from learn.drafts dr
       where dr.status in ('queued', 'writing', 'review')
       order by dr.lesson_id
    )
    select c.id, c.title, c.status::text, m.title, l.id, l.title, l.kind::text,
           coalesce(octet_length(lc.body_md) > 0, false),
           coalesce(q.n, 0),
           d.status
      from public.courses c
      join public.course_modules m on m.course_id = c.id
      join public.lessons l on l.module_id = m.id
      left join public.lesson_content lc on lc.lesson_id = l.id
      left join q on q.lesson_id = l.id
      left join d on d.lesson_id = l.id
     where c.status <> 'archived'
     order by c.title, m.position, l.position;
end$$;
