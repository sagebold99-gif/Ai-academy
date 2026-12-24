-- Agent team step R4, W3 (marketing): the Designer's previews, the Community manager's comment chain, the newsletter
-- (double opt-in, weekly draft, approved campaign spread over days) and access. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000009c1', 'r4m-owner@test.in', '{"full_name":"Owner"}'),
  ('00000000-0000-0000-0000-0000000009c2', 'r4m-student@test.in', '{"full_name":"Ravi Learner"}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000009c1', 'admin');

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role anon';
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

delete from ops.tasks;
delete from content.comments;
delete from notify.subscribers;
delete from notify.outbox;
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000009c1';
update content.brand_channels set enabled = false, with_image = true;
update content.video_settings set youtube_enabled = false, instagram_enabled = false;

-- Agents and types --------------------------------------------------------------
select pg_temp.expect((select count(*) = 3 from ops.agents where key in ('designer', 'community', 'email-marketer')
                        and built and not enabled), 'the three marketing agents are built and start off');
select pg_temp.expect((select route = 'hub-fast' from ops.agents where key = 'community')
                      and (select route = 'hub-json' from ops.agents where key = 'email-marketer')
                      and (select route is null from ops.agents where key = 'designer'), 'model routes as planned');
select pg_temp.expect((select count(*) = 7 from ops.task_types where key in ('design.card', 'community.pull', 'community.sort',
                        'community.reply', 'community.post', 'email.draft', 'email.campaign')), 'seven task types');
select pg_temp.expect((select outward and agent is null and effect = 'effect_community_reply' and revise_type = 'community.sort'
                         from ops.task_types where key = 'community.reply'), 'a comment reply is outward with its effect');
select pg_temp.expect((select outward and effect = 'effect_email_campaign' and revise_type = 'email.draft'
                         from ops.task_types where key = 'email.campaign'), 'a newsletter is outward with its effect');
select pg_temp.expect((select max_attempts = 1 and not outward and on_done = 'done_community_post'
                         from ops.task_types where key = 'community.post'), 'posting a reply gets one try only');
select pg_temp.expect((select count(*) = 3 from ops.scanners where key in ('design-cards', 'community-pull', 'newsletter')),
  'three scanners are registered');
select pg_temp.expect(ops.scan_run(true) ->> 'design-cards' is null, 'scanners of agents that are off do not run');
update ops.agents set enabled = true where key in ('designer', 'community', 'email-marketer');

-- Designer ------------------------------------------------------------------------
insert into content.brand_posts (id, platform, slot_at, scheduled_for, kind, body, image_headline, status) values
  ('00000000-0000-4000-8000-0000000009d1', 'instagram', now() + interval '3 days', now() + interval '3 days', 'tip',
   'Use small evals before you scale a RAG system.', 'Evals first', 'review'),
  ('00000000-0000-4000-8000-0000000009d2', 'linkedin', now() + interval '4 days', now() + interval '4 days', 'tip',
   'A LinkedIn tip about agents.', null, 'review'),
  ('00000000-0000-4000-8000-0000000009d3', 'instagram', now() + interval '5 days', now() + interval '5 days', 'tip',
   'An approved post needs no preview.', null, 'approved');
update content.brand_channels set with_image = false where platform = 'linkedin';

select pg_temp.as_worker();
select pg_temp.expect((ops.scan_run(true) ->> 'design-cards')::int = 1, 'one post in review gets a card (LinkedIn has images off)');
select pg_temp.expect((ops.scan_run(true) ->> 'design-cards')::int = 0, 'scanning again creates nothing');
select pg_temp.reset_user();
select pg_temp.expect((select input ->> 'post_id' = '00000000-0000-4000-8000-0000000009d1'
                              and input #>> '{profile,brand_color}' ~ '^#' and input ? 'updated_at'
                         from ops.tasks where type = 'design.card'), 'the task carries the post and the brand profile');

select pg_temp.as_worker();
create temp table dc as select id from ops.task_claim('designer', 5);
select pg_temp.expect((select count(*) = 1 from dc), 'the Designer claims it');
select ops.task_finish((select id from dc), jsonb_build_object(
  'post_id', '00000000-0000-4000-8000-0000000009d1', 'uploaded', true,
  'preview_path', 'previews/00000000-0000-4000-8000-0000000009d1.jpg',
  'preview_url', 'https://x.supabase.co/storage/v1/object/sign/brand-images/previews/a.jpg?token=t',
  'findings', '["Low contrast"]'::jsonb));
