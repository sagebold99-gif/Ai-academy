-- Track C stage C2 (videos and Instagram Reels): queueing, rendering, review, approval, publishing, clean-up, access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'video-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000c2', 'video-student@test.in', '{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000c1', 'admin');

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_worker() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role content_service';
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

-- Three picked stories ready for video, one candidate, one picked without a script.
insert into content.stories (id, external_id, title, summary, script, status, score, source_urls) values
  ('00000000-0000-0000-0000-00000000c001', 'video-test:1', 'Open model beats benchmark', 'A new open model did well.', 'Here is the news.', 'picked', 9, '{https://a.example/1}'),
  ('00000000-0000-0000-0000-00000000c002', 'video-test:2', 'Chip maker ships AI chip', 'A chip shipped.', 'Chips news script.', 'picked', 7, '{https://b.example/2}'),
  ('00000000-0000-0000-0000-00000000c003', 'video-test:3', 'Lab releases agent toolkit', 'A toolkit came out.', 'Toolkit script.', 'picked', 5, '{https://c.example/3}'),
  ('00000000-0000-0000-0000-00000000c004', 'video-test:4', 'Rumour about a model', 'Maybe.', 'Script.', 'candidate', 8, '{}'),
  ('00000000-0000-0000-0000-00000000c005', 'video-test:5', 'Picked without script', 'Summary only.', null, 'picked', 6, '{}');

select pg_temp.expect((select not auto_render and not instagram_enabled from content.video_settings), 'rendering and posting start switched off');

-- ----------------------------------------------------------------- queueing
select pg_temp.as_worker();
select pg_temp.expect(content.video_queue_picked() = 0, 'nothing queued while auto render is off');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.content_admin_video_save_settings(true, 2::smallint, '{19:00,09:00,19:00}'::time[], 'en', 'af_heart', 1.0::real,
  'Learn this at AI Academy. Link in bio.', array['AI', 'AINews'], false);
select pg_temp.expect((select jsonb_array_length(public.content_admin_video_settings() -> 'settings' -> 'slots')) = 2, 'slots de-duplicated');
select pg_temp.expect_error($q$select public.content_admin_video_save_settings(true, 9::smallint, '{09:00}'::time[], 'en', 'af_heart', 1.0::real,
  'Learn this at AI Academy.', '{}', false)$q$, 'at most 6 videos a day');
select pg_temp.expect_error($q$select public.content_admin_video_save_settings(true, 2::smallint, '{09:00}'::time[], 'en', 'Bad Voice', 1.0::real,
  'Learn this at AI Academy.', '{}', false)$q$, 'voice name checked');
select pg_temp.expect_error($q$select public.content_admin_video_save_settings(true, 2::smallint, '{09:00}'::time[], 'en', 'af_heart', 1.0::real,
  'Learn this at AI Academy.', array['no spaces allowed'], false)$q$, 'hashtags checked');
select pg_temp.expect_error($q$select public.content_admin_video_make('00000000-0000-0000-0000-00000000c004')$q$,
  'a candidate story cannot become a video');
select pg_temp.expect_error($q$select public.content_admin_video_make('00000000-0000-0000-0000-00000000c005')$q$,
  'a story without a script cannot become a video');
select pg_temp.reset_user();

select pg_temp.as_worker();
select pg_temp.expect(content.video_queue_picked() = 2, 'two best picked stories queued (2 a day)');
select pg_temp.expect(content.video_queue_picked() = 0, 'daily limit holds');
select pg_temp.expect((select count(*) from content.videos where story_id = '00000000-0000-0000-0000-00000000c003') = 0,
  'lowest score waits for another day');
select pg_temp.expect_error($q$update content.videos set status = 'approved'$q$, 'worker cannot change videos directly');
select pg_temp.expect_error($q$select * from public.content_admin_videos('review', 10)$q$, 'worker cannot call admin functions');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect(public.content_admin_video_make('00000000-0000-0000-0000-00000000c003') is not null, 'admin makes a video by hand');
select pg_temp.expect_error($q$select public.content_admin_video_make('00000000-0000-0000-0000-00000000c003')$q$, 'one video per story');
select pg_temp.expect((select count(*) from public.content_admin_videos('making', 10)) = 3, 'three videos being made');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- rendering
select pg_temp.as_worker();
create temp table claimed as select * from content.video_claim_render(2);
select pg_temp.expect((select count(*) from claimed) = 2, 'two claimed for rendering');
select pg_temp.expect((select bool_and(voice = 'af_heart' and attempt = 1 and cardinality(hashtags) = 2) from claimed), 'claim carries settings');
select pg_temp.expect((select title from claimed order by title limit 1) = 'Chip maker ships AI chip', 'claim carries the story');
select pg_temp.expect((select count(*) from content.video_claim_render(5)) = 1, 'third video claimed by the next run, not twice');

