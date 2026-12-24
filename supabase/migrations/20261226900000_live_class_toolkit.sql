-- =============================================================================
-- Live class toolkit: everything an instructor needs to teach one live class.
--
-- * live_sessions gets a topic (public, like the title), speaker notes (course editors only), class notes for
--   learners and starter code for the in-browser Python runner. Notes and code are not granted to the API roles;
--   live_class_room() returns them to the right people.
-- * live_session_materials: the class's deck, notebooks, notes and links. Each is a https link (Google Slides,
--   Colab, GitHub, Drive, ...) or a file in the private "live-class-files" bucket. "instructor" items are for course
--   editors only; "learners" items also go to learners who may join the class (enrolled in the published course,
--   and on the live cohort tier when the class is cohort only).
-- * Files live at <course_id>/<session_id>/<file>. Course editors upload and delete them; a learner can read a file
--   only through a learner-visible material row that points at it.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Per-class topic, notes and starter code
-- ---------------------------------------------------------------------------
alter table public.live_sessions add column if not exists topic text check (char_length(topic) <= 200);
alter table public.live_sessions add column if not exists speaker_notes_md text check (char_length(speaker_notes_md) <= 50000);
alter table public.live_sessions add column if not exists learner_notes_md text check (char_length(learner_notes_md) <= 50000);
alter table public.live_sessions add column if not exists starter_code text check (char_length(starter_code) <= 20000);

grant select (topic) on public.live_sessions to anon, authenticated;
grant insert (topic, speaker_notes_md, learner_notes_md, starter_code),
      update (topic, speaker_notes_md, learner_notes_md, starter_code)
  on public.live_sessions to authenticated;

-- Who may open a class's room: its course editors, and learners who may join it.
create or replace function public.can_view_live_class(_session_id uuid, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.live_sessions s join public.courses c on c.id = s.course_id
    where s.id = _session_id
      and (public.can_edit_course(s.course_id, _uid)
           or (c.status = 'published' and public.is_enrolled(s.course_id, _uid)
               and (s.audience = 'all'
                    or exists (select 1 from public.enrollments e
                               where e.user_id = _uid and e.course_id = s.course_id and e.tier = 'cohort')))));
$$;

-- ---------------------------------------------------------------------------
-- 2. Materials
-- ---------------------------------------------------------------------------
create table if not exists public.live_session_materials (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references public.live_sessions(id) on delete cascade,
  course_id     uuid not null references public.courses(id) on delete cascade,
  kind          text not null check (kind in ('deck', 'notebook', 'notes', 'link')),
  title         text not null check (char_length(title) between 2 and 160),
  url           text check (url ~ '^https://[^[:space:]]+$' and char_length(url) <= 1000),
  storage_path  text check (char_length(storage_path) <= 500),
  file_name     text check (char_length(file_name) <= 200),
  mime_type     text check (char_length(mime_type) <= 120),
  size_bytes    int check (size_bytes between 0 and 26214400),
  audience      text not null default 'learners' check (audience in ('learners', 'instructor')),
  position      int not null default 0,
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint live_session_materials_one_source check ((url is null) <> (storage_path is null))
);
create index if not exists live_session_materials_session_idx on public.live_session_materials (session_id, position);
create index if not exists live_session_materials_course_idx on public.live_session_materials (course_id);
create index if not exists live_session_materials_created_by_idx on public.live_session_materials (created_by);
create unique index if not exists live_session_materials_path_key on public.live_session_materials (storage_path)
  where storage_path is not null;

-- The course always comes from the class, files must sit in the class's own folder, new items go last.
create or replace function public.live_session_materials_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select s.course_id into new.course_id from public.live_sessions s where s.id = new.session_id;
  if new.course_id is null then raise exception 'session not found' using errcode = 'P0002'; end if;
  if new.storage_path is not null
     and (new.storage_path not like new.course_id::text || '/' || new.session_id::text || '/%'
          or new.storage_path like '%..%') then
    raise exception 'file must be in this class''s folder' using errcode = '22023';
  end if;
  new.position := coalesce((select max(m.position) + 1 from public.live_session_materials m
                            where m.session_id = new.session_id), 0);
  if auth.uid() is not null then new.created_by := auth.uid(); end if;
  return new;
end$$;
drop trigger if exists live_session_materials_before_insert on public.live_session_materials;
create trigger live_session_materials_before_insert before insert on public.live_session_materials
  for each row execute function public.live_session_materials_before_insert();

