-- Track C stage CB (branding agents): slots, drafting, approval, publishing states and access checks.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1', 'brand-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000b2', 'brand-student@test.in', '{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b1', 'admin');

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

select pg_temp.expect((select count(*) from content.brand_profile) = 1, 'one brand profile');
select pg_temp.expect((select count(*) from content.brand_channels) = 2, 'both networks seeded');
-- Drafting is on since 20261231200000 (standing work); the rest of this test starts from both off.
update content.brand_channels set enabled = false;

-- ----------------------------------------------------------------- admin settings
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.content_admin_brand_save_channel('linkedin', true, '{1,2,3,4,5,6,7,3}'::smallint[], '10:00', true, 'AI Academy page', current_date + 50);
select public.content_admin_brand_save_channel('instagram', true, '{1,2,3,4,5,6,7}'::smallint[], '19:00', true, '@aiacademy', null);
select pg_temp.expect((select jsonb_array_length(c -> 'post_days') from jsonb_array_elements(public.content_admin_brand_settings() -> 'channels') c
  where c ->> 'platform' = 'linkedin') = 7, 'days de-duplicated');
select pg_temp.expect_error($q$select public.content_admin_brand_save_channel('instagram', true, '{1}'::smallint[], '19:00', false, null, null)$q$,
  'instagram always needs an image');
select pg_temp.expect_error($q$select public.content_admin_brand_save_channel('linkedin', true, '{8}'::smallint[], '10:00', true, null, null)$q$,
  'weekday must be 1 to 7');
select pg_temp.expect_error($q$select public.content_admin_brand_save_channel('x', true, '{1}'::smallint[], '10:00', true, null, null)$q$,
  'unknown network rejected');

select public.content_admin_brand_save_profile('AI Academy', 'Learn AI by building', 'Indian learners of AI', 'Friendly and clear.',
  array['Live classes', 'Projects you can show'], 'https://ai-academy.example.in', array['AI', 'Upskilling'], array['AI', 'LearnAI'],
  array['guaranteed job'], '#112233', false);
select pg_temp.expect(public.content_admin_brand_settings() -> 'profile' ->> 'website_url' = 'https://ai-academy.example.in', 'profile saved');
select pg_temp.expect_error($q$select public.content_admin_brand_save_profile('AI Academy', null, 'Indian learners of AI', 'Friendly and clear.',
  '{}', 'https://x.in', array['not ok'], '{}', '{}', '#112233', false)$q$, 'bad hashtag rejected');
select pg_temp.expect_error($q$select public.content_admin_brand_save_profile('AI Academy', null, 'Indian learners of AI', 'Friendly and clear.',
  '{}', 'javascript:alert(1)', '{}', '{}', '{}', '#112233', false)$q$, 'website must be https');
select pg_temp.expect_error($q$select public.content_admin_brand_save_profile('AI Academy', null, 'Indian learners of AI', 'Friendly and clear.',
  '{}', null, '{}', '{}', '{}', 'red', false)$q$, 'colour must be hex');

select public.content_admin_brand_save_fact(null, 'course', 'Generative AI bootcamp', 'Six weeks, live on weekends, starts 10 January.',
  'https://ai-academy.example.in/genai', true, null);
select public.content_admin_brand_save_fact(null, 'offer', 'Old offer', 'Ended last month.', null, true, current_date - 1);
select pg_temp.expect((select jsonb_array_length(public.content_admin_brand_settings() -> 'facts')) = 2, 'facts listed in settings');
select pg_temp.expect_error($q$select public.content_admin_brand_save_fact(null, 'course', 'Bad link', 'Some text here.', 'http://x.in', true, null)$q$,
  'fact link must be https');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- worker drafting
select pg_temp.as_worker();
select pg_temp.expect((select count(*) from content.brand_open_slots(3)) between 6 and 8, 'open slots on both networks for the next days');
select pg_temp.expect((select bool_and(slot_at > now() + interval '2 hours') from content.brand_open_slots(3)), 'no slot too close to now');
select pg_temp.expect(content.brand_next_kind('linkedin') = 'fact', 'first post is about the academy');
select pg_temp.expect((select title from content.brand_pick_fact('linkedin', current_date)) = 'Generative AI bootcamp', 'expired fact skipped');
select pg_temp.expect((select count(*) from content.brand_pick_story('linkedin')) = 0, 'no news yet');

create temp table s as select * from content.brand_open_slots(3) where platform = 'linkedin' order by slot_at limit 2;
grant select on s to content_service;
select pg_temp.expect(content.brand_save_draft('linkedin', (select min(slot_at) from s), 'fact',
  (select id from content.brand_pick_fact('linkedin', current_date)), null,
  'Our Generative AI bootcamp starts 10 January. Six weeks of live weekend classes.', array['AI', 'GenAI'],
  'Generative AI bootcamp', 'Live on weekends', 'llama3.2:3b') is not null, 'draft saved');
select pg_temp.expect(content.brand_save_draft('linkedin', (select min(slot_at) from s), 'tip', null, null,
  'A second draft for the same slot should be ignored.', '{}', null, null, 'llama3.2:3b') is null, 'slot taken: second draft ignored');
select pg_temp.expect((select times_used from content.brand_facts where title = 'Generative AI bootcamp') = 1, 'fact use counted');
select pg_temp.expect((select count(*) from content.brand_pick_fact('linkedin', current_date)) = 0, 'same fact not reused on the network for 14 days');
select pg_temp.expect((select count(*) from content.brand_pick_fact('instagram', current_date)) = 1, 'but it can go to the other network');
select pg_temp.expect(content.brand_next_kind('linkedin') = 'news', 'rotation moves on to news');
select pg_temp.expect_error($q$select content.brand_save_draft('linkedin', now() - interval '1 hour', 'tip', null, null,
  'Draft in the past is refused.', '{}', null, null, 'm')$q$, 'past slot refused');
select pg_temp.expect_error($q$select content.brand_save_draft('linkedin', now() + interval '9 days', 'tip', null, null,
  'Bad hashtags are refused by the table.', array['has space'], null, null, 'm')$q$, 'bad hashtag refused');
select pg_temp.expect((select count(*) from content.brand_due(10)) = 0, 'nothing due before approval');
select pg_temp.expect_error($q$update content.brand_posts set status = 'approved'$q$, 'worker cannot approve posts directly');
select pg_temp.expect_error($q$select * from public.content_admin_brand_posts('review', 10)$q$, 'worker cannot call admin functions');
select pg_temp.reset_user();

-- review notifications go to admins once a day
select pg_temp.expect(content.brand_notify_review() = 1, 'one admin notified');
select content.brand_notify_review();
select pg_temp.expect((select count(*) from notify.outbox where template = 'brand_review_ready') = 1, 'notification is sent once a day');

-- ----------------------------------------------------------------- student and anon
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect_error($q$select count(*) from content.brand_posts$q$, 'student cannot read posts');
select pg_temp.expect_error($q$select * from public.content_admin_brand_posts('review', 10)$q$, 'student cannot list posts');
select pg_temp.expect_error($q$select public.content_admin_brand_decide(gen_random_uuid(), 'approve')$q$, 'student cannot approve');
select pg_temp.expect_error($q$select public.content_admin_brand_settings()$q$, 'student cannot read settings');
select pg_temp.expect_error($q$select content.brand_open_slots(3)$q$, 'student cannot call worker functions');
select pg_temp.reset_user();
set local role anon;
select pg_temp.expect_error($q$select public.content_admin_brand_settings()$q$, 'anon cannot read settings');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- admin review
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect((select count(*) from public.content_admin_brand_posts('review', 10)) = 1, 'admin sees the draft');
select pg_temp.expect((select fact_title from public.content_admin_brand_posts('review', 10)) = 'Generative AI bootcamp', 'draft shows its fact');
select public.content_admin_brand_update_post((select id from public.content_admin_brand_posts('review', 1)),
  'Edited: the Generative AI bootcamp starts 10 January.', array['AI'], 'Bootcamp starts 10 Jan', '');
select pg_temp.expect((select body like 'Edited:%' and image_subline is null from public.content_admin_brand_posts('review', 1)), 'edit saved, empty line cleared');
select public.content_admin_brand_decide((select id from public.content_admin_brand_posts('review', 1)), 'redraft', 'Shorter please');
select pg_temp.expect((select status = 'redraft' and admin_note = 'Shorter please' from public.content_admin_brand_posts('review', 1)), 'sent back with a note');
select pg_temp.expect_error($q$select public.content_admin_brand_decide((select id from public.content_admin_brand_posts('review', 1)), 'approve')$q$,
  'cannot approve while a rewrite is pending');
select pg_temp.reset_user();

select pg_temp.as_worker();
select pg_temp.expect((select admin_note from content.brand_redrafts(10)) = 'Shorter please', 'worker sees the note');
select content.brand_record_redraft_error((select id from content.brand_redrafts(10)), 'model timeout');
select pg_temp.expect((select status from content.brand_posts) = 'redraft', 'first failed rewrite keeps waiting');
select content.brand_save_redraft((select id from content.brand_redrafts(10)), 'Bootcamp starts 10 January. Join us.', array['AI'],
  'Bootcamp starts 10 Jan', null, 'llama3.2:3b');
select pg_temp.expect((select status from content.brand_posts) = 'review', 'rewrite goes back to review');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect(public.content_admin_brand_decide((select id from public.content_admin_brand_posts('review', 1)), 'approve') = 'approved', 'admin approves');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- publishing
update content.brand_posts set scheduled_for = now() - interval '1 minute';   -- make it due (test only)
select pg_temp.as_worker();
select pg_temp.expect((select count(*) from content.brand_due(10)) = 1, 'approved post is due');
select pg_temp.expect(content.brand_mark_publishing((select id from content.brand_posts limit 1), null), 'post claimed');
select pg_temp.expect((select status from content.brand_mark_failed((select id from content.brand_posts limit 1), 'HTTP 503', true) as status) = 'approved',
  'retryable error goes back to approved');
select pg_temp.expect((select scheduled_for > now() from content.brand_posts), 'retry waits');
select pg_temp.reset_user();
update content.brand_posts set scheduled_for = now() - interval '1 minute';
select pg_temp.as_worker();
select content.brand_mark_publishing((select id from content.brand_posts limit 1), null);
select content.brand_mark_published((select id from content.brand_posts limit 1), 'urn:li:share:1',
  'https://www.linkedin.com/feed/update/urn:li:share:1/');
select pg_temp.expect((select status = 'published' and permalink like 'https://www.linkedin.com/%' from content.brand_posts), 'published with link');
select pg_temp.expect((select last_published_at is not null and last_error is null from content.brand_channels where platform = 'linkedin'),
  'network shows last post and no error');
select pg_temp.expect_error($q$select content.brand_mark_published((select id from content.brand_posts limit 1), 'x', null)$q$,
  'cannot publish twice');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error($q$select public.content_admin_brand_update_post((select id from public.content_admin_brand_posts('published', 1)), 'Too late to edit this.', '{}', null, null)$q$,
  'published post cannot be edited');
select pg_temp.expect((select count(*) from public.content_admin_brand_posts('published', 10)) = 1, 'published view');
select pg_temp.reset_user();

-- non-retryable failure, then auto-approve
select pg_temp.as_worker();
select content.brand_save_draft('instagram', (select min(slot_at) from content.brand_open_slots(3) where platform = 'instagram'), 'tip', null, null,
  'One AI tip a day: write down what you learn.', array['AI'], 'Write it down', null, 'm');
select pg_temp.reset_user();
update content.brand_posts set status = 'approved', scheduled_for = now() - interval '1 minute' where platform = 'instagram';
select pg_temp.as_worker();
select content.brand_mark_publishing((select id from content.brand_posts where platform = 'instagram'), '1789');
select pg_temp.expect((select external_container_id from content.brand_due(10) where platform = 'instagram') = '1789', 'processing container stays due');
select pg_temp.expect(content.brand_mark_failed((select id from content.brand_posts where platform = 'instagram'), 'HTTP 400', false) = 'failed',
  'permanent error fails the post');
select pg_temp.reset_user();

update content.brand_profile set auto_approve = true;
select pg_temp.as_worker();
select content.brand_save_draft('instagram', (select max(slot_at) from content.brand_open_slots(3) where platform = 'instagram'),
  'tip', null, null, 'Auto approved drafts skip review.', '{}', 'Auto', null, 'm');
select pg_temp.expect((select status from content.brand_posts where body like 'Auto approved%') = 'approved',
  'auto-approve sends drafts straight to approved');
select pg_temp.reset_user();

select pg_temp.expect((select count(*) from public.audit_log where action like 'content.brand%') >= 8, 'admin actions are audited');
select action, count(*) from public.audit_log group by 1;

rollback;
\echo 'ALL BRAND TESTS PASSED'