select content.video_save_render((select id from claimed where title = 'Open model beats benchmark'),
  'Open model beats a big benchmark', array['Point one', 'Point two', 'Point three', 'Point four'],
  'Narration text.', 'Caption text', array['AI'], 41.5, 6000000,
  'videos/' || (select id from claimed where title = 'Open model beats benchmark') || '/video.mp4',
  'videos/' || (select id from claimed where title = 'Open model beats benchmark') || '/cover.jpg', 'af_heart', 'llama3.2:3b');
select pg_temp.expect((select status = 'review' and cardinality(points) = 3 from content.videos
  where story_id = '00000000-0000-0000-0000-00000000c001'), 'render saved for review, 3 points kept');
select pg_temp.expect_error($q$select content.video_save_render((select id from content.videos where story_id = '00000000-0000-0000-0000-00000000c001'),
  'x', '{}', 'n', 'c', '{}', 10, 10, null, null, 'v', 'm')$q$, 'a video in review is not saved twice');
select pg_temp.expect_error($q$select content.video_save_render((select id from content.videos where story_id = '00000000-0000-0000-0000-00000000c002'),
  'x', '{}', 'n', 'c', '{}', 10, 10, '../../etc/passwd', null, 'v', 'm')$q$, 'file path checked');

select pg_temp.expect(content.video_render_failed((select id from claimed where title = 'Chip maker ships AI chip'), 'ffmpeg failed') = 'queued',
  'first failure goes back to the queue');
select content.video_claim_render(5);
select pg_temp.expect(content.video_render_failed((select id from claimed where title = 'Chip maker ships AI chip'), 'ffmpeg failed') = 'queued',
  'second failure goes back to the queue');
select content.video_claim_render(5);
select pg_temp.expect(content.video_render_failed((select id from claimed where title = 'Chip maker ships AI chip'), 'ffmpeg failed') = 'failed',
  'third failure stops');
select pg_temp.reset_user();

select pg_temp.expect(content.video_notify_review() = 1, 'one admin told about the video');
select content.video_notify_review();
select pg_temp.expect((select count(*) from notify.outbox where template = 'video_review_ready') = 1, 'told once a day');

-- ----------------------------------------------------------------- student and anon
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect_error($q$select count(*) from content.videos$q$, 'student cannot read videos');
select pg_temp.expect_error($q$select * from public.content_admin_videos('review', 10)$q$, 'student cannot list videos');
select pg_temp.expect_error($q$select public.content_admin_video_decide(gen_random_uuid(), 'approve')$q$, 'student cannot approve');
select pg_temp.expect_error($q$select public.content_admin_video_settings()$q$, 'student cannot read settings');
select pg_temp.expect_error($q$select content.video_claim_render(1)$q$, 'student cannot call worker functions');
select pg_temp.reset_user();
set local role anon;
select pg_temp.expect_error($q$select public.content_admin_video_make('00000000-0000-0000-0000-00000000c001')$q$, 'anon cannot make videos');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- review and approval
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
create temp table rv as select id from public.content_admin_videos('review', 10);
grant select on rv to content_service;
select pg_temp.expect((select count(*) from rv) = 1, 'admin sees the video to review');
select public.content_admin_video_update((select id from rv), '  Edited caption  ', array['AI', 'LearnAI']);
select pg_temp.expect((select caption = 'Edited caption' from public.content_admin_videos('review', 1)), 'caption edited and trimmed');
select pg_temp.expect_error($q$select public.content_admin_video_update((select id from rv), 'x', array['bad tag'])$q$, 'bad hashtag refused');
select pg_temp.expect_error($q$select public.content_admin_video_decide((select id from rv), 'approve', null, now() - interval '1 day')$q$,
  'a time in the past is refused');
