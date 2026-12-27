-- Which lessons of a published course carry a video (our own or a YouTube one) on top of their text,
-- so the course page can say "Video + reading" even for lessons the visitor can't open yet.
-- Returns lesson ids only: never the video address, which stays behind can_access_lesson().
create or replace function public.course_video_lessons(_course_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path to ''
as $$
  select l.id
  from public.lessons l
  join public.courses c on c.id = l.course_id
  join public.lesson_content lc on lc.lesson_id = l.id
  where l.course_id = _course_id
    and c.status = 'published'
    and coalesce(lc.video_ref, '') <> '';
$$;

revoke all on function public.course_video_lessons(uuid) from public;
grant execute on function public.course_video_lessons(uuid) to anon, authenticated;
