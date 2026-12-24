-- The approval desk's stop switch (docs/automation/approval-desk.md) for the step R4 agents that send things out
-- (docs/automation/r4-agents.md). Asked for by Rishi on 2026-12-24 ("Yes, add it").
--
-- While the stop switch is on (ops.settings.stopped_at, set by /stop or on Admin > Agent team):
-- * Comment replies you approved are not posted: tasks of types marked `leaves` (community.post) stay queued and
--   no agent picks them up. A reply already being posted finishes.
-- * Agent emails stay in the outbox: the newsletter, course suggestions to new sign-ups and instructor checklists
--   (notify.held). The email sender skips them until the switch is off; then they go as queued.
-- Approving still works while stopped (it is your own act); only the sending waits. Drafting, checks and reports go on.
-- Emails people ask for themselves (sign-up confirmation, welcome, help answers) are not held.
-- Idempotent: safe to re-run.

alter table ops.task_types add column if not exists leaves boolean not null default false;
update ops.task_types set leaves = (key in ('community.post')) where leaves is distinct from (key in ('community.post'));

create or replace function ops.task_claim(_agent text, _limit integer default 5)
returns table (id bigint, type text, input jsonb, attempts smallint, parent_id bigint, root_id bigint)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform set_config('ops.actor', 'agent:' || _agent, true);
  update ops.tasks t
     set state = case when t.attempts >= y.max_attempts then 'failed' else 'queued' end,
         lease_until = null,
         error = 'the claim ran out before the agent finished'
    from ops.task_types y
   where y.key = t.type and y.agent = _agent and t.state = 'running' and t.lease_until < now();
  return query
    with picked as (
      select t.id
        from ops.tasks t join ops.task_types y on y.key = t.type
       where y.agent = _agent and t.state = 'queued'
         -- The stop switch: work that leaves the academy waits while it is on.
         and not (y.leaves and ops.stopped())
       order by t.id
       limit greatest(1, least(coalesce(_limit, 5), 50))
         for update of t skip locked
    )
    update ops.tasks t
       set state = 'running', attempts = t.attempts + 1,
           lease_until = now() + make_interval(secs => (select y.lease_seconds from ops.task_types y where y.key = t.type))
      from picked
     where t.id = picked.id
    returning t.id, t.type, t.input, t.attempts, t.parent_id, t.root_id;
end$$;


create or replace function ops.tasks_pending()
returns table (agent text, queued integer)
language sql stable security definer
set search_path = ''
as $$
  select a.key, count(t.id)::int
    from ops.agents a
    join ops.task_types y on y.agent = a.key
    left join ops.tasks t on t.type = y.key and (t.state = 'queued' or (t.state = 'running' and t.lease_until < now()))
                           and not (y.leaves and ops.stopped())
   where a.built and a.enabled and a.stopped_at is null
   group by a.key
   order by a.key;
$$;


-- Agent emails that wait while the stop switch is on. The email sender asks before it claims a row.
create or replace function notify.held(_template text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select _template in ('newsletter', 'admissions_suggestion', 'instructor_checklist') and ops.stopped();
$$;

revoke execute on all functions in schema ops from public, anon, authenticated;
revoke execute on function notify.held(text) from public, anon, authenticated;
grant execute on function notify.held(text) to notifications_service;
grant execute on function ops.task_claim(text, integer), ops.tasks_pending() to content_service;
