-- Instructor files (migration 20270111000000): Word files in classes, and files in a lesson's resources. Editors of the
-- course manage them; a learner reads a file only while they may open the lesson and its saved resources list the file.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'if-teacher@test.in', '{"full_name":"Files Teacher"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'if-other@test.in', '{"full_name":"Other Teacher"}'),
  ('00000000-0000-0000-0000-0000000000f3', 'if-learner@test.in', '{"full_name":"Learner"}'),
  ('00000000-0000-0000-0000-0000000000f5', 'if-stranger@test.in', '{"full_name":"Not Enrolled"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'instructor'), ('00000000-0000-0000-0000-0000000000f2', 'instructor');
insert into public.courses (id, slug, title, status, price_paise, instructor_id) values
  ('f0000000-0000-4000-8000-000000000001', 'if-course', 'Files Course', 'published', 0, '00000000-0000-0000-0000-0000000000f1');
insert into public.course_modules (id, course_id, title, position) values
  ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'Module', 0);
insert into public.lessons (id, course_id, module_id, slug, title, kind, position, is_preview) values
  ('f3000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'paid', 'Paid lesson', 'article', 0, false),
  ('f3000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'free', 'Preview lesson', 'article', 1, true);
insert into public.enrollments (user_id, course_id, source, tier) values
  ('00000000-0000-0000-0000-0000000000f3', 'f0000000-0000-4000-8000-000000000001', 'free', 'self_paced');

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

select pg_temp.expect((select count(*) = 2 and bool_and(not public and file_size_limit = 26214400
    and 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' = any (allowed_mime_types))
  from storage.buckets where id in ('live-class-files', 'lesson-files')), 'both buckets are private, take 25 MB files and Word documents');

-- ---------------------------------------------------------------- the teacher adds files
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
insert into storage.objects (bucket_id, name) values
  ('lesson-files', 'f3000000-0000-4000-8000-000000000001/aaaaaaaaaaaa-listed.pdf'),
  ('lesson-files', 'f3000000-0000-4000-8000-000000000001/bbbbbbbbbbbb-not-listed.pdf'),
  ('lesson-files', 'f3000000-0000-4000-8000-000000000002/cccccccccccc-preview.docx');
insert into public.lesson_content (lesson_id, resources) values
  ('f3000000-0000-4000-8000-000000000001', '[{"label":"Slides","url":"/api/lesson-files/f3000000-0000-4000-8000-000000000001/aaaaaaaaaaaa-listed.pdf"},{"label":"Docs","url":"https://example.com"}]'),
  ('f3000000-0000-4000-8000-000000000002', '[{"label":"Sheet","url":"/api/lesson-files/f3000000-0000-4000-8000-000000000002/cccccccccccc-preview.docx"}]')
on conflict (lesson_id) do update set resources = excluded.resources;
select pg_temp.expect((select count(*) = 3 from storage.objects where bucket_id = 'lesson-files'), 'the teacher reads every file of their lessons');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('lesson-files', 'loose.pdf')$q$, 'a file outside a lesson folder is refused');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('lesson-files', 'f3000000-0000-4000-8000-000000000001/sub/x.pdf')$q$, 'a deeper folder is refused');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('lesson-files', 'f3000000-0000-4000-8000-00000000dead/x.pdf')$q$, 'a lesson that does not exist is refused');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('lesson-files', 'f3000000-0000-4000-8000-000000000001/..')$q$, 'dot-dot names are refused');
select pg_temp.reset_user();

-- ---------------------------------------------------------------- another instructor
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('lesson-files', 'f3000000-0000-4000-8000-000000000001/x.pdf')$q$, 'another instructor cannot add files');
select pg_temp.expect(pg_temp.updated($q$delete from storage.objects where bucket_id = 'lesson-files'$q$) = 0, 'another instructor cannot delete files');
select pg_temp.reset_user();

-- ---------------------------------------------------------------- learners
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect((select array_agg(name order by name) = array['f3000000-0000-4000-8000-000000000001/aaaaaaaaaaaa-listed.pdf',
    'f3000000-0000-4000-8000-000000000002/cccccccccccc-preview.docx'] from storage.objects where bucket_id = 'lesson-files'),
  'an enrolled learner reads only the files the lessons list');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('lesson-files', 'f3000000-0000-4000-8000-000000000001/mine.pdf')$q$, 'a learner cannot upload');
select pg_temp.expect(pg_temp.updated($q$delete from storage.objects where bucket_id = 'lesson-files'$q$) = 0, 'a learner cannot delete files');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f5');
select pg_temp.expect((select array_agg(name) = array['f3000000-0000-4000-8000-000000000002/cccccccccccc-preview.docx'] from storage.objects where bucket_id = 'lesson-files'),
  'someone not enrolled reads only the free preview lesson''s file');
select pg_temp.reset_user();

-- ---------------------------------------------------------------- taken off the lesson
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect(pg_temp.updated($q$update public.lesson_content set resources = '[]' where lesson_id = 'f3000000-0000-4000-8000-000000000001'$q$) = 1, 'the teacher empties the resources');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect((select count(*) = 1 from storage.objects where bucket_id = 'lesson-files'), 'a file taken off the lesson is closed to learners at once');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect(pg_temp.updated($q$delete from storage.objects where name like 'f3000000-0000-4000-8000-000000000001/%'$q$) = 2, 'the teacher can delete the lesson''s files');
select pg_temp.reset_user();

select pg_temp.expect(not has_function_privilege('anon', 'public.can_read_lesson_file(text, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.can_manage_lesson_file(text, uuid)', 'execute'), 'anon cannot call the file checks');

do $$ begin raise notice 'INSTRUCTOR FILES TESTS PASSED'; end $$;
rollback;
