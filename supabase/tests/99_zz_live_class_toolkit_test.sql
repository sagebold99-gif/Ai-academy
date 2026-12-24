-- Live class toolkit (migration 20261226800000): topic, speaker notes, class notes, starter code, materials and files.
-- Speaker notes and instructor-only items stay with course editors; learners see learner items for classes they
-- may join (cohort-only classes need the cohort tier); files follow their material rows.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'lc-teacher@test.in', '{"full_name":"Class Teacher"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'lc-other@test.in', '{"full_name":"Other Teacher"}'),
  ('00000000-0000-0000-0000-0000000000f3', 'lc-self@test.in', '{"full_name":"Self Paced"}'),
  ('00000000-0000-0000-0000-0000000000f4', 'lc-cohort@test.in', '{"full_name":"Cohort Learner"}'),
  ('00000000-0000-0000-0000-0000000000f5', 'lc-stranger@test.in', '{"full_name":"Not Enrolled"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'instructor'), ('00000000-0000-0000-0000-0000000000f2', 'instructor');
insert into public.courses (id, slug, title, status, price_paise, instructor_id) values
  ('f0000000-0000-4000-8000-000000000001', 'lc-course', 'Live Class Course', 'published', 0, '00000000-0000-0000-0000-0000000000f1');
insert into public.enrollments (user_id, course_id, source, tier) values
  ('00000000-0000-0000-0000-0000000000f3', 'f0000000-0000-4000-8000-000000000001', 'free', 'self_paced'),
  ('00000000-0000-0000-0000-0000000000f4', 'f0000000-0000-4000-8000-000000000001', 'purchase', 'cohort');
insert into public.live_sessions (id, course_id, title, starts_at, duration_minutes, provider, join_url, audience) values
  ('f2000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'Open class', now() + interval '2 days', 60,
   'google_meet', 'https://meet.google.com/aaa-bbbb-ccc', 'all'),
  ('f2000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'Cohort class', now() + interval '3 days', 60,
   'google_meet', 'https://meet.google.com/ddd-eeee-fff', 'cohort');

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.reset_user() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '{}', true); end $$;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;
create or replace function pg_temp.expect_error(_sql text, _msg text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    raise notice 'ok - % (%)', _msg, sqlerrm;
    return;
  end;
  raise exception 'ASSERTION FAILED (no error): %', _msg;
end $$;
create or replace function pg_temp.updated(_sql text) returns int language plpgsql as $$
declare n int; begin execute _sql; get diagnostics n = row_count; return n; end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------- teacher prepares the class
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect(pg_temp.updated($q$update public.live_sessions set topic = 'Tokenizers', speaker_notes_md = 'SECRET pacing notes',
  learner_notes_md = 'Read the tokenizer docs', starter_code = 'print(1+1)' where id = 'f2000000-0000-4000-8000-000000000001'$q$) = 1,
  'the course instructor saves topic, speaker notes, class notes and starter code');
insert into public.live_session_materials (session_id, kind, title, url, audience) values
  ('f2000000-0000-4000-8000-000000000001', 'deck', 'Slides', 'https://docs.google.com/presentation/d/abc/edit', 'learners'),
  ('f2000000-0000-4000-8000-000000000001', 'notes', 'Answer key', 'https://docs.google.com/document/d/key/edit', 'instructor');
insert into public.live_session_materials (session_id, kind, title, storage_path, file_name, mime_type, size_bytes, audience) values
  ('f2000000-0000-4000-8000-000000000001', 'notebook', 'Lab notebook',
   'f0000000-0000-4000-8000-000000000001/f2000000-0000-4000-8000-000000000001/lab.ipynb', 'lab.ipynb', 'application/x-ipynb+json', 1200, 'learners'),
  ('f2000000-0000-4000-8000-000000000002', 'notebook', 'Cohort notebook',
   'f0000000-0000-4000-8000-000000000001/f2000000-0000-4000-8000-000000000002/cohort.ipynb', 'cohort.ipynb', 'application/x-ipynb+json', 900, 'learners');
select pg_temp.expect((select array_agg(position order by position) = array[0, 1, 2] from public.live_session_materials
                       where session_id = 'f2000000-0000-4000-8000-000000000001'), 'new materials go last');
select pg_temp.expect((select bool_and(course_id = 'f0000000-0000-4000-8000-000000000001' and created_by = '00000000-0000-0000-0000-0000000000f1')
                       from public.live_session_materials), 'course and author come from the class and the signed-in user');
select pg_temp.expect_error($q$insert into public.live_session_materials (session_id, kind, title, storage_path)
  values ('f2000000-0000-4000-8000-000000000001', 'deck', 'Elsewhere', 'f0000000-0000-4000-8000-000000000001/f2000000-0000-4000-8000-000000000002/x.pdf')$q$,
  'a file from another class''s folder is refused');
select pg_temp.expect_error($q$insert into public.live_session_materials (session_id, kind, title, url)
  values ('f2000000-0000-4000-8000-000000000001', 'link', 'Plain http', 'http://example.com')$q$, 'links must be https');
select pg_temp.expect_error($q$insert into public.live_session_materials (session_id, kind, title)
  values ('f2000000-0000-4000-8000-000000000001', 'link', 'Nothing')$q$, 'a material needs a link or a file');
select pg_temp.expect_error($q$insert into public.live_session_materials (session_id, course_id, kind, title, url)
  values ('f2000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'link', 'Course', 'https://x.in')$q$,
  'the course id is not writable');
-- files: the teacher may put files in the class's folder, nowhere else
insert into storage.objects (bucket_id, name) values
  ('live-class-files', 'f0000000-0000-4000-8000-000000000001/f2000000-0000-4000-8000-000000000001/lab.ipynb'),
  ('live-class-files', 'f0000000-0000-4000-8000-000000000001/f2000000-0000-4000-8000-000000000001/key.pdf'),
  ('live-class-files', 'f0000000-0000-4000-8000-000000000001/f2000000-0000-4000-8000-000000000002/cohort.ipynb');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('live-class-files', 'f0000000-0000-4000-8000-000000000001/lab.ipynb')$q$,
  'a file outside a class folder is refused');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name)
  values ('live-class-files', 'f0000000-0000-4000-8000-000000000001/f2000000-0000-4000-8000-000000000001/../../x.pdf')$q$, 'dot-dot paths are refused');
