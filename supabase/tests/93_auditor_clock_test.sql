-- The Auditor runs from the clock's tick once a day at 09:00 IST, as the Auditor's own run, and only while it is on.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;

delete from ops.tasks;
update ops.settings set last_audit = null, last_audit_at = null where id;
update ops.agents set enabled = true, stopped_at = null, consecutive_failures = 0 where key = 'auditor';
delete from ops.agent_runs where agent_key = 'auditor';

select pg_temp.expect(not (select enabled from ops.clock_jobs where key = 'audit'), 'the clock no longer starts the GitHub audit job');

-- A tick runs the audit when today's has not happened.
select ops.clock_tick(false, false);
select pg_temp.expect((select last_audit_at is not null from ops.settings), 'the first tick runs the audit, with no GitHub token');
select pg_temp.expect((select count(*) = 1 and bool_and(ok) and bool_and(job = 'audit') from ops.agent_runs where agent_key = 'auditor'),
  'and records it as the Auditor''s run');
select pg_temp.expect((select last_ok_at is not null from ops.agents where key = 'auditor'), 'the Auditor shows when it last ran');
select pg_temp.expect((select (last_audit ? 'agents_on_not_built') and (last_audit ? 'outward_waiting') from ops.settings),
  'the result also reports agents on but not built and work waiting for you');

-- Not again until the next 09:00 IST slot.
select ops.clock_tick(false, false);
select pg_temp.expect((select count(*) = 1 from ops.agent_runs where agent_key = 'auditor'), 'a second tick the same day does not audit again');
select pg_temp.expect(ops.audit_if_due() is null, 'nothing is due');

-- An audit older than the last slot is due again (the clock was down, or it is a new day).
update ops.settings set last_audit_at = now() - interval '25 hours' where id;
select pg_temp.expect(ops.audit_if_due() is not null, 'a missed day is audited on the next tick');

-- Switched off: nothing runs and nothing is recorded.
update ops.settings set last_audit_at = null where id;
update ops.agents set enabled = false where key = 'auditor';
select pg_temp.expect(ops.audit_if_due() is null and (select last_audit_at is null from ops.settings), 'an Auditor that is off does not run');
update ops.agents set enabled = true, stopped_at = now() where key = 'auditor';
select pg_temp.expect(ops.audit_if_due() is null, 'nor one that stopped');

\echo AUDITOR ON THE CLOCK TESTS PASSED
rollback;
