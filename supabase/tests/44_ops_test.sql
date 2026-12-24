-- Agent team stage S1 (orchestrator): agent switches, runs and auto-stop, inbox, digest, review-mail hand-over, access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'ops-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000e2', 'ops-student@test.in', '{}');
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

-- Start from a clean slate for the counts this file checks.
delete from content.brand_posts;
delete from content.videos;
delete from public.payouts;
delete from public.assignment_submissions;
update content.brand_channels set enabled = false, last_error = null, token_expires_on = null;
update content.video_settings set instagram_enabled = false, youtube_enabled = false, last_error = null, youtube_last_error = null;
update ops.agents set enabled = true, stopped_at = null, consecutive_failures = 0, last_error = null;
-- The unbuilt-agent checks below use the Community manager; R4 builds it, so mark it unbuilt for this test only.
update ops.agents set built = false where key = 'community';

select pg_temp.expect((select count(*) = 26 from ops.agents), 'the whole team is listed (26 agents in 7 departments)');
select pg_temp.expect((select not digest_enabled and digest_replaces_review_mail from ops.settings),
  'digest starts switched off, set to replace the review emails once on');

-- Runs: a built, enabled agent gets a run id; unbuilt and unknown agents don't run.
select pg_temp.as_worker();
create temp table r1 as select ops.run_start('scout', 'ingest') as id;
select pg_temp.expect((select id is not null from r1), 'worker starts a run for an enabled agent');
select ops.run_finish((select id from r1), true, 12, null);
select pg_temp.expect(ops.run_start('community', 'community-inbox') is null, 'an agent that is not built yet does not run');
select pg_temp.expect_error($q$select ops.run_start('nobody', 'x-job')$q$, 'unknown agent is refused');
select pg_temp.expect_error($q$select * from ops.agents$q$, 'worker cannot read the ops tables directly');
select pg_temp.expect_error($q$select * from public.ops_admin_team()$q$, 'worker cannot call admin functions');
select pg_temp.reset_user();
select pg_temp.expect((select ok and items = 12 and finished_at is not null from ops.agent_runs where id = (select id from r1)),
  'run is recorded with its item count');
select pg_temp.expect((select last_ok_at is not null and consecutive_failures = 0 from ops.agents where key = 'scout'),
  'agent shows its last good run');

-- Three failures in a row stop the agent; it then skips its jobs.
select pg_temp.as_worker();
select ops.run_finish(ops.run_start('publisher', 'brand-publish'), false, null, 'token expired');
select ops.run_finish(ops.run_start('publisher', 'brand-publish'), false, null, 'token expired');
select pg_temp.reset_user();
select pg_temp.expect((select stopped_at is null and consecutive_failures = 2 from ops.agents where key = 'publisher'),
  'two failures do not stop the agent');
select pg_temp.as_worker();
select ops.run_finish(ops.run_start('publisher', 'video-publish'), false, null, repeat('x', 900));
select pg_temp.expect(ops.run_start('publisher', 'brand-publish') is null, 'a stopped agent skips its jobs');
select pg_temp.reset_user();
select pg_temp.expect((select stopped_at is not null and char_length(last_error) = 500 from ops.agents where key = 'publisher'),
  'third failure in a row stops the agent; error is cut to 500 characters');
select ops.run_finish((select max(id) from ops.agent_runs), true);
select pg_temp.expect((select stopped_at is not null and consecutive_failures = 3 from ops.agents where key = 'publisher'),
  'finishing an already finished run changes nothing');

-- Inbox.
insert into content.brand_posts (platform, slot_at, scheduled_for, kind, body, status) values
  ('linkedin', now() + interval '1 day', now() + interval '1 day', 'tip', 'A tip worth sharing today.', 'review'),
  ('instagram', now() + interval '2 day', now() + interval '2 day', 'tip', 'Another tip worth sharing.', 'review'),
  ('linkedin', now() - interval '1 day', now() - interval '1 day', 'tip', 'An old tip that went stale.', 'review'),
  ('instagram', now() - interval '2 day', now() - interval '2 day', 'tip', 'A tip that failed to post.', 'failed');
update content.brand_channels set enabled = true, token_expires_on = (now() at time zone 'Asia/Kolkata')::date + 3
 where platform = 'linkedin';
insert into public.payouts (affiliate_id, amount_paise, upi_id)
  values ('00000000-0000-0000-0000-0000000000e2', 50000, 'student@upi');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
create temp table ib as select * from public.ops_admin_inbox();
select pg_temp.reset_user();
select pg_temp.expect((select count = 2 from ib where key = 'brand-review'), 'inbox counts posts to approve, not past ones');
select pg_temp.expect((select count = 1 and kind = 'approve' and href = '/admin/referrals' from ib where key = 'payouts'),
  'inbox lists payout requests for approval');
