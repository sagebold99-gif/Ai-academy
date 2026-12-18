-- Track C stage C1 (content schema): worker functions, admin RPCs and access checks.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'content-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000c2', 'content-student@test.in', '{}');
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

select pg_temp.expect((select count(*) from content.sources) >= 7, 'starter sources seeded once');
select pg_temp.expect((select count(*) from content.settings) = 1, 'one settings row');

-- ----------------------------------------------------------------- worker
select pg_temp.as_worker();

select pg_temp.expect(content.ingest_item((select id from content.sources where url = 'https://openai.com/news/rss.xml'), 'https://example.com/a?utm_source=x',
  'https://example.com/a', 'OpenAI releases a new open-weight reasoning model', 'Short excerpt.', now() - interval '2 hours') = 'new',
  'first item makes a new story');
select pg_temp.expect(content.ingest_item((select id from content.sources where url = 'https://openai.com/news/rss.xml'), 'https://example.com/a',
  'https://example.com/a', 'OpenAI releases a new open-weight reasoning model', null, now()) = 'duplicate',
  'same canonical URL is a duplicate');
select pg_temp.expect(content.ingest_item((select id from content.sources where url = 'https://blogs.nvidia.com/feed/'), 'https://news.example.org/openai-model',
  'https://news.example.org/openai-model', 'OpenAI releases new open-weight reasoning model', null, now() - interval '1 hour') = 'clustered',
  'similar title from another outlet joins the story');
select pg_temp.expect(content.ingest_item((select id from content.sources where url = 'https://blogs.nvidia.com/feed/'), 'https://example.com/gpu',
  'https://example.com/gpu', 'NVIDIA announces a cheaper GPU for students in India', null, now() + interval '3 days') = 'new',
  'unrelated title makes a second story');

select pg_temp.expect((select count(*) from content.stories) = 2, 'two stories');
select pg_temp.expect((select cardinality(source_urls) from content.stories where title like 'OpenAI%') = 2, 'story keeps both links');
select pg_temp.expect((select max(published_at) <= now() from content.news_items), 'future dates are clamped to now');
select pg_temp.expect(content.refresh_scores() = 2, 'scores refreshed');
select pg_temp.expect((select score from content.stories where title like 'OpenAI%') >
                      (select score from content.stories where title like 'NVIDIA%'), 'two-source story ranks higher');

select pg_temp.expect((select count(*) from content.next_to_summarise(10)) = 2, 'both stories wait for a summary');
select pg_temp.expect((select jsonb_array_length(items) from content.next_to_summarise(10) where title like 'OpenAI%') = 2,
  'summary input carries every item');

select content.save_summary((select id from content.stories where title like 'OpenAI%'),
  'OpenAI shared a new reasoning model.', 'Big news today...', 8::smallint, 'llama3.2:3b');
select content.save_summary((select id from content.stories where title like 'NVIDIA%'),
  'A cheaper GPU.', 'Script.', 2::smallint, 'llama3.2:3b');
select pg_temp.expect((select status from content.stories where title like 'OpenAI%') = 'picked', 'relevant story is picked');
select pg_temp.expect((select status from content.stories where title like 'NVIDIA%') = 'candidate', 'low relevance stays a candidate');
select pg_temp.expect((select count(*) from content.next_to_summarise(10)) = 0, 'daily budget and done summaries leave nothing');
select pg_temp.expect((select count(*) from content.events where kind = 'summarised') = 2, 'events recorded');

select content.record_summary_error((select id from content.stories where title like 'NVIDIA%'), 'bad JSON');
select pg_temp.expect((select summary_attempts from content.stories where title like 'NVIDIA%') = 2, 'failed attempt counted');
select content.mark_source((select id from content.sources where url = 'https://openai.com/news/rss.xml'), 'HTTP 404');
select pg_temp.expect((select last_error from content.sources where id = (select id from content.sources where url = 'https://openai.com/news/rss.xml')) = 'HTTP 404', 'source error kept');
select content.mark_source((select id from content.sources where url = 'https://openai.com/news/rss.xml'), null);
select pg_temp.expect((select last_error is null and last_fetched_at is not null from content.sources where id = (select id from content.sources where url = 'https://openai.com/news/rss.xml')),
  'source error cleared on success');