select pg_temp.reset_user();
select pg_temp.expect((select preview_path = 'previews/00000000-0000-4000-8000-0000000009d1.jpg' and preview_url like 'https://%'
                              and design_findings = '["Low contrast"]'::jsonb and preview_for = updated_at
                         from content.brand_posts where id = '00000000-0000-4000-8000-0000000009d1'),
  'finishing saves the preview and findings on the post');
select pg_temp.as_worker();
select pg_temp.expect((ops.scan_run(true) ->> 'design-cards')::int = 0, 'a post with a current preview is skipped');
select pg_temp.reset_user();

-- An edit makes the preview out of date; a preview for the old text is not saved over the new one.
update content.brand_posts set body = 'Edited text for the card.', updated_at = now() + interval '1 second'
 where id = '00000000-0000-4000-8000-0000000009d1';
select pg_temp.expect(ops.scan_design_cards() = 1, 'an edited post gets a new preview task');
select ops.task_create('design.card',
  jsonb_build_object('post_id', '00000000-0000-4000-8000-0000000009d1', 'updated_at', now()), null, 'design:test-stale') as stale_id
\gset
select pg_temp.as_worker();
create temp table dc3 as select id, input from ops.task_claim('designer', 5);
select ops.task_finish(id, jsonb_build_object('preview_path', null, 'findings', '[]'::jsonb, 'uploaded', false))
  from dc3 where id = :stale_id;
select pg_temp.reset_user();
select pg_temp.expect((select preview_path is not null and preview_for < updated_at from content.brand_posts
                        where id = '00000000-0000-4000-8000-0000000009d1'), 'a stale preview task changes nothing');
select pg_temp.as_worker();
select ops.task_finish(id, jsonb_build_object('preview_path', null, 'findings', '["No image host"]'::jsonb, 'uploaded', false))
  from dc3 where id <> :stale_id;
select pg_temp.reset_user();
select pg_temp.expect((select preview_path is null and preview_url is null and design_findings = '["No image host"]'::jsonb
                              and preview_for = updated_at
                         from content.brand_posts where id = '00000000-0000-4000-8000-0000000009d1'),
  'with no image host the checks are saved without an image');

select pg_temp.as_user('00000000-0000-0000-0000-0000000009c1');
select pg_temp.expect((select current and design_findings = '["No image host"]'::jsonb from public.content_admin_brand_previews()
                        where post_id = '00000000-0000-4000-8000-0000000009d1'), 'admins see the Designer''s findings');
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c2');
select pg_temp.expect_error($q$select * from public.content_admin_brand_previews()$q$, 'a student cannot see previews');
select pg_temp.reset_user();

-- Community manager ---------------------------------------------------------------
insert into content.stories (id, external_id, title, summary, script, status, score) values
  ('00000000-0000-4000-8000-0000000009e1', 'r4m:1', 'A model got faster', 'It is now twice as fast.', 's', 'picked', 9),
  ('00000000-0000-4000-8000-0000000009e2', 'r4m:2', 'An old story', 'Old.', 's', 'picked', 5);
insert into content.videos (id, story_id, status, headline, scheduled_for, published_at, external_id) values
  ('00000000-0000-4000-8000-0000000009f1', '00000000-0000-4000-8000-0000000009e1', 'published', 'Faster model',
   now() - interval '2 days', now() - interval '2 days', '17890000000000911'),
  ('00000000-0000-4000-8000-0000000009f2', '00000000-0000-4000-8000-0000000009e2', 'published', 'Old',
   now() - interval '40 days', now() - interval '40 days', '17890000000000912');
insert into content.video_youtube (video_id, status, youtube_id, posted_at, privacy) values
  ('00000000-0000-4000-8000-0000000009f1', 'posted', 'r4mVideo001', now() - interval '2 days', 'public'),
  ('00000000-0000-4000-8000-0000000009f2', 'posted', 'r4mVideo002', now() - interval '40 days', 'public');

select pg_temp.expect(ops.scan_community() = 0, 'no pull while no channel is connected');
update content.video_settings set youtube_enabled = true;
insert into content.comments (platform, external_id, media_external_id, author, text, published_at, status)
values ('youtube', 'UgxKnown0001', 'r4mVideo001', '@old', 'Seen before', now() - interval '1 day', 'sorted');

