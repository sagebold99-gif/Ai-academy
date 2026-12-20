-- Track C stage C3 (YouTube Shorts): settings, text, upload tracking, retries, guards, clean-up, access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'yt-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000d2', 'yt-student@test.in', '{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000d1', 'admin');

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

insert into content.stories (id, external_id, title, summary, script, status, score, source_urls) values
  ('00000000-0000-0000-0000-00000000d001', 'yt-test:1', 'Model tops coding test', 'A model did well.', 'Script one.', 'picked', 9, '{https://a.example/1}'),
  ('00000000-0000-0000-0000-00000000d002', 'yt-test:2', 'New AI law in force', 'A law started.', 'Script two.', 'picked', 8, '{https://b.example/2}');

select pg_temp.expect((select not youtube_enabled and youtube_enabled_at is null and youtube_privacy = 'public'
  and youtube_synthetic from content.video_settings), 'YouTube starts switched off, public, with the AI disclosure on');

-- Two videos, made and saved by the worker.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.content_admin_video_make('00000000-0000-0000-0000-00000000d001');
select public.content_admin_video_make('00000000-0000-0000-0000-00000000d002');
select pg_temp.reset_user();
create temp table v as select id, story_id from content.videos
 where story_id in ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002');
grant select on v to content_service, authenticated;
create or replace function pg_temp.vid(_n int) returns uuid language sql as $$
  select id from pg_temp.v where story_id = ('00000000-0000-0000-0000-00000000d00' || _n)::uuid $$;

select pg_temp.as_worker();
select content.video_claim_render(5);
select content.video_save_render(pg_temp.vid(n), 'Headline ' || n, array['A', 'B', 'C'], 'Narration.', 'Caption ' || n,
  array['AI'], 40, 5000000, 'videos/' || pg_temp.vid(n) || '/video.mp4', 'videos/' || pg_temp.vid(n) || '/cover.jpg',
  'af_heart', 'plain-script')
  from generate_series(1, 2) n;
select content.yt_save_text(pg_temp.vid(1), '  Model <b>tops</b> coding test  ', 'Line one <script>x</script>' || chr(10) || 'Voice: AI-generated.');
select content.yt_save_text(pg_temp.vid(2), 'AI law in force', 'Description two.');
select pg_temp.expect((select youtube_title = 'Model btops/b coding test' and youtube_description !~ '[<>]'
  from content.videos where id = pg_temp.vid(1)), 'worker text saved with < and > taken out');
select pg_temp.expect_error($q$select * from public.content_admin_youtube_list(array[pg_temp.vid(1)])$q$, 'worker cannot call admin functions');
select pg_temp.expect_error($q$update content.video_youtube set status = 'posted'$q$, 'worker cannot change uploads directly');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- admin text and settings
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect((select count(*) from public.content_admin_youtube_list(array[pg_temp.vid(1), pg_temp.vid(2)]) where youtube_title is not null) = 2,
  'admin sees the YouTube title');
select public.content_admin_youtube_update(pg_temp.vid(1), '  Model tops a coding test  ', 'Edited description.');
select pg_temp.expect((select youtube_title = 'Model tops a coding test' from public.content_admin_youtube_list(array[pg_temp.vid(1)])),
  'title edited and trimmed');
select pg_temp.expect_error($q$select public.content_admin_youtube_update(pg_temp.vid(1), 'Bad <title>', 'd')$q$, 'angle brackets refused');
select pg_temp.expect_error($q$select public.content_admin_youtube_update(pg_temp.vid(1), repeat('x', 101), 'd')$q$, 'title over 100 refused');
select pg_temp.expect_error($q$select public.content_admin_youtube_update(pg_temp.vid(1), '', 'd')$q$, 'empty title refused');
select pg_temp.expect_error($q$select public.content_admin_youtube_save_settings(true, 'everyone', '28', true, null)$q$, 'privacy checked');
select pg_temp.expect_error($q$select public.content_admin_youtube_save_settings(true, 'public', 'tech', true, null)$q$, 'category checked');
select pg_temp.expect_error($q$select public.content_admin_youtube_save_settings(true, 'public', '28', true, 'http://plain.example')$q$,
  'link must be https');
