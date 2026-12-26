-- Research Shorts R2: topics, papers, queueing a research story + video, admin settings and topics, access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'research-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000d2', 'research-student@test.in', '{}');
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

select pg_temp.expect((select enabled and per_day = 3 from content.research_settings), 'research videos are on, 3 a day (standing work, 20261231200000)');
-- The rest of this test starts from the original settings.
update content.research_settings set enabled = false, per_day = 1 where id;
select pg_temp.expect((select count(*) from content.research_topics where enabled) = 8, 'eight starting topics');

-- ----------------------------------------------------------------- worker
select pg_temp.as_worker();
select pg_temp.expect((content.research_config() ->> 'enabled')::boolean = false, 'worker reads the settings');
select pg_temp.expect(jsonb_array_length(content.research_config() -> 'topics') = 8, 'worker reads the topics');

create temp table t_ids (k text primary key, v uuid) on commit drop;
grant all on t_ids to content_service;
insert into t_ids values ('p1', content.research_add_paper('2612.02851', 'rag', 'LLM-Compiled Wiki vs. Vector RAG',
  'We compare a compiled wiki with vector RAG on 100 classroom questions.', array['Brian Wright'], '2026-12-01', 4, 7.5));
select pg_temp.expect((select v from t_ids where k = 'p1') is not null, 'paper stored');
select pg_temp.expect(content.research_add_paper('2612.02851', 'rag', 'Again', 'The same paper a second time, longer text.',
  '{}', '2026-12-01', 0, 0) is null, 'the same paper is not stored twice');
select pg_temp.expect((select array_agg(x) from content.research_seen(array['2612.02851', '2612.99999']) x) = array['2612.02851'],
  'seen lists stored papers only');
select pg_temp.expect_error($q$select content.research_add_paper('bad-id', 'rag', 'Title', 'An abstract that is long enough.', '{}', '2026-12-01', 0, 0)$q$,
  'arXiv id format is checked');
select pg_temp.expect_error($q$select content.research_queue((select v from t_ids where k = 'p1'), '"nope"'::jsonb, 'cap', 'say', 'm')$q$,
  'a plan must be an object with scenes');

insert into t_ids values ('v1', content.research_queue((select v from t_ids where k = 'p1'),
  '{"headline":"Is RAG the best way to build an AI tutor?","scenes":[{"kind":"hook","say":"x","headline":"y"}],"caption":"c"}'::jsonb,
  'Compiling a course into a wiki beat RAG.', 'Most AI tutors use RAG.', 'hub-long'));
select pg_temp.expect((select status from content.videos where id = (select v from t_ids where k = 'v1')) = 'queued', 'video queued');
select pg_temp.expect((select s.origin = 'research' and s.status = 'picked' and s.source_urls = array['https://arxiv.org/abs/2612.02851']
                         from content.stories s join content.videos v on v.story_id = s.id where v.id = (select v from t_ids where k = 'v1')),
  'research story is picked, with the arXiv link');
select pg_temp.expect((select status from content.papers where arxiv_id = '2612.02851') = 'queued', 'paper marked queued');
select pg_temp.expect((content.research_config() ->> 'queued_today')::int = 1, 'one queued today');
select pg_temp.expect((content.research_config() -> 'topics' -> -1 ->> 'id') = 'rag', 'the topic just used goes to the back');
select pg_temp.expect((select topic_label = 'RAG and retrieval' and plan ->> 'headline' like 'Is RAG%'
                         from content.research_for_story((select story_id from content.videos where id = (select v from t_ids where k = 'v1')))),
  'render job gets the plan and the topic label');
select pg_temp.expect_error($q$select content.research_queue((select v from t_ids where k = 'p1'), '{"scenes":[]}'::jsonb, 'c', 's', 'm')$q$,
  'a paper is queued once');
select pg_temp.expect(content.video_queue_picked() = 0, 'news auto-queue does not pick research stories again');

insert into t_ids values ('p2', content.research_add_paper('2612.16400', 'agents', 'B-MEM', 'Belief-grounded skill use for agents.', '{}', '2026-12-10', 0, 1));
select content.research_failed((select v from t_ids where k = 'p2'), 'numbers not in the paper: 77.7');
select pg_temp.expect((select status = 'failed' and last_error like 'numbers%' from content.papers where arxiv_id = '2612.16400'), 'failed plan is kept with its reason');
select pg_temp.expect_error($q$update content.research_settings set enabled = true$q$, 'worker cannot change settings');
select pg_temp.reset_user();

-- ----------------------------------------------------------------- admin
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_error($q$select public.content_admin_research()$q$, 'students cannot read research admin');
select pg_temp.expect_error($q$select public.content_admin_research_save_settings(true, 1::smallint, 10::smallint)$q$, 'students cannot change settings');
select pg_temp.expect_error($q$select * from content.papers$q$, 'students cannot read papers');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect(jsonb_array_length(public.content_admin_research() -> 'papers') = 2, 'admin sees the papers');
select pg_temp.expect((select x ->> 'video_status' from jsonb_array_elements(public.content_admin_research() -> 'papers') x
                        where x ->> 'arxiv_id' = '2612.02851') = 'queued', 'admin sees the video status of a paper');
select public.content_admin_research_save_settings(true, 2::smallint, 7::smallint);
select pg_temp.expect((public.content_admin_research() -> 'settings' ->> 'per_day')::int = 2, 'settings saved');
select pg_temp.expect_error($q$select public.content_admin_research_save_settings(true, 5::smallint, 7::smallint)$q$, 'at most 3 a day');
select public.content_admin_research_save_topic('quantum', 'Quantum ML', array['quant-ph', 'cs.LG', 'cs.LG'], array['quantum', ' '], true);
select pg_temp.expect((select x -> 'categories' = '["cs.LG", "quant-ph"]'::jsonb and x -> 'keywords' = '["quantum"]'::jsonb
                         from jsonb_array_elements(public.content_admin_research() -> 'topics') x where x ->> 'id' = 'quantum'),
  'topic added, duplicates and blanks removed');
select public.content_admin_research_save_topic('quantum', 'Quantum machine learning', array['quant-ph'], array['quantum'], false);
select pg_temp.expect((select x ->> 'label' = 'Quantum machine learning' and not (x ->> 'enabled')::boolean
                         from jsonb_array_elements(public.content_admin_research() -> 'topics') x where x ->> 'id' = 'quantum'), 'topic edited');
select pg_temp.expect_error($q$select public.content_admin_research_save_topic('Bad Id', 'x', array['cs.LG'], array['k'], true)$q$, 'topic id format is checked');
select pg_temp.expect_error($q$select public.content_admin_research_save_topic('ok-id', 'Label', array['not a category'], array['k'], true)$q$, 'category format is checked');
select pg_temp.expect_error($q$select public.content_admin_research_save_topic('ok-id', 'Label', array['cs.LG'], array['say "hi"'], true)$q$, 'quotes are not allowed in keywords');
select pg_temp.reset_user();

select pg_temp.expect((select count(*) from public.audit_log where action in ('content.research_settings_saved', 'content.research_topic_saved')) = 3,
  'admin changes are audited');

rollback;
\echo RESEARCH TESTS PASSED