alter table public.live_session_materials enable row level security;
drop policy if exists live_session_materials_read on public.live_session_materials;
create policy live_session_materials_read on public.live_session_materials for select to authenticated
  using (public.can_edit_course(course_id) or (audience = 'learners' and public.can_view_live_class(session_id)));
drop policy if exists live_session_materials_insert on public.live_session_materials;
create policy live_session_materials_insert on public.live_session_materials for insert to authenticated
  with check (public.can_edit_course(course_id));
drop policy if exists live_session_materials_update on public.live_session_materials;
create policy live_session_materials_update on public.live_session_materials for update to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
drop policy if exists live_session_materials_delete on public.live_session_materials;
create policy live_session_materials_delete on public.live_session_materials for delete to authenticated
  using (public.can_edit_course(course_id));

revoke all on public.live_session_materials from anon, authenticated;
grant select, delete on public.live_session_materials to authenticated;
grant insert (session_id, kind, title, url, storage_path, file_name, mime_type, size_bytes, audience),
      update (title, audience, position)
  on public.live_session_materials to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The class room in one call
-- ---------------------------------------------------------------------------
create or replace function public.live_class_room(_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _s public.live_sessions; _editor boolean;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _s from public.live_sessions where id = _session_id;
  if _s.id is null then raise exception 'session not found' using errcode = 'P0002'; end if;
  if not public.can_view_live_class(_session_id, _uid) then
    raise exception 'enroll to open this class' using errcode = '42501';
  end if;
  _editor := public.can_edit_course(_s.course_id, _uid);
  return jsonb_build_object(
    'editor', _editor,
    'topic', _s.topic,
    'speaker_notes_md', case when _editor then _s.speaker_notes_md end,
    'learner_notes_md', _s.learner_notes_md,
    'starter_code', _s.starter_code,
    'materials', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'kind', m.kind, 'title', m.title, 'url', m.url, 'storage_path', m.storage_path,
               'file_name', m.file_name, 'mime_type', m.mime_type, 'size_bytes', m.size_bytes,
               'audience', m.audience, 'position', m.position)
             order by m.position, m.created_at)
      from public.live_session_materials m
      where m.session_id = _session_id and (_editor or m.audience = 'learners')), '[]'::jsonb));
end$$;

-- ---------------------------------------------------------------------------
-- 4. File storage (private bucket, 25 MB a file)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('live-class-files', 'live-class-files', false, 26214400, array[
  'application/pdf', 'application/x-ipynb+json', 'application/json', 'text/x-python', 'text/plain', 'text/markdown',
  'text/csv', 'image/png', 'image/jpeg', 'image/webp',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- <course_id>/<session_id>/<file>: may this user upload or delete there?
create or replace function public.can_manage_live_file(_name text, _uid uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare _parts text[] := string_to_array(_name, '/'); _course uuid; _session uuid;
begin
  if array_length(_parts, 1) <> 3 or _name like '%..%' or coalesce(_parts[3], '') = '' then return false; end if;
  begin
    _course := _parts[1]::uuid; _session := _parts[2]::uuid;
  exception when others then return false;
  end;
  return exists (select 1 from public.live_sessions s where s.id = _session and s.course_id = _course)
     and public.can_edit_course(_course, _uid);
end$$;

-- May this user read the file? Editors of its course, or learners through a learner-visible material.
create or replace function public.can_read_live_file(_name text, _uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_manage_live_file(_name, _uid)
      or exists (select 1 from public.live_session_materials m
                 where m.storage_path = _name and m.audience = 'learners'
                   and public.can_view_live_class(m.session_id, _uid));
$$;

drop policy if exists live_class_files_read on storage.objects;
create policy live_class_files_read on storage.objects for select to authenticated
  using (bucket_id = 'live-class-files' and public.can_read_live_file(name));
drop policy if exists live_class_files_insert on storage.objects;
create policy live_class_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'live-class-files' and public.can_manage_live_file(name));
drop policy if exists live_class_files_delete on storage.objects;
create policy live_class_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'live-class-files' and public.can_manage_live_file(name));

-- ---------------------------------------------------------------------------
-- 5. Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  public.can_view_live_class(uuid, uuid), public.live_class_room(uuid),
  public.can_manage_live_file(text, uuid), public.can_read_live_file(text, uuid),
  public.live_session_materials_before_insert()
  from public, anon;
revoke execute on function public.live_session_materials_before_insert() from authenticated;
grant execute on function
  public.can_view_live_class(uuid, uuid), public.live_class_room(uuid),
  public.can_manage_live_file(text, uuid), public.can_read_live_file(text, uuid)
  to authenticated;

commit;
