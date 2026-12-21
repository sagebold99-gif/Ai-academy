-- Track C stage C4 (insights and the AI news page): what is measured, saved, summed and shown publicly.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'ins-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000e2', 'ins-student@test.in', '{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000e1', 'admin');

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

-- Four stories and videos, set up directly (the C2 and C3 tests cover how they get there).
insert into content.sources (id, name, url, kind) overriding system value values
  (9101, 'Test Wire', 'https://wire.example/feed', 'rss'), (9102, 'Lab Blog', 'https://lab.example/feed', 'rss');
insert into content.stories (id, external_id, title, summary, script, status, score, source_urls) values
  ('00000000-0000-0000-0000-00000000e001', 'ins:1', 'Story on both networks', 'Summary one.', 's', 'picked', 9,
   '{https://wire.example/a,http://plain.example/b}'),
  ('00000000-0000-0000-0000-00000000e002', 'ins:2', 'Story on unlisted YouTube only', 'Summary two.', 's', 'picked', 8, '{}'),
  ('00000000-0000-0000-0000-00000000e003', 'ins:3', 'Story still in review', 'Summary three.', 's', 'picked', 7, '{}'),
  ('00000000-0000-0000-0000-00000000e004', 'ins:4', 'Old story', 'Summary four.', 's', 'picked', 6, '{}');
insert into content.news_items (source_id, story_id, url, canonical_url, title, published_at) values
  (9101, '00000000-0000-0000-0000-00000000e001', 'https://wire.example/a', 'https://wire.example/a', 'Wire item', now()),
  (9102, '00000000-0000-0000-0000-00000000e001', 'https://lab.example/a', 'https://lab.example/a', 'Lab item', now());
insert into content.videos (id, story_id, status, headline, scheduled_for, published_at, external_id, permalink) values
  ('00000000-0000-0000-0000-0000000e0001', '00000000-0000-0000-0000-00000000e001', 'published', 'Both networks',
   date_trunc('day', now()) - interval '2 days' + interval '13 hours 30 minutes', now() - interval '2 days',
   '17890000000000001', 'https://www.instagram.com/reel/abc/'),
  ('00000000-0000-0000-0000-0000000e0002', '00000000-0000-0000-0000-00000000e002', 'published', 'Unlisted only',
   date_trunc('day', now()) - interval '1 day' + interval '3 hours 30 minutes', now() - interval '1 day', null, null),
  ('00000000-0000-0000-0000-0000000e0003', '00000000-0000-0000-0000-00000000e003', 'review', 'In review', null, null, null, null),
  ('00000000-0000-0000-0000-0000000e0004', '00000000-0000-0000-0000-00000000e004', 'published', 'Old one',
   now() - interval '40 days', now() - interval '40 days', '17890000000000004', null);
insert into content.video_youtube (video_id, status, youtube_id, posted_at, privacy) values
  ('00000000-0000-0000-0000-0000000e0001', 'posted', 'abcDEF12345', now() - interval '2 days', 'public'),
  ('00000000-0000-0000-0000-0000000e0002', 'posted', 'unlistedID1', now() - interval '1 day', 'unlisted');

-- ----------------------------------------------------------------- what is measured
select pg_temp.as_worker();
create temp table due as select * from content.insights_due(50);
select pg_temp.expect((select count(*) from due) = 3, 'three recent posts to measure (old one left out)');
select pg_temp.expect((select external_id from due where platform = 'instagram') = '17890000000000001', 'Instagram media id given');
select pg_temp.expect((select count(*) from due where platform = 'youtube') = 2, 'both YouTube uploads measured, unlisted too');
select content.insights_save('00000000-0000-0000-0000-0000000e0001', 'instagram', 1200, 900, 80, 5, 30, 12, 9500);
select content.insights_save('00000000-0000-0000-0000-0000000e0001', 'youtube', 800, null, 40, 2, null, null, null);
select content.insights_failed('00000000-0000-0000-0000-0000000e0002', 'youtube', 'YouTube statistics failed (HTTP 403)');
select pg_temp.expect((select count(*) from content.insights_due(50)) = 0, 'measured posts wait a day');
select content.insights_save('00000000-0000-0000-0000-0000000e0001', 'instagram', 1500, null, null, null, null, null, null);
select pg_temp.expect((select views = 1500 and reach = 900 and likes = 80 from content.video_metrics
  where video_id = '00000000-0000-0000-0000-0000000e0001' and platform = 'instagram'), 'a missing number keeps the last one');