select pg_temp.expect(public.content_admin_video_decide(pg_temp.vid(1), 'approve', null, now() + interval '2 hours') = 'approved', 'video 1 approved');
select pg_temp.expect(public.content_admin_video_decide(pg_temp.vid(2), 'approve', null, now() + interval '4 hours') = 'approved', 'video 2 approved');
select pg_temp.reset_user();
update content.videos set scheduled_for = now() where id in (pg_temp.vid(1), pg_temp.vid(2));   -- test only: their time came

select pg_temp.as_worker();
select pg_temp.expect((select count(*) from content.yt_due(5)) = 0, 'nothing goes to YouTube while it is off');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.content_admin_youtube_save_settings(true, 'unlisted', '27', false, ' https://academy.example/learn ');
select pg_temp.expect((select (settings ->> 'youtube_enabled')::boolean and settings ->> 'youtube_privacy' = 'unlisted'
  and settings ->> 'youtube_link' = 'https://academy.example/learn'
  from (select public.content_admin_video_settings() -> 'settings' as settings) s), 'admin switches YouTube on');
select pg_temp.reset_user();
select pg_temp.expect((select youtube_enabled_at = now() from content.video_settings), 'switch-on time kept');
select pg_temp.expect((select count(*) from public.audit_log where action = 'content.youtube_settings_saved') = 1, 'settings audited');

-- Only videos due after YouTube went on are sent.
update content.videos set scheduled_for = now() - interval '1 hour' where id = pg_temp.vid(2);   -- test only
select pg_temp.as_worker();
select pg_temp.expect((select count(*) from content.yt_due(5)) = 1, 'video due before the switch-on is not sent');
select pg_temp.expect((select title = 'Model tops a coding test' and privacy = 'unlisted' and category = '27' and not synthetic
  and video_path like 'videos/%/video.mp4' and yt_status is null from content.yt_due(5)), 'due video carries text, file and settings');
select pg_temp.expect(content.yt_link() = 'https://academy.example/learn', 'link from the settings');

-- ----------------------------------------------------------------- upload
select pg_temp.expect_error($q$select content.yt_begin(pg_temp.vid(1), 'https://evil.example/upload/youtube/v3/videos?upload_id=1')$q$,
  'only a Google upload session is kept');
select pg_temp.expect(content.yt_begin(pg_temp.vid(1),
  'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc'), 'upload claimed with its session');
select pg_temp.expect((select yt_status = 'uploading' and upload_uri like 'https://www.googleapis.com/%' from content.yt_due(5)),
  'an upload in progress stays due, with its session to resume');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error($q$select public.content_admin_youtube_update(pg_temp.vid(1), 'Late edit', 'd')$q$,
  'text cannot change once the upload started');
select pg_temp.expect_error($q$select public.content_admin_video_decide(pg_temp.vid(1), 'unapprove')$q$,
  'a video being uploaded cannot go back to review');
select pg_temp.expect_error($q$select public.content_admin_video_decide(pg_temp.vid(1), 'reject')$q$,
  'a video being uploaded cannot be rejected');
select pg_temp.expect((select youtube_status = 'uploading' from public.content_admin_youtube_list(array[pg_temp.vid(1)])),
  'admin sees the upload in progress');
select pg_temp.reset_user();

select pg_temp.as_worker();
select pg_temp.expect(content.yt_failed(pg_temp.vid(1), 'HTTP 503', true) = 'pending', 'retryable error waits');
select pg_temp.expect((select count(*) from content.yt_due(5)) = 0, 'not due again until the wait is over');
select pg_temp.reset_user();
update content.video_youtube set next_attempt_at = now() - interval '1 minute' where video_id = pg_temp.vid(1);   -- test only
select pg_temp.as_worker();
select pg_temp.expect((select yt_status = 'pending' and attempts = 1 and upload_uri is not null from content.yt_due(5)),
  'retry keeps the session so the upload resumes');
select pg_temp.expect(content.yt_begin(pg_temp.vid(1), null), 'resumed without a new session');
select pg_temp.expect((select upload_uri is not null from content.video_youtube where video_id = pg_temp.vid(1)), 'old session kept');
select content.yt_posted(pg_temp.vid(1), 'dQw4w9WgXcQ');
select pg_temp.expect((select status = 'posted' and upload_uri is null and youtube_id = 'dQw4w9WgXcQ'
  from content.video_youtube where video_id = pg_temp.vid(1)), 'posted with its YouTube id');
select pg_temp.expect((select status = 'published' and published_at is not null from content.videos where id = pg_temp.vid(1)),
  'with Instagram off, the video counts as published');