select pg_temp.as_worker();
select pg_temp.expect((ops.scan_run(true) ->> 'community-pull')::int = 1, 'a pull starts once YouTube is on with a recent video');
select pg_temp.reset_user();
select pg_temp.expect((select jsonb_array_length(input -> 'youtube') = 1 and input #>> '{youtube,0,media_id}' = 'r4mVideo001'
                              and input #> '{youtube,0,known}' ? 'UgxKnown0001' and input #>> '{youtube,0,since}' is not null
                              and jsonb_array_length(input -> 'instagram') = 0 and input #>> '{brand,voice}' is not null
                         from ops.tasks where type = 'community.pull'),
  'the pull lists recent videos only, with the comments already stored');
select pg_temp.expect(ops.scan_community() = 0, 'no second pull while one is open');

select pg_temp.as_worker();
create temp table cp as select id from ops.task_claim('community', 5);
select ops.task_finish((select id from cp), '{"fetched": 2}'::jsonb, jsonb_build_array(
  jsonb_build_object('type', 'community.sort', 'key', 'youtube:UgxNew0001', 'input', jsonb_build_object(
    'platform', 'youtube', 'external_id', 'UgxNew0001', 'media_id', 'r4mVideo001', 'author', '@asha',
    'text', 'Which course covers RAG?', 'published_at', '2026-12-20T10:00:00Z')),
  jsonb_build_object('type', 'community.sort', 'key', 'youtube:UgxNew0002', 'input', jsonb_build_object(
    'platform', 'youtube', 'external_id', 'UgxNew0002', 'media_id', 'r4mVideo001', 'author', '@bot',
    'text', 'Earn money fast at http://spam.example', 'published_at', '2026-12-20T11:00:00Z'))));
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 from content.comments where status = 'new' and media_external_id = 'r4mVideo001'),
  'the pull stores the new comments it handed on');
select pg_temp.expect((select count(*) = 2 from ops.tasks where type = 'community.sort' and state = 'queued'), 'one sort task per comment');

select pg_temp.as_worker();
create temp table cs as select id, input from ops.task_claim('community', 5);
select ops.task_finish(id, '{"label": "spam", "reason": "rule"}'::jsonb) from cs where input ->> 'external_id' = 'UgxNew0002';
select ops.task_finish(id, '{"label": "question", "reply_draft": "Hi! Shipping RAG to Production covers it."}'::jsonb,
  jsonb_build_array(jsonb_build_object('type', 'community.reply', 'key', 'youtube:UgxNew0001', 'input', jsonb_build_object(
    'platform', 'youtube', 'external_id', 'UgxNew0001', 'media_id', 'r4mVideo001', 'author', '@asha',
    'text', 'Which course covers RAG?', 'label', 'question', 'to', '@asha on YouTube',
    'draft', 'Hi! Shipping RAG to Production covers it.', 'draft_label', 'Reply',
    'sections', '[{"label": "They wrote", "text": "Which course covers RAG?"}]'::jsonb,
    'owner_brief', '{"title": "Reply to @asha on YouTube", "summary": "A question.", "risk": "low"}'::jsonb))))
  from cs where input ->> 'external_id' = 'UgxNew0001';
select pg_temp.reset_user();
select pg_temp.expect((select status = 'ignored' and label = 'spam' from content.comments where external_id = 'UgxNew0002'),
  'spam is left alone (ignored, never hidden or deleted)');
select pg_temp.expect((select status = 'awaiting' and label = 'question' and reply_draft like 'Hi!%' from content.comments
                        where external_id = 'UgxNew0001'), 'a question waits with its draft');
select pg_temp.expect((select state = 'awaiting_owner' from ops.tasks where type = 'community.reply'), 'the reply waits for the superadmin');

select id as reply_id from ops.tasks where type = 'community.reply'
\gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c1');
select public.ops_owner_decide(:reply_id, 'approve', null,
  '{"draft": "Hi Asha! Shipping RAG to Production covers it."}'::jsonb);
select pg_temp.reset_user();
select pg_temp.expect((select status = 'approved' and reply_text = 'Hi Asha! Shipping RAG to Production covers it.'
                         from content.comments where external_id = 'UgxNew0001'), 'the edited reply is recorded on the comment');
select pg_temp.expect((select count(*) = 1 and bool_and(state = 'queued' and input ->> 'reply' like 'Hi Asha!%')
                         from ops.tasks where type = 'community.post'), 'one post task carries the approved reply');

-- A second reply for the same comment can't be approved.
select ops.task_create('community.reply', (select input from ops.tasks where type = 'community.reply'), null, 'r4m-second-reply')
  as second_id
\gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c1');
select pg_temp.expect_error('select public.ops_owner_decide(' || :second_id || ', ''approve'')', 'a comment is never answered twice');
select public.ops_owner_decide(:second_id, 'reject');
select pg_temp.reset_user();

select pg_temp.as_worker();
create temp table cpost as select id from ops.task_claim('community', 5);
select ops.task_finish((select id from cpost), '{"reply_id": "UgxNew0001.reply1"}'::jsonb);
select pg_temp.reset_user();
select pg_temp.expect((select status = 'posted' and reply_external_id = 'UgxNew0001.reply1' from content.comments
                        where external_id = 'UgxNew0001'), 'the posted reply is recorded');

-- A rejected reply leaves its comment ignored at the next scan; a failed post marks its comment failed.
insert into content.comments (platform, external_id, media_external_id, author, text, status, label, reply_draft)
values ('youtube', 'UgxRej0001', 'r4mVideo001', '@k', 'Your videos are too fast', 'awaiting', 'complaint', 'Thanks, noted.'),
       ('instagram', '17899990000000001', '17890000000000911', 'meera', 'How do I join?', 'approved', 'question', 'Link in bio.');
select ops.task_create('community.reply', jsonb_build_object('platform', 'youtube', 'external_id', 'UgxRej0001', 'draft', 'Thanks.',
  'owner_brief', '{"title": "Reply to @k", "summary": "A complaint.", "risk": "medium"}'::jsonb), null, 'r4m-rej') as rej_id
\gset
select ops.task_create('community.post', jsonb_build_object('platform', 'instagram', 'external_id', '17899990000000001',
  'reply', 'Link in bio.'), null, 'community-post:instagram:17899990000000001');
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c1');
select public.ops_owner_decide(:rej_id, 'reject');
select pg_temp.reset_user();
select pg_temp.as_worker();
create temp table cfail as select id from ops.task_claim('community', 5);
select ops.task_fail((select id from cfail), 'Instagram replies failed (HTTP 400)');
select pg_temp.reset_user();
select pg_temp.expect((select state = 'failed' from ops.tasks where id = (select id from cfail)), 'one failed try fails the post');
select ops.scan_community();
select pg_temp.expect((select status = 'ignored' from content.comments where external_id = 'UgxRej0001'), 'a rejected reply''s comment is ignored');
select pg_temp.expect((select status = 'failed' and last_error like 'Instagram%' from content.comments
                        where external_id = '17899990000000001'), 'a failed post marks its comment failed');

-- Newsletter: double opt-in -------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.expect_error($q$select public.newsletter_subscribe('not-an-email')$q$, 'a bad address is refused');
select public.newsletter_subscribe('  Reader.One@Example.com ');
select pg_temp.expect_error($q$select * from notify.subscribers$q$, 'visitors cannot read the subscriber list');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 and bool_and(email = 'reader.one@example.com' and confirmed_at is null)
                         from notify.subscribers), 'a sign-up is stored unconfirmed, in lower case');
select pg_temp.expect((select count(*) = 1 and bool_and(payload ->> 'token' = (select confirm_token from notify.subscribers))
                         from notify.outbox where template = 'newsletter_confirm' and recipient = 'reader.one@example.com'),
  'a confirmation email is queued with the token');

select pg_temp.as_anon();
select pg_temp.expect(public.newsletter_confirm(repeat('0', 64)) is false, 'an unknown token confirms nothing');
select pg_temp.expect(public.newsletter_confirm('bad') is false, 'a malformed token confirms nothing');
select pg_temp.reset_user();
select confirm_token as tok_confirm, unsubscribe_token as tok_unsub from notify.subscribers
\gset
select pg_temp.as_anon();
select pg_temp.expect(public.newsletter_confirm(:'tok_confirm'), 'the emailed link confirms');
select public.newsletter_subscribe('reader.one@example.com');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'newsletter_confirm'),
  'signing up again once confirmed sends nothing (and says nothing)');

-- Per-address limit: at most 3 confirmation emails a day, then silently nothing.
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c2');
select public.newsletter_subscribe('reader.two@example.com');
select public.newsletter_subscribe('reader.two@example.com');
select public.newsletter_subscribe('reader.two@example.com');
select public.newsletter_subscribe('reader.two@example.com');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.subscribers where email = 'reader.two@example.com'), 'one row per address');
select pg_temp.expect((select hits = 4 from public.rate_limits where bucket = 'newsletter.address'
                         and subject = md5('newsletter:reader.two@example.com')::uuid), 'every try counts against the address');