select pg_temp.expect(public.content_admin_video_decide((select id from rv), 'approve') = 'approved', 'admin approves');
select pg_temp.expect((select extract(hour from scheduled_for at time zone 'Asia/Kolkata') in (9, 19)
  and scheduled_for > now() + interval '14 minutes' from public.content_admin_videos('scheduled', 1)), 'scheduled at the next free slot');
select pg_temp.reset_user();
select pg_temp.expect(content.video_next_slot() <> (select scheduled_for from content.videos where id = (select id from rv)),
  'that slot is now taken');
create temp table making as select id from content.videos where status = 'rendering' limit 1;
create temp table failed as select id from content.videos where status = 'failed';
grant select on making, failed to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect(public.content_admin_video_decide((select id from rv), 'unapprove') = 'review', 'approval undone');
select pg_temp.expect((select scheduled_for is null from public.content_admin_videos('review', 1)), 'slot freed');
select pg_temp.expect_error($q$select public.content_admin_video_decide((select id from making), 'approve')$q$,
  'a video being made cannot be approved');
select pg_temp.expect(public.content_admin_video_decide((select id from failed), 'remake', 'Try a calmer voice') = 'queued',
  'failed video sent back to be made again');
select pg_temp.expect((select render_attempts = 0 and admin_note = 'Try a calmer voice' from public.content_admin_videos('making', 10)
  where story_id = '00000000-0000-0000-0000-00000000c002'), 'remake resets attempts and keeps the note');
select pg_temp.expect(public.content_admin_video_decide((select id from rv), 'approve', null, now() + interval '3 hours') = 'approved',
  'approve at a chosen time');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) from public.audit_log where action like 'content.video_%') >= 6, 'admin actions are audited');

-- ----------------------------------------------------------------- publishing
select pg_temp.as_worker();
select pg_temp.expect((select count(*) from content.video_due(5)) = 0, 'nothing due while Instagram posting is off');
select pg_temp.reset_user();
update content.video_settings set instagram_enabled = true;           -- test only: an admin turns it on in the app
select pg_temp.as_worker();
select pg_temp.expect((select count(*) from content.video_due(5)) = 0, 'not due before its time');
select pg_temp.reset_user();
update content.videos set scheduled_for = now() - interval '1 minute' where id = (select id from rv);   -- test only
select pg_temp.as_worker();
select pg_temp.expect((select video_path like 'videos/%/video.mp4' from content.video_due(5)), 'due video comes with its file');
select pg_temp.expect(content.video_mark_publishing((select id from rv), null), 'claimed for publishing');
select pg_temp.expect(content.video_mark_failed((select id from rv), 'HTTP 503', true) = 'approved', 'retryable error tries again later');
select pg_temp.expect((select scheduled_for > now() from content.videos where id = (select id from rv)), 'retry waits');
select pg_temp.reset_user();
update content.videos set scheduled_for = now() - interval '1 minute' where id = (select id from rv);
select pg_temp.as_worker();
select content.video_mark_publishing((select id from rv), null);
select pg_temp.expect(content.video_mark_publishing((select id from rv), '1789'), 'container recorded');
select pg_temp.expect((select external_container_id from content.video_due(5)) = '1789', 'processing video stays due');
select content.video_mark_published((select id from rv), '9001', 'https://www.instagram.com/reel/abc/');
select pg_temp.expect((select status = 'published' and permalink like 'https://%' from content.videos where id = (select id from rv)), 'published with its link');
select pg_temp.expect_error($q$select content.video_mark_published((select id from rv), '9002', null)$q$, 'cannot publish twice');
select pg_temp.expect((select last_published_at is not null and last_error is null from content.video_settings), 'settings show the last post');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect_error($q$select public.content_admin_video_update((select id from rv), 'late edit', '{}')$q$, 'a posted video cannot be edited');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- clean-up
select pg_temp.as_worker();
select pg_temp.expect((select count(*) from content.video_files_to_remove(10)) = 0, 'files kept for a week after posting');
select pg_temp.reset_user();
update content.videos set published_at = now() - interval '8 days' where id = (select id from rv);
select pg_temp.as_worker();
select pg_temp.expect((select count(*) from content.video_files_to_remove(10)) = 1, 'old posted files are removed');
select content.video_files_removed((select id from rv));
select pg_temp.expect((select video_path is null and files_removed_at is not null from content.videos where id = (select id from rv)), 'paths cleared');
select pg_temp.reset_user();

rollback;
\echo 'ALL VIDEO TESTS PASSED'
