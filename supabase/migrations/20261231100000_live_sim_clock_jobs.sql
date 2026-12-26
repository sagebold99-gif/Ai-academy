-- 3-day live simulation (docs/testing/live-sim.md): let the academy's clock start its four daily runs on time.
-- GitHub started the 09:00 IST run 53 minutes late on 2026-12-25 and skipped the 19:10 one. The clock already starts
-- the other scheduled jobs with workflow_dispatch; times are IST like the other daily jobs. GitHub's own schedule
-- stays as a fallback, and the harness skips a slot that already ran. After the test:
--   update ops.clock_jobs set enabled = false where key like 'live-sim-%';
insert into ops.clock_jobs (key, workflow, inputs, every_minutes, daily_at, weekday, needs) values
  ('live-sim-morning', 'live-sim.yml', '{"mode":"full"}', null, '09:00', null, null),
  ('live-sim-midday',  'live-sim.yml', '{"mode":"full"}', null, '13:00', null, null),
  ('live-sim-class',   'live-sim.yml', '{"mode":"full"}', null, '19:10', null, null),
  ('live-sim-evening', 'live-sim.yml', '{"mode":"full"}', null, '22:00', null, null)
on conflict (key) do nothing;