-- Weekly scanner: Fridays from 09:00 IST only, with confirmed subscribers and stories.
select pg_temp.expect(ops.scan_newsletter() = case when extract(isodow from now() at time zone 'Asia/Kolkata') = 5
                                                   and extract(hour from now() at time zone 'Asia/Kolkata') >= 9 then 1 else 0 end,
  'the newsletter draft is made on Fridays from 09:00 IST only');

-- An approved newsletter: 90 emails today at most, the rest at 09:00 IST on the next day.
insert into notify.subscribers (email, confirm_token, confirm_sent_at, confirmed_at, unsubscribe_token)
select 'bulk' || g || '@example.com', null, now(), now() - interval '1 day' + g * interval '1 second', notify.new_token()
  from generate_series(1, 94) g;
select ops.task_create('email.campaign', jsonb_build_object(
  'week', '2026-W52', 'subject', 'This week in AI',
  'draft', 'Hello from the academy. Here is what changed in AI this week, in plain words, with one story to read.',
  'to', '95 confirmed subscribers', 'draft_label', 'Newsletter text',
  'owner_brief', '{"title": "Newsletter for 2026-W52", "summary": "The weekly newsletter.", "risk": "medium"}'::jsonb),
  null, 'r4m-campaign') as campaign_id
\gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c2');
select pg_temp.expect_error('select public.ops_owner_decide(' || :campaign_id || ', ''approve'')', 'only the superadmin sends the newsletter');
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c1');
select public.ops_owner_decide(:campaign_id, 'approve', null,
  '{"draft": "Hello from the academy. This is the edited text of this week''s newsletter, in plain words."}'::jsonb);
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 95 from notify.outbox where template = 'newsletter'), 'one email per confirmed subscriber');
select pg_temp.expect((select count(*) = 0 from notify.outbox where template = 'newsletter' and recipient = 'reader.two@example.com'),
  'unconfirmed addresses get nothing');
select pg_temp.expect((select count(*) = 90 from notify.outbox where template = 'newsletter'
                        and (available_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
  'at most 90 go out today');
select pg_temp.expect((select count(*) = 5 and bool_and((available_at at time zone 'Asia/Kolkata')::time = '09:00'
                              and (available_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date + 1)
                         from notify.outbox where template = 'newsletter' and available_at > now()),
  'the rest go at 09:00 IST tomorrow');
select pg_temp.expect((select bool_and(payload ->> 'body' like '%edited text%' and payload ->> 'subject' = 'This week in AI'
                                       and payload ->> 'unsubscribeToken' ~ '^[0-9a-f]{64}$')
                         from notify.outbox where template = 'newsletter'), 'the edited text goes out with an unsubscribe token');

-- Unsubscribing drops what is still waiting.
update notify.outbox set available_at = now() + interval '1 hour'
 where template = 'newsletter' and recipient = 'reader.one@example.com';
select pg_temp.as_anon();
select pg_temp.expect(public.newsletter_unsubscribe(:'tok_unsub'), 'the unsubscribe link works');
select pg_temp.expect(public.newsletter_unsubscribe(repeat('a', 64)) is false, 'an unknown unsubscribe token does nothing');
select pg_temp.reset_user();
select pg_temp.expect((select unsubscribed_at is not null from notify.subscribers where email = 'reader.one@example.com'),
  'the address is marked unsubscribed');
select pg_temp.expect((select count(*) = 0 from notify.outbox where template = 'newsletter' and recipient = 'reader.one@example.com'),
  'its waiting newsletter is dropped');

-- Access -----------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c2');
select pg_temp.expect_error($q$select * from content.comments$q$, 'people cannot read comments directly');
select pg_temp.expect_error($q$select ops.scan_community()$q$, 'people cannot run a scanner');
select pg_temp.expect_error($q$select ops.effect_email_campaign(1, null)$q$, 'people cannot run an effect');
select pg_temp.as_worker();
select pg_temp.expect_error($q$select * from public.content_admin_brand_previews()$q$, 'the worker cannot call admin functions');
select pg_temp.expect_error($q$select ops.effect_community_reply(1, null)$q$, 'the worker cannot run an outward effect');
select pg_temp.reset_user();
select pg_temp.expect(has_function_privilege('anon', 'public.newsletter_subscribe(text)', 'execute')
                      and not has_function_privilege('anon', 'notify.hit(text, uuid, integer, integer)', 'execute'),
  'visitors can sign up but not touch the counters');

\echo R4 MARKETING TESTS PASSED
rollback;