select pg_temp.expect((select (r->>'editor')::boolean and r->>'speaker_notes_md' = 'SECRET pacing notes' and jsonb_array_length(r->'materials') = 3
                       from public.live_class_room('f2000000-0000-4000-8000-000000000001') r), 'the teacher''s room has speaker notes and every item');
select pg_temp.reset_user();

-- ---------------------------------------------------------------- another instructor
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect(pg_temp.updated($q$update public.live_sessions set speaker_notes_md = 'hijack' where id = 'f2000000-0000-4000-8000-000000000001'$q$) = 0,
  'another instructor cannot change the notes');
select pg_temp.expect_error($q$insert into public.live_session_materials (session_id, kind, title, url)
  values ('f2000000-0000-4000-8000-000000000001', 'link', 'Spam', 'https://spam.example')$q$, 'another instructor cannot add materials');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name)
  values ('live-class-files', 'f0000000-0000-4000-8000-000000000001/f2000000-0000-4000-8000-000000000001/spam.pdf')$q$,
  'another instructor cannot upload into the class');
select pg_temp.expect((select count(*) = 0 from public.live_session_materials), 'another instructor sees no materials');
select pg_temp.expect_error($q$select public.live_class_room('f2000000-0000-4000-8000-000000000001')$q$, 'another instructor cannot open the room');
select pg_temp.reset_user();

-- ---------------------------------------------------------------- self-paced learner
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect_error($q$select speaker_notes_md from public.live_sessions$q$, 'speaker notes are not readable through the API');
select pg_temp.expect_error($q$select learner_notes_md from public.live_sessions$q$, 'class notes come only through the room');
select pg_temp.expect((select topic = 'Tokenizers' from public.live_sessions where id = 'f2000000-0000-4000-8000-000000000001'), 'the topic is readable like the title');
select pg_temp.expect((select r->>'speaker_notes_md' is null and not (r->>'editor')::boolean
                         and r->>'learner_notes_md' = 'Read the tokenizer docs' and r->>'starter_code' = 'print(1+1)'
                         and jsonb_array_length(r->'materials') = 2
                         and not exists (select 1 from jsonb_array_elements(r->'materials') m where m->>'audience' = 'instructor')
                       from public.live_class_room('f2000000-0000-4000-8000-000000000001') r),
  'a learner''s room has class notes, starter code and learner items, no speaker notes');
select pg_temp.expect((select count(*) = 2 from public.live_session_materials), 'a learner reads only learner items of open classes');
select pg_temp.expect_error($q$select public.live_class_room('f2000000-0000-4000-8000-000000000002')$q$, 'a self-paced learner cannot open a cohort-only class');
select pg_temp.expect((select count(*) = 1 from storage.objects), 'a learner can read only the file behind a learner item');
select pg_temp.expect(pg_temp.updated($q$update public.live_sessions set topic = 'x' where id = 'f2000000-0000-4000-8000-000000000001'$q$) = 0,
  'a learner cannot change the class');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name)
  values ('live-class-files', 'f0000000-0000-4000-8000-000000000001/f2000000-0000-4000-8000-000000000001/mine.pdf')$q$, 'a learner cannot upload');
select pg_temp.expect(pg_temp.updated($q$delete from public.live_session_materials$q$) = 0, 'a learner cannot delete materials');
select pg_temp.reset_user();

-- ---------------------------------------------------------------- cohort learner and a stranger
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f4');
select pg_temp.expect((select jsonb_array_length(r->'materials') = 1 from public.live_class_room('f2000000-0000-4000-8000-000000000002') r),
  'a cohort learner opens the cohort-only class');
select pg_temp.expect((select count(*) = 2 from storage.objects), 'a cohort learner reads files of both classes');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f5');
select pg_temp.expect_error($q$select public.live_class_room('f2000000-0000-4000-8000-000000000001')$q$, 'someone not enrolled cannot open the room');
select pg_temp.expect((select count(*) = 0 from storage.objects), 'someone not enrolled reads no files');
select pg_temp.reset_user();

-- ---------------------------------------------------------------- the teacher tidies up
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect(pg_temp.updated($q$update public.live_session_materials set audience = 'instructor' where title = 'Lab notebook'$q$) = 1,
  'the teacher can hide an item from learners');
select pg_temp.expect(pg_temp.updated($q$delete from storage.objects where name like '%/key.pdf'$q$) = 1, 'the teacher can delete a file');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect((select count(*) = 0 from storage.objects), 'a hidden item''s file is no longer readable by learners');
select pg_temp.reset_user();

select pg_temp.expect(not has_function_privilege('anon', 'public.live_class_room(uuid)', 'execute'), 'anon cannot call live_class_room');
select pg_temp.expect((select not public from storage.buckets where id = 'live-class-files'), 'the files bucket is private');

do $$ begin raise notice 'LIVE CLASS TOOLKIT TESTS PASSED'; end $$;
rollback;
