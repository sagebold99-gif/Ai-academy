-- =============================================================================
-- Files for instructors: Word in live classes, and files in a lesson's resources (docs/live-class-toolkit.md).
--
-- * The "live-class-files" bucket also takes Word documents (.docx).
-- * A private bucket "lesson-files" holds files an instructor adds to a lesson's resources, at <lesson_id>/<file>,
--   25 MB each. The course's editors upload and delete them. A learner reads a file only while they may open the
--   lesson (can_access_lesson) and the lesson's saved resources list it as /api/lesson-files/<lesson_id>/<file>.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Buckets
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
select b, b, false, 26214400, array[
  'application/pdf', 'application/x-ipynb+json', 'application/json', 'text/x-python', 'text/plain', 'text/markdown',
  'text/csv', 'image/png', 'image/jpeg', 'image/webp',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
from unnest(array['live-class-files', 'lesson-files']) b
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- 2. Who may add, delete and read a lesson's files
-- ---------------------------------------------------------------------------
-- The lesson a stored name belongs to; null when the name isn't <lesson_id>/<file>.
create or replace function public.lesson_file_lesson(_name text)
returns uuid language plpgsql immutable set search_path = '' as $$
declare _parts text[] := string_to_array(_name, '/');
begin
  if array_length(_parts, 1) <> 2 or _name like '%..%' or coalesce(_parts[2], '') = '' then return null; end if;
  return _parts[1]::uuid;
exception when others then return null;
end$$;

create or replace function public.can_manage_lesson_file(_name text, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.can_edit_lesson(public.lesson_file_lesson(_name), _uid), false);
$$;

create or replace function public.can_read_lesson_file(_name text, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_manage_lesson_file(_name, _uid)
      or exists (select 1 from public.lesson_content c
                 where c.lesson_id = public.lesson_file_lesson(_name)
                   and c.resources @> jsonb_build_array(jsonb_build_object('url', '/api/lesson-files/' || _name))
                   and public.can_access_lesson(c.lesson_id, _uid));
$$;

drop policy if exists lesson_files_read on storage.objects;
create policy lesson_files_read on storage.objects for select to authenticated
  using (bucket_id = 'lesson-files' and public.can_read_lesson_file(name));
drop policy if exists lesson_files_insert on storage.objects;
create policy lesson_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'lesson-files' and public.can_manage_lesson_file(name));
drop policy if exists lesson_files_delete on storage.objects;
create policy lesson_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'lesson-files' and public.can_manage_lesson_file(name));

-- ---------------------------------------------------------------------------
-- 3. Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  public.lesson_file_lesson(text), public.can_manage_lesson_file(text, uuid), public.can_read_lesson_file(text, uuid)
  from public, anon;
grant execute on function
  public.lesson_file_lesson(text), public.can_manage_lesson_file(text, uuid), public.can_read_lesson_file(text, uuid)
  to authenticated;

commit;