select pg_temp.expect((select youtube_last_posted_at is not null from content.video_settings), 'settings show the last upload');
select pg_temp.expect((select count(*) from content.yt_due(5)) = 0, 'a posted video is not sent again');
select pg_temp.expect_error($q$select content.yt_posted(pg_temp.vid(1), 'dQw4w9WgXcQ')$q$, 'cannot be posted twice');
select pg_temp.expect(not content.yt_begin(pg_temp.vid(1), null), 'a posted video cannot be claimed again');
select pg_temp.reset_user();

-- With Instagram on, YouTube leaves the video's own status to the Instagram side.
update content.video_settings set instagram_enabled = true;                                            -- test only
update content.videos set scheduled_for = now() where id = pg_temp.vid(2);                            -- test only
select pg_temp.as_worker();
select content.yt_begin(pg_temp.vid(2), 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=def');
select pg_temp.expect(content.yt_failed(pg_temp.vid(2), 'bad', true) = 'pending', 'try 1');
select content.yt_begin(pg_temp.vid(2), null);
select pg_temp.expect(content.yt_failed(pg_temp.vid(2), 'bad', true) = 'pending', 'try 2');
select content.yt_begin(pg_temp.vid(2), null);
select pg_temp.expect(content.yt_failed(pg_temp.vid(2), 'invalid title', false) = 'failed', 'stops after 3 tries');
select pg_temp.expect((select status = 'approved' from content.videos where id = pg_temp.vid(2)), 'Instagram side untouched');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect((select youtube_status = 'failed' and youtube_error = 'invalid title'
  from public.content_admin_youtube_list(array[pg_temp.vid(2)])), 'admin sees why YouTube failed');
select public.content_admin_youtube_update(pg_temp.vid(2), 'A fixed title', 'Description two.');
select public.content_admin_youtube_retry(pg_temp.vid(2));
select pg_temp.expect_error($q$select public.content_admin_youtube_retry(pg_temp.vid(2))$q$, 'only a failed upload is retried');
select pg_temp.reset_user();
select pg_temp.as_worker();
select pg_temp.expect((select attempts = 0 and title = 'A fixed title' from content.yt_due(5) where id = pg_temp.vid(2)),
  'retried upload is due with the new title');
select content.yt_begin(pg_temp.vid(2), 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=ghi');
select content.yt_posted(pg_temp.vid(2), 'abcDEF12345');
select pg_temp.expect((select status = 'approved' from content.videos where id = pg_temp.vid(2)), 'still waits for Instagram');
select pg_temp.expect(content.video_mark_publishing(pg_temp.vid(2), null), 'Instagram still posts it');
select content.video_mark_published(pg_temp.vid(2), '777', 'https://www.instagram.com/reel/xyz/');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- guards and clean-up
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error($q$select public.content_admin_video_decide(pg_temp.vid(2), 'remake')$q$, 'a video on YouTube cannot be remade here');
select pg_temp.reset_user();

update content.videos set published_at = now() - interval '8 days' where id in (pg_temp.vid(1), pg_temp.vid(2));   -- test only
update content.video_youtube set status = 'pending' where video_id = pg_temp.vid(2);                              -- test only
select pg_temp.as_worker();
select pg_temp.expect((select array_agg(id) = array[pg_temp.vid(1)] from content.video_files_to_remove(10)),
  'files stay while YouTube still needs them');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- student and anon
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_error($q$select public.content_admin_youtube_update(pg_temp.vid(1), 't', 'd')$q$, 'student cannot edit YouTube text');
select pg_temp.expect_error($q$select public.content_admin_youtube_retry(pg_temp.vid(1))$q$, 'student cannot retry uploads');
select pg_temp.expect_error($q$select public.content_admin_youtube_save_settings(true, 'public', '28', true, null)$q$, 'student cannot change settings');
select pg_temp.expect_error($q$select * from public.content_admin_youtube_list(array[pg_temp.vid(1)])$q$, 'student cannot list YouTube uploads');
select pg_temp.expect_error($q$select content.yt_due(1)$q$, 'student cannot call worker functions');
select pg_temp.expect_error($q$select count(*) from content.video_youtube$q$, 'student cannot read uploads');
select pg_temp.reset_user();
set local role anon;
select pg_temp.expect_error($q$select public.content_admin_youtube_retry(gen_random_uuid())$q$, 'anon cannot retry uploads');
select pg_temp.reset_user();

rollback;
\echo 'ALL YOUTUBE TESTS PASSED'
