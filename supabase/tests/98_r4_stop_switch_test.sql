-- The approval desk's stop switch holds the step R4 agents that send things out: approved comment replies are not
-- picked up for posting, and agent emails stay in the outbox. Everything else goes on.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;

delete from ops.tasks;
update ops.settings set stopped_at = null where id;
update ops.agents set built = true, enabled = true, stopped_at = null where key = 'community';

select pg_temp.expect((select leaves from ops.task_types where key = 'community.post'), 'posting a comment reply leaves the academy');
-- support.answer (20270108000000) sends a routine help reply, so it waits while everything is stopped too.
select pg_temp.expect((select array_agg(key order by key) = '{community.post,support.answer}' from ops.task_types where leaves), 'so does a routine help reply, and nothing else is marked so');

-- Two tasks for the Community manager: one that posts, one that only sorts.
select ops.task_create('community.post', '{"platform":"youtube","comment_id":"c1","text":"Thanks!"}'::jsonb, null, 'stop-test:post');
select ops.task_create('community.sort', '{"platform":"youtube","comment_id":"c2","text":"Hi"}'::jsonb, null, 'stop-test:sort');

update ops.settings set stopped_at = now() where id;
select pg_temp.expect(ops.stopped(), 'the stop switch is on');
select pg_temp.expect((select queued = 1 from ops.tasks_pending() where agent = 'community'), 'only the sorting task counts as waiting');
create temp table claimed as select type from ops.task_claim('community', 10);
select pg_temp.expect((select array_agg(type) = '{community.sort}' from claimed), 'the agent gets the sorting task but not the post');
select pg_temp.expect((select state = 'queued' from ops.tasks where idem_key = 'stop-test:post'), 'the post stays queued');

select pg_temp.expect(notify.held('newsletter') and notify.held('admissions_suggestion') and notify.held('instructor_checklist'),
  'agent emails are held');
select pg_temp.expect(not notify.held('welcome') and not notify.held('help_answered') and not notify.held('newsletter_confirm'),
  'emails people asked for are not');

update ops.settings set stopped_at = null where id;
select pg_temp.expect(not notify.held('newsletter'), 'with the switch off nothing is held');
select pg_temp.expect((select count(*) = 1 from ops.task_claim('community', 10) where type = 'community.post'), 'and the post is picked up');

\echo R4 STOP SWITCH TESTS PASSED
rollback;
