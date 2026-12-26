-- Standing daily work (migration 20261231200000, docs/automation/agents-24x7.md "Standing work"): learners' work first,
-- AI news and papers for the site after the owner's yes, Mira's lesson refresh, Sam's help notes, and the morning report.
-- Named 99_zzzz so it runs after 99_zzz.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;
create or replace function pg_temp.drop_tasks(_where text) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  execute 'delete from ops.task_events where task_id in (select id from ops.tasks where ' || _where || ')';
  execute 'delete from ops.tasks where ' || _where;
  set local session_replication_role = origin;
end $$;
create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

update ops.agents set enabled = true, stopped_at = null, waiting_on = null where built;
update ops.settings set stopped_at = null where true;
select pg_temp.drop_tasks($w$state in ('queued', 'running')$w$);

-- Settings: more news, papers on, post drafting on.
select pg_temp.expect((select stories_per_day = 12 from content.settings), 'twelve news write-ups a day');
select pg_temp.expect((select enabled and per_day = 3 from content.research_settings), 'three AI papers a day');

-- 1. Learners' work first.
select ops.task_create('support.notes', '{"standing": true, "count": 3, "courses": [], "existing": []}', null, 'sw-standing') as standing_id \gset
select ops.task_create('intake.help', '{"subject":"Help","body":"I cannot sign in","ticket_id":"00000000-0000-4000-8000-0000000000aa"}', null, 'sw-learner') as learner_id \gset
select ops.task_create('support.reply', '{"x": 1}', null, 'sw-learner-reply') as reply_id \gset
select pg_temp.expect((select array_agg(c.id) from ops.task_claim('support-desk', 5) c) = array[:reply_id::bigint, :standing_id::bigint],
  'the help desk takes the learner''s reply before its standing work, though the standing task is older');
select pg_temp.drop_tasks($w$idem_key like 'sw-%'$w$);

-- The fast lane starts for a learner, not for standing work.
select ops.task_create('support.notes', '{"standing": true, "count": 3, "courses": [], "existing": []}', null, 'sw-standing-2');
insert into ops.beats (key, ok, last_at, last_ok_at) values ('route:hub-private', true, now(), now())
on conflict (key) do update set ok = true, last_at = now(), last_ok_at = now();
select pg_temp.expect(not (ops.clock_tick() ->> 'work')::boolean, 'standing work alone does not start the fast lane');
select pg_temp.drop_tasks($w$idem_key like 'sw-%'$w$);

-- 2. News and papers for the site.
insert into content.stories (id, external_id, title, summary, status, origin, score, source_urls, summarised_at) values
  ('30000000-0000-4000-8000-000000000001', 'sw:1', 'A new open model', 'A lab released an open model. It matters because...', 'picked', 'feed', 5, '{https://example.com/a}', now()),
  ('30000000-0000-4000-8000-000000000002', 'arxiv:2612.00001', 'A paper on agents', 'The paper shows agents can plan better when...', 'picked', 'research', 4, '{https://arxiv.org/abs/2612.00001}', now()),
  ('30000000-0000-4000-8000-000000000003', 'sw:3', 'Not written up yet', null, 'candidate', 'feed', 9, '{}', null);
select pg_temp.drop_tasks($w$idem_key = 'site-digest:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')$w$);
select pg_temp.expect(ops.scan_site_digest() = case when extract(hour from now() at time zone 'Asia/Kolkata') >= 9 then 1 else 0 end,
  'one site item a day, from 09:00 IST');
-- Make the day's item regardless of the hour the test runs at.
select ops.task_create('site.publish', jsonb_build_object(
  'owner_brief', jsonb_build_object('title', 'AI news for the site', 'summary', 'Two write-ups.', 'risk', 'low'),
  'items', jsonb_build_array(jsonb_build_object('id', '30000000-0000-4000-8000-000000000001', 'kind', 'news'),
                             jsonb_build_object('id', '30000000-0000-4000-8000-000000000002', 'kind', 'paper'),
                             jsonb_build_object('id', '30000000-0000-4000-8000-000000000003', 'kind', 'news'))), null, 'sw-site') as site_id \gset
select pg_temp.expect((select count(*) = 0 from public.site_feed()), 'nothing is on the site before the owner says yes');
select pg_temp.expect(((ops.effect_site_publish(:site_id, '{"items":[{"id":"30000000-0000-4000-8000-000000000002"}]}')) ->> 'published')::int = 1,
  'an edited approval publishes only the items it kept');