select pg_temp.expect_error($q$update content.video_metrics set views = 1$q$, 'worker cannot change numbers directly');
select pg_temp.expect_error($q$select public.content_admin_video_insights(30)$q$, 'worker cannot call admin functions');
select pg_temp.reset_user();
update content.video_metrics set measured_at = now() - interval '21 hours';                      -- test only: a day later
select pg_temp.as_worker();
select pg_temp.expect((select count(*) from content.insights_due(50)) = 3, 'measured again the next day, failures too');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- admin view
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect((select count(*) from public.content_admin_video_metrics(array['00000000-0000-0000-0000-0000000e0001'::uuid,
  '00000000-0000-0000-0000-0000000e0002'::uuid])) = 3, 'admin sees each video''s numbers and the failed read');
create temp table ins as select public.content_admin_video_insights(30) as j;
select pg_temp.expect((select (j -> 'totals' -> 'instagram' ->> 'views')::int = 1500
  and (j -> 'totals' -> 'youtube' ->> 'views')::int = 800 from ins), 'totals per network');
select pg_temp.expect((select (j -> 'by_hour' -> 0 ->> 'hour')::int = 19 and (j -> 'by_hour' -> 0 ->> 'avg_views')::int = 2300
  from ins), 'average views by IST posting hour (13:30 UTC is 19:00 IST)');
select pg_temp.expect((select j -> 'top' -> 0 ->> 'headline' = 'Both networks' from ins), 'best video first');
select pg_temp.reset_user();
select pg_temp.expect(not (select news_page_enabled from content.video_settings), 'news page starts switched off');

-- ----------------------------------------------------------------- public page
set local role anon;
select pg_temp.expect((select count(*) from public.news_feed(20, null)) = 0, 'nothing public while the page is off');
select pg_temp.expect_error($q$select public.content_admin_news_save_settings(true)$q$, 'anon cannot turn the page on');
select pg_temp.expect_error($q$select count(*) from content.video_metrics$q$, 'anon cannot read numbers');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_error($q$select public.content_admin_news_save_settings(true)$q$, 'student cannot turn the page on');
select pg_temp.expect_error($q$select public.content_admin_video_insights(30)$q$, 'student cannot read insights');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.content_admin_news_save_settings(true);
select pg_temp.reset_user();
select pg_temp.expect((select count(*) from public.audit_log where action = 'content.news_page_saved') = 1, 'switching the page is audited');

set local role anon;
create temp table feed as select * from public.news_feed(20, null);
select pg_temp.expect((select count(*) from feed) = 2, 'stories whose video went out publicly, including the old one');
select pg_temp.expect((select headline from feed order by posted_at desc limit 1) = 'Both networks', 'newest first');
select pg_temp.expect((select youtube_id = 'abcDEF12345' and instagram_url like 'https://www.instagram.com/%'
  and outlets = array['Lab Blog', 'Test Wire'] and source_urls = array['https://wire.example/a']
  from feed where headline = 'Both networks'), 'links, outlets and https sources only');
select pg_temp.expect(not exists (select 1 from feed where headline in ('Unlisted only', 'In review')),
  'unlisted uploads and videos in review stay off the page');
select pg_temp.expect((select count(*) from public.news_feed(20, (select max(posted_at) from feed))) = 1, 'older page');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- trial Reels
select pg_temp.expect((select reels_trial is null from content.video_settings), 'trial Reels start off');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error($q$select public.content_admin_reels_trial_save('ALWAYS')$q$, 'unknown trial mode refused');
select public.content_admin_reels_trial_save('SS_PERFORMANCE');
select pg_temp.reset_user();
select pg_temp.as_worker();
select pg_temp.expect(content.reels_trial_mode() = 'SS_PERFORMANCE', 'worker reads the trial mode');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_error($q$select public.content_admin_reels_trial_save(null)$q$, 'student cannot change trial Reels');
select pg_temp.reset_user();

-- C3's upload claim now records who could see the upload.
select pg_temp.as_worker();
select pg_temp.expect(content.yt_begin('00000000-0000-0000-0000-0000000e0003',
  'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=x'), 'claim still works');
select pg_temp.expect((select privacy = 'public' from content.video_youtube where video_id = '00000000-0000-0000-0000-0000000e0003'),
  'privacy kept with the upload');
select pg_temp.reset_user();

rollback;
\echo 'ALL INSIGHTS TESTS PASSED'
