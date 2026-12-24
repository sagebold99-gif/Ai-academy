-- Trust basics (market gap report): instructor profile per course, moderated reviews, public extras for the course
-- page, the home page's live-class summary, and reviews in the admin inbox.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1', 'tb-admin@test.in', '{"full_name":"Trust Admin"}'),
  ('00000000-0000-0000-0000-0000000000b2', 'tb-learner@test.in', '{"full_name":"Priya Sharma Rao"}'),
  ('00000000-0000-0000-0000-0000000000b3', 'tb-browser@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000b4', 'tb-instructor@test.in', '{"full_name":"Other Instructor"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'admin'),
  ('00000000-0000-0000-0000-0000000000b4', 'instructor');

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;
create or replace function pg_temp.reset_user() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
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

select id as course from public.courses where slug = 'intro-to-llm-engineering' \gset
select id as draft from public.courses where status <> 'published' limit 1 \gset
select id as lesson from public.lessons where course_id = :'course' order by position limit 1 \gset
delete from public.course_reviews;
delete from public.course_instructor_profiles;

-- Tables are closed --------------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.expect_error($q$select * from public.course_reviews$q$, 'anon cannot read the reviews table');
select pg_temp.expect_error($q$select * from public.course_instructor_profiles$q$, 'anon cannot read instructor profiles');
select pg_temp.expect((select public.course_public_extras(:'course') ->> 'instructor') is null, 'no instructor profile until one is saved');
select pg_temp.expect((select (public.course_public_extras(:'course') ->> 'review_count')::int = 0), 'no reviews to start');
select pg_temp.expect(public.course_public_extras(:'draft') is null, 'a draft course has no public extras');
select pg_temp.expect_error(format($q$select public.review_submit(%L, 5, 'Twenty characters at least here')$q$, :'course'), 'anon cannot review');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect_error($q$select * from public.course_reviews$q$, 'a learner cannot read the reviews table');
select pg_temp.reset_user();

-- Instructor profile ---------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b4');
select pg_temp.expect_error(format($q$select public.staff_save_instructor_profile(%L, 'Headline', 'A bio that is long enough to save.', null)$q$, :'course'),
  'an instructor who does not own the course cannot write its profile');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.staff_save_instructor_profile(:'course', '  AI engineer  ', 'Builds and runs LLM systems in production.', 'https://example.org/me');
select pg_temp.expect((select public.staff_instructor_profile(:'course') ->> 'headline') = 'AI engineer', 'the admin saves a profile (trimmed)');
select pg_temp.expect_error(format($q$select public.staff_save_instructor_profile(%L, null, null, 'http://insecure.example')$q$, :'course'),
  'only https links are kept');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'course.instructor_profile_saved'), 'the save is audited');

select pg_temp.as_anon();
select pg_temp.expect((select public.course_public_extras(:'course') -> 'instructor' ->> 'bio') like 'Builds and runs%', 'the course page shows the saved bio');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.staff_save_instructor_profile(:'course', '', ' ', '');
select pg_temp.reset_user();
select pg_temp.as_anon();
select pg_temp.expect((select public.course_public_extras(:'course') ->> 'instructor') is null, 'clearing every field hides the section again');
select pg_temp.reset_user();

-- Reviews ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect((select (public.review_mine(:'course') ->> 'can_review')::boolean = false), 'not enrolled: cannot review');
select pg_temp.expect_error(format($q$select public.review_submit(%L, 5, 'Twenty characters at least here')$q$, :'course'), 'not enrolled: refused');
select pg_temp.reset_user();

insert into public.enrollments (user_id, course_id, source) values ('00000000-0000-0000-0000-0000000000b2', :'course', 'free');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect_error(format($q$select public.review_submit(%L, 5, 'Twenty characters at least here')$q$, :'course'),
  'enrolled but no lesson finished: refused');
select pg_temp.reset_user();

insert into public.lesson_progress (user_id, lesson_id, course_id, completed_at)
values ('00000000-0000-0000-0000-0000000000b2', :'lesson', :'course', now());
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect((select (public.review_mine(:'course') ->> 'can_review')::boolean), 'after a lesson: can review');
select pg_temp.expect_error(format($q$select public.review_submit(%L, 6, 'Twenty characters at least here')$q$, :'course'), 'rating above 5 refused');
select pg_temp.expect_error(format($q$select public.review_submit(%L, 4, 'too short')$q$, :'course'), 'a very short review is refused');
select pg_temp.expect(public.review_submit(:'course', 4, 'Clear labs and the RAG module was really useful.') = 'pending', 'the review waits for approval');
select pg_temp.reset_user();

select pg_temp.as_anon();
select pg_temp.expect((select (public.course_public_extras(:'course') ->> 'review_count')::int = 0), 'a pending review is not public');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect_error($q$select * from public.review_admin_list()$q$, 'a learner cannot list reviews');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select id as review from public.review_admin_list('pending') limit 1 \gset
select pg_temp.expect((select author_label = 'Priya R.' from public.review_admin_list('pending')), 'the admin sees first name and last initial');
select pg_temp.expect((select count = 1 and href = '/admin/reviews' from public.ops_admin_inbox() where key = 'reviews-pending'),
  'pending reviews show in the inbox');
select pg_temp.expect_error(format($q$select public.review_admin_decide(%L, 'delete')$q$, :'review'), 'unknown action refused');
select pg_temp.expect(public.review_admin_decide(:'review', 'approve') = 'approved', 'the admin approves');
select pg_temp.reset_user();

select pg_temp.as_anon();
select pg_temp.expect((select (x ->> 'review_count')::int = 1 and (x ->> 'rating_avg')::numeric = 4.0
                         and x -> 'reviews' -> 0 ->> 'author' = 'Priya R.'
                       from public.course_public_extras(:'course') x), 'an approved review is public, with the average');
select pg_temp.reset_user();

-- Editing sends it back for approval
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect(public.review_submit(:'course', 4, 'Clear labs and the RAG module was really useful.') = 'approved',
  'saving the same text keeps it approved');
select pg_temp.expect(public.review_submit(:'course', 2, 'Changed my mind after the later modules, sadly.') = 'pending',
  'an edit goes back for approval');
select pg_temp.reset_user();
select pg_temp.as_anon();
select pg_temp.expect((select (public.course_public_extras(:'course') ->> 'review_count')::int = 0), 'the edited review is off the page until approved');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect(public.review_admin_decide(:'review', 'hide') = 'hidden', 'the admin can hide one');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 from public.audit_log where entity_type = 'course_review'), 'decisions are audited');

-- Live classes --------------------------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.expect((select (public.site_live_summary() ->> 'upcoming')::int = 0), 'no live class scheduled: home page says nothing about them');
select pg_temp.reset_user();
insert into public.live_sessions (course_id, title, starts_at, duration_minutes, provider, join_url)
values (:'course', 'Weekend office hours', now() + interval '3 days', 60, 'google_meet', 'https://meet.google.com/abc-defg-hij');
select pg_temp.as_anon();
select pg_temp.expect((select (public.site_live_summary() ->> 'upcoming')::int = 1), 'one scheduled class is counted');
select pg_temp.expect((select public.course_public_extras(:'course') -> 'next_live' ->> 'title') = 'Weekend office hours',
  'the course page gets the next live class');
select pg_temp.expect((select public.course_public_extras(:'course')::text) not like '%meet.google.com%', 'without its join link');
select pg_temp.reset_user();

rollback;
\echo TRUST BASICS TESTS PASSED
