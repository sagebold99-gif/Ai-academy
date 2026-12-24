-- =============================================================================
-- Agent team step R4, part W1: platform operations and finance (docs/automation/r4-agents.md).
--
-- * Trust and safety (trust-safety)  safety.screen sits in the help-ticket chain between the Dispatcher and the Help
--                                    desk (only while the agent is on). Code rules hide personal data and flag spam,
--                                    abuse and self-harm, then a hub-private model picks a label from a fixed list.
--                                    A flagged ticket becomes safety.hold for the superadmin: Approve closes the
--                                    ticket with no email, Send back lets the Help desk draft a reply with the note.
-- * Ops and reliability (reliability) weekly health facts -> owner.report when something is wrong.
-- * Compliance officer (compliance)   weekly billing settings, GST maths, invoice numbering, consent facts (and the
--                                    policy pages over HTTP in the worker) -> owner.report when something is wrong.
-- * Sales and finance clerk (finance-clerk) daily money facts: paid orders with no invoice, stuck orders and payment
--                                    events, direct UPI orders to confirm, the GST export, a payout batch suggestion
--                                    -> owner.report. It never marks money as received or paid.
--
-- The agents are marked built but stay off until the superadmin switches them on. Nothing here reaches a person:
-- the only new outward type (safety.hold) closes a ticket without sending anything. Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Agents: built, never switched on here
-- ---------------------------------------------------------------------------
update ops.agents
   set enabled = case when built then enabled else false end, built = true
 where key in ('trust-safety', 'reliability', 'compliance', 'finance-clerk');

update ops.agents a set job = d.job, route = d.route
  from (values
    ('trust-safety',  'Screens help tickets before the Help desk: hides personal data, holds spam, abuse and self-harm for you.', 'hub-private'),
    ('reliability',   'Weekly health check: failing jobs and agents, lost emails, backups, sign-ins and tokens that end soon.', null),
    ('compliance',    'Weekly: billing details, GST maths and invoice numbers, email consent and the policy pages.', null),
    ('finance-clerk', 'Daily: payments to match, invoices missing, the GST export and payout batches. Never marks money paid.', null)
  ) as d (key, job, route)
 where a.key = d.key;

-- ---------------------------------------------------------------------------
-- Trust and safety: the outward hold's effect
-- ---------------------------------------------------------------------------
-- Approving a hold closes the ticket without an answer and sends nothing. A ticket a person already answered or
-- closed stays as it is.
create or replace function ops.effect_safety_close(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _ticket uuid;
  _n integer;
begin
  select (t.input ->> 'ticket_id')::uuid into _ticket from ops.tasks t where t.id = _task;
  if _ticket is null then
    raise exception 'This hold names no ticket.' using errcode = '22023';
  end if;
  update ops.tickets set status = 'closed', updated_at = now()
   where id = _ticket and status = 'open';
  get diagnostics _n = row_count;
  return jsonb_build_object('ticket_closed', _n > 0, 'emailed', false);
end$$;

-- ---------------------------------------------------------------------------
-- Task types
-- ---------------------------------------------------------------------------
insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds, description, effect) values
  ('safety.screen',     'platform-ops', 'trust-safety',  false, '{support.reply,safety.hold}', '{}', '{}', 3, 300,
   'Trust and safety screens a help ticket: personal data hidden, spam, abuse and self-harm held for the superadmin.', null),
  ('safety.hold',       'platform-ops', null,            true,  '{}',                          '{}', '{}', 1, 600,
   'A help ticket held by Trust and safety. Approving closes it with no email; Send back lets the Help desk reply.',
   'effect_safety_close'),
  ('reliability.check', 'platform-ops', 'reliability',   false, '{owner.report}',              '{}', '{}', 3, 300,
   'The weekly health check: findings go to the superadmin as a report.', null),
  ('compliance.check',  'finance',      'compliance',    false, '{owner.report}',              '{}', '{}', 3, 300,
   'The weekly compliance check: billing details, GST maths, invoice numbers, consent and policy pages.', null),
  ('finance.check',     'finance',      'finance-clerk', false, '{owner.report}',              '{}', '{}', 3, 300,
   'The daily finance check: payments to match, missing invoices, the GST export and a payout batch suggestion.', null)
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      memory_read = excluded.memory_read, memory_write = excluded.memory_write, max_attempts = excluded.max_attempts,
      lease_seconds = excluded.lease_seconds, description = excluded.description, effect = excluded.effect;