select pg_temp.expect((select count = 1 from ib where key = 'posts-failed'), 'inbox shows failed posts');
select pg_temp.expect((select count = 1 from ib where key = 'tokens-ending'), 'inbox warns about a sign-in ending within 7 days');
select pg_temp.expect((select count = 1 and href = '/admin/team' from ib where key = 'agents-stopped'), 'inbox shows the stopped agent');
select pg_temp.expect(not exists (select 1 from ib where key in ('video-review', 'grading', 'youtube-failed')),
  'empty kinds are left out');
select pg_temp.expect((select string_agg(kind, ',' order by ord) from (select kind, row_number() over () ord from ib) x)
  ~ '^(approve,)+(problem,?)+$', 'approvals come first, problems last');

-- Access.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_error($q$select * from public.ops_admin_inbox()$q$, 'a student cannot read the inbox');
select pg_temp.expect_error($q$select public.ops_admin_set_agent('scout', false)$q$, 'a student cannot switch agents');
select pg_temp.expect_error($q$select public.ops_admin_save_settings(true, true)$q$, 'a student cannot change the digest');
select pg_temp.expect_error($q$select * from ops.agents$q$, 'a student cannot read the ops tables');
select pg_temp.expect_error($q$select ops.run_start('scout', 'ingest')$q$, 'a student cannot start runs');
select pg_temp.reset_user();
set local role anon;
select pg_temp.expect_error($q$select * from public.ops_admin_team()$q$, 'anon cannot read the team');
select pg_temp.reset_user();

-- Admin switches.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.ops_admin_set_agent('publisher', true);
select pg_temp.expect_error($q$select public.ops_admin_set_agent('community', true)$q$, 'an agent that is not built cannot be switched');
select pg_temp.expect_error($q$select public.ops_admin_set_agent('nobody', true)$q$, 'unknown agent is refused');
select public.ops_admin_set_agent('scout', false);
select pg_temp.expect((select count(*) = 26 from public.ops_admin_team()), 'admin sees the whole team');
select pg_temp.expect((select runs_7d = 3 and failed_7d = 3 from public.ops_admin_team() where key = 'publisher'),
  'team page counts runs and failures of the last 7 days');
select pg_temp.expect((select count(*) = 3 from public.ops_admin_runs('publisher', 10)), 'admin sees recent runs');
select pg_temp.reset_user();
select pg_temp.expect((select stopped_at is null and consecutive_failures = 0 and enabled from ops.agents where key = 'publisher'),
  'turning a stopped agent back on clears the stop');
select pg_temp.as_worker();
select pg_temp.expect(ops.run_start('scout', 'ingest') is null, 'a paused agent skips its jobs');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 from public.audit_log where action = 'ops.agent_switched'), 'agent switches are audited');

-- Digest: off = nothing; on = one email per admin per IST day, and the review emails step aside.
select pg_temp.as_worker();
select pg_temp.expect(ops.send_digest() = 0, 'digest sends nothing while switched off');
select pg_temp.expect(content.brand_notify_review() >= 1, 'review email still goes while the digest is off');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.ops_admin_save_settings(true, true);
select pg_temp.expect((select digest_enabled from public.ops_admin_settings()), 'admin turns the digest on');
select pg_temp.reset_user();

delete from notify.outbox where template in ('brand_review_ready', 'video_review_ready', 'ops_daily_digest');
select pg_temp.as_worker();
select pg_temp.expect(ops.send_digest() = 1, 'digest queued for the one admin');
select pg_temp.expect(ops.send_digest() = 1, 'a second run the same day is allowed');
select pg_temp.expect(content.brand_notify_review() = 0, 'post review email steps aside while the digest covers it');
select pg_temp.expect(content.video_notify_review() = 0, 'video review email steps aside while the digest covers it');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where template = 'ops_daily_digest'),
  'but only one digest email per admin per day');
select pg_temp.expect((select recipient = 'ops-admin@test.in'
    and jsonb_array_length(payload -> 'items') >= 4
    and payload -> 'stopped' = '[]'::jsonb
  from notify.outbox where template = 'ops_daily_digest'), 'digest carries the inbox lines and no stopped agents');
select pg_temp.expect((select last_digest_on = (now() at time zone 'Asia/Kolkata')::date from ops.settings), 'digest date recorded');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.ops_admin_save_settings(true, false);
select pg_temp.reset_user();
select pg_temp.as_worker();
select pg_temp.expect(content.brand_notify_review() = 1, 'review emails come back when the owner wants both');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 from public.audit_log where action = 'ops.settings_saved'), 'settings changes are audited');

rollback;
\echo 'ALL OPS TESTS PASSED'