select pg_temp.expect(((ops.effect_site_publish(:site_id, null)) ->> 'published')::int = 1,
  'a plain approval publishes the rest, never a story without a write-up, never twice');
select pg_temp.expect((select count(*) = 2 from public.site_feed()) and (select count(*) = 1 from public.site_feed('paper'))
                  and (select headline = 'A paper on agents' from public.site_feed('paper')),
  'the site lists news and papers, each in its own section');
set local role anon;
select pg_temp.expect((select count(*) = 2 from public.site_feed()), 'visitors can read it');
reset role;
select pg_temp.expect(ops.scan_site_digest() = 0, 'and nothing published is offered again');

-- 3. Mira's lesson refresh.
delete from learn.drafts where true;
select pg_temp.expect((select n between 1 and 5 from (select learn.draft_refresh(5) as n) x), 'Mira drafts a refresh for published courses');
select pg_temp.expect((select bool_and(kind = 'notes' and status = 'queued' and brief like 'Daily refresh:%') from learn.drafts),
  'as notes drafts for the Course builder');
select pg_temp.expect((select count(*) = count(distinct course_id) from learn.drafts), 'one lesson per course');
select pg_temp.expect(learn.draft_refresh(5) = 0, 'once a day per course, and never the same lesson again within 30 days');
update ops.agents set enabled = false where key = 'course-assistant';
delete from learn.drafts where true;
select pg_temp.expect(learn.draft_refresh(5) = 0, 'nothing while Mira is switched off');
update ops.agents set enabled = true where key = 'course-assistant';

-- 4. Sam's help notes.
select pg_temp.drop_tasks($w$type in ('support.notes', 'help.notes')$w$);
select pg_temp.expect(ops.help_notes_queue() = 1, 'one help-note task a day');
select pg_temp.expect((select input ->> 'standing' = 'true' and jsonb_array_length(input -> 'courses') >= 1
                         from ops.tasks where type = 'support.notes'), 'standing work, with the published courses');
select pg_temp.expect(ops.help_notes_queue() = 0, 'once a day');
select ops.task_create('help.notes', jsonb_build_object(
  'owner_brief', jsonb_build_object('title', 'New help notes', 'summary', 'Three notes.', 'risk', 'low'),
  'notes', jsonb_build_array(
    jsonb_build_object('key', 'free-courses', 'question', 'Are there free courses?', 'answer', 'Yes: Intro to LLM Engineering is free to start.'),
    jsonb_build_object('key', 'Bad Key!', 'question', 'x', 'answer', 'This one has a bad key and is skipped.'),
    jsonb_build_object('key', 'too-short', 'question', 'x', 'answer', 'short'))), null, 'sw-notes') as notes_id \gset
select pg_temp.expect(((ops.effect_help_notes_save(:notes_id, null)) ->> 'saved')::int = 1, 'approving saves the good notes only');
select pg_temp.expect((select written_by = 'owner' and value ->> 'text' like 'Q: Are there free courses?%'
                         from ops.memory where scope = 'dept:student-success' and key = 'faq.free-courses'),
  'as the owner''s help notes, which the help desk answers from');
select pg_temp.expect(ops.help_notes_queue() = 0, 'no new batch while one waits for you');

-- The day plan and the morning report.
select pg_temp.drop_tasks($w$type in ('support.notes', 'help.notes')$w$);
select pg_temp.expect((select p ? 'refresh' and p ? 'help_notes' from (select ops.plan_day() p) x), 'the day plan queues the standing work');
select ops.run_start('support-desk', 'support-reply') as run_id \gset
select ops.run_finish(:run_id, true, 4, null);
select ops.morning_report((now() at time zone 'Asia/Kolkata')::date + 40, ops.plan_day()) as rid \gset
create temp table sec as
  select s ->> 'label' as label, s ->> 'text' as text from ops.tasks t, jsonb_array_elements(t.input -> 'sections') s where t.id = :rid;
select pg_temp.expect((select text like '%(Help desk): 1 run(s), 4 item(s) done%' from sec where label = 'Every agent, last 24 hours'),
  'each agent''s line says what it finished');
select pg_temp.expect((select text like '%Standing work: % lesson refresh draft(s) for Mira, % help-note batch(es) for Sam.%'
                          and text like '%AI news and papers: %, 2 on the site, %'
                         from sec where label = 'Today''s plan'), 'and the day''s standing work and the news page');

do $$ begin raise notice 'STANDING WORK TESTS PASSED'; end $$;
rollback;