select pg_temp.expect_error($q$insert into content.stories (external_id, title) values ('x:1', 'direct')$q$, 'worker cannot write tables directly');
select pg_temp.expect_error($q$select public.content_admin_sources()$q$, 'worker cannot call admin functions');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- student
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect_error($q$select count(*) from content.stories$q$, 'student cannot read content tables');
select pg_temp.expect_error($q$select content.ingest_item(1, 'https://x.in/a', 'https://x.in/a', 'title here', null, now())$q$,
  'student cannot call worker functions');
select pg_temp.expect_error($q$select * from public.content_admin_stories('picked', 10)$q$, 'student cannot list stories');
select pg_temp.expect_error($q$select public.content_admin_add_story('A story', array['https://x.in/a'])$q$, 'student cannot add stories');
select pg_temp.reset_user();

set local role anon;
select pg_temp.expect_error($q$select * from public.content_admin_sources()$q$, 'anon cannot call admin functions');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- admin
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.content_admin_stories('picked', 10)) = 1, 'admin lists picked stories');
select pg_temp.expect((select item_count from public.content_admin_stories('picked', 10)) = 2, 'list shows item count');
select public.content_admin_set_story_status((select id from public.content_admin_stories('picked', 10)), 'dropped');
select pg_temp.expect((select count(*) from public.content_admin_stories('dropped', 10)) = 1, 'admin drops a story');
select pg_temp.expect_error($q$select public.content_admin_set_story_status(gen_random_uuid(), 'picked')$q$, 'unknown story rejected');
select pg_temp.expect_error($q$select public.content_admin_set_story_status((select id from public.content_admin_stories('candidate', 1)), 'posted')$q$,
  'invalid status rejected');

select public.content_admin_add_story('Hand-picked: Indian AI mission update', array['https://example.in/mission']);
select pg_temp.expect((select count(*) from public.content_admin_stories('picked', 10) where origin = 'manual') = 1, 'manual story is picked');
select pg_temp.expect_error($q$select public.content_admin_add_story('No links', array[]::text[])$q$, 'story needs a link');
select pg_temp.expect_error($q$select public.content_admin_add_story('Bad link', array['javascript:alert(1)'])$q$, 'non-web link rejected');

select public.content_admin_save_source(null, 'Test feed', 'https://example.com/feed.xml', 'rss', 4::smallint, true);
select pg_temp.expect((select count(*) from public.content_admin_sources() where url = 'https://example.com/feed.xml') = 1, 'admin adds a source');
select public.content_admin_save_source((select id from public.content_admin_sources() where url = 'https://example.com/feed.xml'),
  'Test feed', 'https://example.com/feed.xml', 'rss', 4::smallint, false);
select pg_temp.expect((select not enabled from public.content_admin_sources() where url = 'https://example.com/feed.xml'), 'admin disables a source');
select pg_temp.expect_error($q$select public.content_admin_save_source(null, 'Plain http', 'http://example.com/x', 'rss', 3::smallint, true)$q$,
  'source must be https');
select pg_temp.reset_user();

select pg_temp.expect((select count(*) from public.audit_log where action like 'content.%') = 4, 'admin actions are audited');

-- dropped stays dropped and the manual story goes first in the queue
select pg_temp.as_worker();
select pg_temp.expect(content.ingest_item((select id from content.sources where url = 'https://openai.com/news/rss.xml'), 'https://third.example.net/openai',
  'https://third.example.net/openai', 'OpenAI releases a new open-weight reasoning model today', null, now()) = 'clustered',
  'late copy joins the dropped story');
select pg_temp.reset_user();
select pg_temp.expect((select status from content.stories where title like 'OpenAI%') = 'dropped', 'dropped story stays dropped');
select pg_temp.as_worker();
select pg_temp.expect((select title from content.next_to_summarise(10) limit 1) like 'Hand-picked%', 'manual story is summarised first');
select pg_temp.reset_user();

rollback;
\echo 'ALL CONTENT TESTS PASSED'