update ops.task_types set revise_type = 'support.reply' where key = 'safety.hold';

-- The Dispatcher may hand a ticket to Trust and safety (it does so only while that agent is on).
update ops.task_types
   set handoffs = (select array_agg(distinct h order by h) from unnest(handoffs || '{safety.screen}'::text[]) h)
 where key = 'intake.help' and not ('safety.screen' = any (handoffs));

-- ---------------------------------------------------------------------------
-- Ops and reliability: weekly facts
-- ---------------------------------------------------------------------------
create or replace function ops.scan_reliability()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _key text := 'reliability:' || to_char(now() at time zone 'Asia/Kolkata', 'IYYY-"W"IW');
  _today date := (now() at time zone 'Asia/Kolkata')::date;
  _facts jsonb;
begin
  if exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  _facts := jsonb_build_object(
    'week', split_part(_key, ':', 2),
    'health', coalesce((
      select jsonb_agg(jsonb_build_object('key', e.key, 'label', e.label, 'ok', e.ok, 'detail', left(e.detail, 200)) order by e.key)
        from ops.health_eval() e), '[]'::jsonb),
    'agents', coalesce((
      select jsonb_agg(jsonb_build_object('key', a.key, 'name', a.name, 'stopped', a.stopped_at is not null,
                                          'failures', a.consecutive_failures, 'last_error', left(a.last_error, 200))
                       order by a.position, a.key)
        from ops.agents a
       where a.built and a.enabled and (a.stopped_at is not null or a.consecutive_failures >= 2)), '[]'::jsonb),
    'clock_jobs', coalesce((
      select jsonb_agg(jsonb_build_object('key', j.key, 'last_error', left(j.last_error, 200)) order by j.key)
        from ops.clock_jobs j where j.enabled and j.last_error is not null), '[]'::jsonb),
    'scanners', coalesce((
      select jsonb_agg(jsonb_build_object('key', s.key, 'agent', s.agent, 'last_error', left(s.last_error, 200)) order by s.key)
        from ops.scanners s where s.last_error is not null), '[]'::jsonb),
    'dead_emails', coalesce((
      select jsonb_agg(jsonb_build_object('template', x.template, 'n', x.n) order by x.template)
        from (select o.template, count(*)::int n from notify.outbox o
               where o.status = 'dead' and o.created_at > now() - interval '7 days' group by o.template) x), '[]'::jsonb),
    'failed_tasks', coalesce((
      select jsonb_agg(jsonb_build_object('type', x.type, 'n', x.n) order by x.type)
        from (select t.type, count(*)::int n from ops.tasks t
               where t.state = 'failed' and t.updated_at > now() - interval '7 days' group by t.type) x), '[]'::jsonb),
    'beats', (
      select jsonb_agg(jsonb_build_object(
               'key', k.key, 'present', b.key is not null, 'ok', b.ok,
               'age_minutes', floor(extract(epoch from now() - b.last_at) / 60)::int,
               'ok_age_minutes', floor(extract(epoch from now() - b.last_ok_at) / 60)::int) order by k.ord)
        from unnest(array['clock', 'backup', 'restore', 'route:hub-private']) with ordinality k (key, ord)
        left join ops.beats b on b.key = k.key),
    'tokens', coalesce((
      select jsonb_agg(x.v order by x.days_left, x.name)
        from (
          select c.platform as name, c.token_expires_on - _today as days_left,
                 jsonb_build_object('kind', 'channel', 'name', c.platform, 'expires', c.token_expires_on,
                                    'days_left', c.token_expires_on - _today) as v
            from content.brand_channels c
           where c.enabled and c.token_expires_on is not null and c.token_expires_on <= _today + 14
          union all
          select m.key, (m.value ->> 'expires')::date - _today,
                 jsonb_build_object('kind', 'memory', 'name', m.key, 'expires', (m.value ->> 'expires')::date,
                                    'days_left', (m.value ->> 'expires')::date - _today)
            from ops.memory m
           where m.scope = 'team' and m.key like 'token.%'
             and jsonb_typeof(m.value) = 'object'
             and coalesce(m.value ->> 'expires', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
             and (m.value ->> 'expires')::date <= _today + 14
        ) x), '[]'::jsonb));
  perform ops.task_create('reliability.check', _facts, null, _key);
  return 1;
end$$;

-- ---------------------------------------------------------------------------
-- Compliance officer: weekly facts
-- ---------------------------------------------------------------------------
create or replace function ops.scan_compliance()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _key text := 'compliance:' || to_char(now() at time zone 'Asia/Kolkata', 'IYYY-"W"IW');
  _s public.billing_settings;
  _facts jsonb;
begin
  if exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  select * into _s from public.billing_settings where id;
  _facts := jsonb_build_object(
    'week', split_part(_key, ':', 2),
    'billing', jsonb_build_object(
      'seller_name', coalesce(btrim(_s.seller_name), ''),
      'gstin_set', _s.seller_gstin is not null,
      'gstin_format_ok', coalesce(_s.seller_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$', false),
      'gstin_matches_state', coalesce(left(_s.seller_gstin, 2) = _s.seller_state_code, false),
      'state_code', _s.seller_state_code,
      'address_set', char_length(btrim(coalesce(_s.seller_address, ''))) >= 10,
      'sac_code', _s.sac_code,
      'gst_rate', _s.gst_rate),
    -- Invoices and credit notes of the last 90 days whose GST maths is off.
    'invoice_errors', coalesce((
      select jsonb_agg(x.v order by x.issued_at) from (
        select i.issued_at, jsonb_build_object(
                 'number', i.number, 'kind', i.kind,
                 'taxable_paise', i.taxable_paise, 'gst_rate', i.gst_rate,
                 'cgst_paise', i.cgst_paise, 'sgst_paise', i.sgst_paise, 'igst_paise', i.igst_paise,
                 'total_paise', i.total_paise, 'intra_state', c.intra,
                 'problems', array_remove(array[
                   case when abs((i.cgst_paise + i.sgst_paise + i.igst_paise) - i.taxable_paise * i.gst_rate / 100.0) > 1
                        then 'tax' end,
                   case when c.intra and i.igst_paise <> 0 then 'igst_in_state' end,
                   case when not c.intra and (i.cgst_paise + i.sgst_paise) <> 0 then 'cgst_sgst_out_of_state' end,
                   case when i.total_paise <> i.taxable_paise + i.cgst_paise + i.sgst_paise + i.igst_paise then 'total' end
                 ], null)) as v
          from public.invoices i
          cross join lateral (
            select (i.seller ->> 'state_code') is null or (i.buyer ->> 'state_code') is null
                   or (i.seller ->> 'state_code') = (i.buyer ->> 'state_code') as intra) c
         where i.issued_at > now() - interval '90 days'
           and (abs((i.cgst_paise + i.sgst_paise + i.igst_paise) - i.taxable_paise * i.gst_rate / 100.0) > 1
                or (c.intra and i.igst_paise <> 0)
                or (not c.intra and (i.cgst_paise + i.sgst_paise) <> 0)
                or i.total_paise <> i.taxable_paise + i.cgst_paise + i.sgst_paise + i.igst_paise)
         order by i.issued_at
         limit 20) x), '[]'::jsonb),
    -- Per numbering series (INV/2026-27, CN/2026-27): issued, highest, missing and repeated numbers.
    'numbering', coalesce((
      select jsonb_agg(jsonb_build_object(
               'series', s.series, 'kind', s.kind, 'issued', s.issued, 'highest', s.highest,
               'counter', coalesce(ic.last, 0),
               'missing', coalesce((
                 select jsonb_agg(g order by g) from (
                   select g from generate_series(1, greatest(s.highest, coalesce(ic.last, 0))) g
                    where not exists (select 1 from public.invoices i2
                                       where split_part(i2.number, '/', 1) || '/' || split_part(i2.number, '/', 2) = s.series
                                         and case when split_part(i2.number, '/', 3) ~ '^[0-9]{1,9}$'
                                                  then split_part(i2.number, '/', 3)::int end = g)
                    order by g limit 20) m), '[]'::jsonb),
               'repeated', s.repeated) order by s.series)
        from (
          select split_part(i.number, '/', 1) || '/' || split_part(i.number, '/', 2) as series,
                 min(i.kind) as kind, count(*)::int as issued,
                 max(split_part(i.number, '/', 3)::int) as highest,
                 (count(*) - count(distinct split_part(i.number, '/', 3)::int))::int as repeated
            from public.invoices i
           where i.number ~ '^(INV|CN)/[0-9]{4}-[0-9]{2}/[0-9]{1,9}$'
           group by 1
        ) s
        left join public.invoice_counters ic on ic.series = s.series), '[]'::jsonb),
    'paid_without_invoice', (
      select count(*)::int from public.orders o
       where o.status in ('paid', 'refunded')
         and not exists (select 1 from public.invoices i where i.order_id = o.id and i.kind = 'invoice')),
    'refunded_without_credit_note', (
      select count(*)::int from public.orders o
       where o.status = 'refunded'
         and not exists (select 1 from public.invoices i where i.order_id = o.id and i.kind = 'credit_note')),
    -- Reminder emails to quiet learners are marketing-type mail; they have no unsubscribe link yet.
    'marketing_emails_30d', (
      select count(*)::int from notify.outbox o
       where o.template = 'learner_inactive' and o.created_at > now() - interval '30 days'));
  perform ops.task_create('compliance.check', _facts, null, _key);
  return 1;
end$$;

-- ---------------------------------------------------------------------------
-- Sales and finance clerk: daily facts (one task per IST day; checked hourly so the day starts promptly)
-- ---------------------------------------------------------------------------
create or replace function ops.scan_finance()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _today date := (now() at time zone 'Asia/Kolkata')::date;
  _key text := 'finance:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
  _this_month date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  _last_month date := (date_trunc('month', (now() at time zone 'Asia/Kolkata')::date) - interval '1 month')::date;
  _facts jsonb;
begin
  if exists (select 1 from ops.tasks t where t.idem_key = _key) then
    return 0;
  end if;
  _facts := jsonb_build_object(
    'ist_date', _today,
    'first_of_month', extract(day from _today) = 1,
    'paid_without_invoice', coalesce((
      select jsonb_agg(jsonb_build_object('order', upper(left(o.id::text, 8)), 'course', left(o.course_title, 80),
                                          'total_paise', o.total_paise, 'paid_at', o.paid_at) order by o.paid_at)
        from (select * from public.orders o
               where o.status = 'paid'
                 and not exists (select 1 from public.invoices i where i.order_id = o.id and i.kind = 'invoice')
               order by o.paid_at limit 20) o), '[]'::jsonb),
    -- Gateway orders (a provider was linked) still open after their payment window.
    'stuck_orders', coalesce((
      select jsonb_agg(jsonb_build_object('order', upper(left(o.id::text, 8)), 'provider', o.provider,
                                          'total_paise', o.total_paise, 'expired_at', o.expires_at) order by o.expires_at)
        from (select * from public.orders o
               where o.status = 'created' and o.expires_at < now() and o.provider is not null
               order by o.expires_at limit 20) o), '[]'::jsonb),
    'payment_events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'provider', e.provider, 'type', left(e.event_type, 60),
                                          'order', upper(left(e.order_id::text, 8)), 'received_at', e.received_at,
                                          'error', left(e.error, 150)) order by e.id)
        from (select * from public.payment_events e
               where e.error is not null or (e.processed_at is null and e.received_at < now() - interval '1 hour')
               order by e.id limit 20) e), '[]'::jsonb),
    -- Direct UPI or bank orders (no gateway) from the last 14 days that nobody has recorded yet. People quote the
    -- order number (its first 8 characters); the same amount on several orders makes a match ambiguous.
    'manual_orders', coalesce((
      select jsonb_agg(jsonb_build_object('order', upper(left(o.id::text, 8)), 'course', left(o.course_title, 80),
                                          'total_paise', o.total_paise, 'created_at', o.created_at,
                                          'same_amount', (select count(*)::int from public.orders o2
                                                           where o2.status = 'created' and o2.provider is null
                                                             and o2.created_at > now() - interval '14 days'
                                                             and o2.total_paise = o.total_paise)) order by o.created_at)
        from (select * from public.orders o
               where o.status = 'created' and o.provider is null and o.created_at > now() - interval '14 days'
               order by o.created_at limit 30) o), '[]'::jsonb),
    'gst_export', coalesce((
      select jsonb_agg(jsonb_build_object('period', x.period, 'kind', x.kind, 'buyer_state', x.state, 'count', x.n,
                                          'taxable_paise', x.taxable, 'cgst_paise', x.cgst, 'sgst_paise', x.sgst,
                                          'igst_paise', x.igst, 'total_paise', x.total)
                       order by x.period, x.kind, x.state)
        from (
          select case when (i.issued_at at time zone 'Asia/Kolkata')::date >= _this_month
                      then to_char(_this_month, 'YYYY-MM') || ' to date' else to_char(_last_month, 'YYYY-MM') end as period,
                 i.kind, coalesce(i.buyer ->> 'state_code', 'unknown') as state, count(*)::int as n,
                 sum(i.taxable_paise)::bigint as taxable, sum(i.cgst_paise)::bigint as cgst, sum(i.sgst_paise)::bigint as sgst,
                 sum(i.igst_paise)::bigint as igst, sum(i.total_paise)::bigint as total
            from public.invoices i
           where (i.issued_at at time zone 'Asia/Kolkata')::date >= _last_month
           group by 1, 2, 3
        ) x), '[]'::jsonb),
    -- Per affiliate: an open payout request and money past its hold that is not requested yet. No UPI IDs.
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object('affiliate_id', a.affiliate_id, 'payout_status', p.status,
                                          'payout_paise', p.amount_paise, 'requested_at', p.requested_at,
                                          'available_paise', public.affiliate_available_paise(a.affiliate_id))
                       order by p.requested_at nulls last, a.affiliate_id)
        from (select p.affiliate_id from public.payouts p where p.status in ('requested', 'approved')
              union
              select c.affiliate_id from public.commissions c
               where c.status = 'pending' and c.payout_id is null and c.available_at <= now()) a
        left join public.payouts p on p.affiliate_id = a.affiliate_id and p.status in ('requested', 'approved')
       where a.affiliate_id in (select x.affiliate_id from (
               select p2.affiliate_id, min(p2.requested_at) as at from public.payouts p2
                where p2.status in ('requested', 'approved') group by p2.affiliate_id
               union all
               select c.affiliate_id, null from public.commissions c
                where c.status = 'pending' and c.payout_id is null and c.available_at <= now()
                group by c.affiliate_id) x
              order by x.at nulls last, x.affiliate_id limit 100)), '[]'::jsonb),
    'min_payout_paise', (select r.min_payout_paise from public.referral_settings r where r.id));
  perform ops.task_create('finance.check', _facts, null, _key);
  return 1;
end$$;

-- ---------------------------------------------------------------------------
-- Scanners
-- ---------------------------------------------------------------------------
insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('reliability-weekly', 'reliability',   'scan_reliability', 10080,
   'Once a week: health checks, failing agents and jobs, lost emails, backups and tokens that end soon.'),
  ('compliance-weekly',  'compliance',    'scan_compliance',  10080,
   'Once a week: billing details, GST maths, invoice numbering, paid orders without invoices, marketing emails.'),
  ('finance-daily',      'finance-clerk', 'scan_finance',     60,
   'Once a day (IST): payments to match, missing invoices, stuck payment events, the GST export, payouts.')
on conflict (key) do update
  set agent = excluded.agent, fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;

revoke execute on all functions in schema ops from public, anon, authenticated;
