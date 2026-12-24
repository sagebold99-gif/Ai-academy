-- Agent team step R4, W1: Trust and safety in the help chain, the reliability, compliance and finance scanners, and
-- the safety hold's effect. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000009a1', 'r4p-owner@test.in', '{"full_name":"Owner"}'),
  ('00000000-0000-0000-0000-0000000009a2', 'r4p-student@test.in', '{"full_name":"Meera Learner"}'),
  ('00000000-0000-0000-0000-0000000009a3', 'r4p-buyer2@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000009a4', 'r4p-aff@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000009a1', 'admin'),
  ('00000000-0000-0000-0000-0000000009a4', 'affiliate');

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
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  execute 'set local role service_role';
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
delete from ops.tickets;
update ops.settings set superadmin_id = null;

-- Agents ------------------------------------------------------------------------
select pg_temp.expect((select count(*) = 4 from ops.agents
                        where key in ('trust-safety', 'reliability', 'compliance', 'finance-clerk') and built and not enabled),
  'the four agents are built and start off');
select pg_temp.expect((select route = 'hub-private' from ops.agents where key = 'trust-safety')
                      and (select route is null from ops.agents where key = 'compliance'),
  'Trust and safety uses the private route; the compliance officer uses no model');
-- A re-run never switches a built agent on or off.
update ops.agents set enabled = true where key = 'reliability';
update ops.agents set built = false, enabled = true where key = 'finance-clerk';
\ir ../migrations/20261225110000_ops_r4_platform_finance.sql
select pg_temp.expect((select enabled from ops.agents where key = 'reliability'), 'a re-run keeps a built agent that is on, on');
select pg_temp.expect((select built and not enabled from ops.agents where key = 'finance-clerk'),
  'an agent that was on while unbuilt is switched off when it is built');
update ops.agents set enabled = false where key = 'reliability';

-- Task types ----------------------------------------------------------------------
select pg_temp.expect((select handoffs @> '{support.reply,safety.screen}' from ops.task_types where key = 'intake.help'),
  'the Dispatcher may hand a ticket to Trust and safety or straight to the Help desk');
select pg_temp.expect((select agent = 'trust-safety' and handoffs @> '{support.reply,safety.hold}' and not outward
                         from ops.task_types where key = 'safety.screen'), 'safety.screen belongs to Trust and safety');
select pg_temp.expect((select outward and agent is null and revise_type = 'support.reply' and effect = 'effect_safety_close'
                         from ops.task_types where key = 'safety.hold'), 'safety.hold is outward, closes the ticket, sends back to the Help desk');
select pg_temp.expect((select count(*) = 3 from ops.task_types
                        where key in ('reliability.check', 'compliance.check', 'finance.check') and handoffs = '{owner.report}'),
  'the three checks hand off only to owner.report');
select pg_temp.expect((select count(*) = 3 from ops.scanners
                        where (key, agent, fn) in (('reliability-weekly', 'reliability', 'scan_reliability'),
                                                   ('compliance-weekly', 'compliance', 'scan_compliance'),
                                                   ('finance-daily', 'finance-clerk', 'scan_finance'))),
  'the three scanners are registered');

-- The help chain through Trust and safety ------------------------------------------
update ops.agents set enabled = true, stopped_at = null where key in ('dispatcher', 'trust-safety', 'support-desk', 'quality-gate');
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
select public.ops_admin_claim_superadmin();
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a2');
select public.help_submit('Payment problem', 'I paid twice, my card 4111 1111 1111 1111 was charged.') as t1 \gset
select public.help_submit('Buy followers', 'Cheap crypto loans at http://a.example http://b.example http://c.example') as t2 \gset
select pg_temp.reset_user();

select pg_temp.expect((select ops.task_context(id) -> 'on' ? 'trust-safety' from ops.tasks where idem_key = 'ticket:' || :'t1'),
  'the context says Trust and safety is on');
select pg_temp.as_worker();
create temp table d1 as select * from ops.task_claim('dispatcher', 5);
select pg_temp.expect((select count(*) = 2 from d1), 'the Dispatcher claims both tickets');
select ops.task_finish(id, '{"category":"billing","urgent":false}',
  jsonb_build_array(jsonb_build_object('type', 'safety.screen', 'input', input || '{"category":"billing","urgent":false}')))
  from d1;
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 from ops.tasks where type = 'safety.screen' and state = 'queued'),
  'both tickets wait for Trust and safety');

-- The website runs Trust and safety (its service functions allow the agent).
select pg_temp.as_service();
create temp table s1 as select * from public.ops_svc_task_claim('trust-safety', 5);
select pg_temp.expect((select count(*) = 2 from s1), 'the website claims Trust and safety''s tasks');
select pg_temp.expect_error(format($q$select public.ops_svc_task_finish(%s, '{}', '[{"type":"support.send","input":{}}]', '[]')$q$,
                                   (select min(id) from s1)), 'Trust and safety may not hand off to the outward reply');
-- The first ticket is fine once its card number is hidden; the second is spam and is held.
select public.ops_svc_task_finish(id, '{"label":"ok"}',
  jsonb_build_array(jsonb_build_object('type', 'support.reply', 'input',
    (input - 'body') || '{"body":"I paid twice, my card [card number] was charged.","safety_flags":["card"]}')), '[]')
  from s1 where input ->> 'ticket_id' = :'t1';
select public.ops_svc_task_finish(id, '{"label":"spam"}',
  jsonb_build_array(jsonb_build_object('type', 'safety.hold', 'input',
    input || '{"to":"The person who wrote","owner_brief":{"title":"Held: spam","summary":"Looks like spam.","risk":"medium"},
               "sections":[{"label":"Why","text":"Several links"}]}')), '[]')
  from s1 where input ->> 'ticket_id' = :'t2';
select pg_temp.reset_user();
select pg_temp.expect((select input ->> 'body' like '%[card number]%' from ops.tasks where type = 'support.reply'),
  'the Help desk gets the body with the card number hidden');
select pg_temp.expect((select state = 'awaiting_owner' from ops.tasks where type = 'safety.hold'),
  'a held ticket waits for the superadmin');
select pg_temp.expect_error($q$select ops.task_create('safety.hold', '{"ticket_id":"x"}', null, 'hold:nobrief')$q$,
  'a hold needs a brief for the superadmin');

-- Send back: the Help desk drafts with the note.
select id as hold1 from ops.tasks where type = 'safety.hold' \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
select pg_temp.expect(public.ops_owner_decide(:hold1, 'send_back', 'Not spam: they ask about a course. Reply kindly.') = 'sent_back',
  'the superadmin sends a hold back');
select pg_temp.reset_user();
select pg_temp.expect((select input ->> 'owner_note' like 'Not spam%' and input ->> 'ticket_id' = :'t2' and parent_id = :hold1
                         from ops.tasks where type = 'support.reply' and input ->> 'ticket_id' = :'t2'),
  'the Help desk gets the ticket with the note');

-- Approve: the ticket is closed and nobody is emailed.
select ops.task_create('safety.hold', (select input from ops.tasks where id = :hold1), null, 'test:hold2') as hold2 \gset
select count(*) as mails_before from notify.outbox \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
select pg_temp.expect(public.ops_owner_decide(:hold2, 'approve') = 'approved', 'the superadmin approves a hold');
select pg_temp.reset_user();
select pg_temp.expect((select status = 'closed' and answer is null from ops.tickets where id = :'t2'), 'approving closes the ticket');
select pg_temp.expect((select count(*) = :mails_before from notify.outbox), 'and emails nobody');
select pg_temp.expect((select output = '{"emailed": false, "ticket_closed": true}'::jsonb from ops.tasks where id = :hold2),
  'the hold''s result says so');
select ops.task_create('safety.hold', (select input from ops.tasks where id = :hold1), null, 'test:hold3') as hold3 \gset
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
select public.ops_owner_decide(:hold3, 'approve');
select pg_temp.reset_user();
select pg_temp.expect((select output ->> 'ticket_closed' = 'false' from ops.tasks where id = :hold3),
  'a second hold on a closed ticket changes nothing');

-- With Trust and safety off, the context says so (the Dispatcher then goes straight to the Help desk).
update ops.agents set enabled = false where key = 'trust-safety';
select pg_temp.expect((select not (ops.task_context(id) -> 'on' ? 'trust-safety') from ops.tasks where idem_key = 'ticket:' || :'t1'),
  'with Trust and safety off the context leaves it out');

-- Facts for the scanners ----------------------------------------------------------
update public.billing_settings set seller_gstin = null, seller_state_code = '24', seller_address = null where id;
update public.profiles set state_code = '27' where id = '00000000-0000-0000-0000-0000000009a3';
insert into public.courses (id, slug, title, status, price_paise) values
  ('e9000000-0000-4000-8000-000000000001', 'r4p-course', 'R4 Course', 'published', 100000);
-- o1 paid with a correct invoice, o2 paid with a wrong one, o3 paid with none, o4/o5 direct UPI orders with the same
-- amount, o6 a gateway order left open after its window.
insert into public.orders (id, user_id, course_id, course_title, list_paise, taxable_paise, gst_rate, cgst_paise, sgst_paise,
                           igst_paise, total_paise, buyer_name, buyer_email, buyer_state_code, status, provider,
                           provider_payment_id, paid_at, expires_at, created_at) values
  ('e9000000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-0000000009a2', 'e9000000-0000-4000-8000-000000000001', 'R4 Course',
   100000, 100000, 18, 9000, 9000, 0, 118000, 'Meera', 'm@test.in', '24', 'paid', 'manual', 'manual:ref1', now(), now(), now() - interval '2 days'),
  ('e9000000-0000-4000-8000-0000000000a2', '00000000-0000-0000-0000-0000000009a3', 'e9000000-0000-4000-8000-000000000001', 'R4 Course',
   100000, 100000, 18, 0, 0, 18000, 118000, 'Buyer', 'b@test.in', '27', 'paid', 'manual', 'manual:ref2', now(), now(), now() - interval '2 days'),
  ('e9000000-0000-4000-8000-0000000000a3', '00000000-0000-0000-0000-0000000009a4', 'e9000000-0000-4000-8000-000000000001', 'R4 Course',
   100000, 100000, 18, 9000, 9000, 0, 118000, 'Aff', 'a@test.in', '24', 'paid', 'manual', 'manual:ref3', now(), now(), now() - interval '2 days');
insert into public.courses (id, slug, title, status, price_paise) values
  ('e9000000-0000-4000-8000-000000000002', 'r4p-course-2', 'R4 Course 2', 'published', 100000);
insert into public.orders (id, user_id, course_id, course_title, list_paise, taxable_paise, gst_rate, cgst_paise, sgst_paise,
                           igst_paise, total_paise, buyer_name, buyer_email, status, provider, expires_at, created_at) values
  ('e9000000-0000-4000-8000-0000000000a4', '00000000-0000-0000-0000-0000000009a2', 'e9000000-0000-4000-8000-000000000002', 'R4 Course 2',
   100000, 100000, 18, 9000, 9000, 0, 118000, 'Meera', 'm@test.in', 'created', null, now() - interval '1 day', now() - interval '1 day'),
  ('e9000000-0000-4000-8000-0000000000a5', '00000000-0000-0000-0000-0000000009a3', 'e9000000-0000-4000-8000-000000000002', 'R4 Course 2',
   100000, 100000, 18, 9000, 9000, 0, 118000, 'Buyer', 'b@test.in', 'created', null, now() - interval '1 hour', now() - interval '2 hours'),
  ('e9000000-0000-4000-8000-0000000000a6', '00000000-0000-0000-0000-0000000009a4', 'e9000000-0000-4000-8000-000000000002', 'R4 Course 2',
   100000, 100000, 18, 9000, 9000, 0, 118000, 'Aff', 'a@test.in', 'created', 'razorpay', now() - interval '3 hours', now() - interval '4 hours');
delete from public.invoice_counters where series = 'INV/2099-00';
insert into public.invoices (number, kind, order_id, seller, buyer, sac_code, description, taxable_paise, gst_rate,
                             cgst_paise, sgst_paise, igst_paise, total_paise) values
  ('INV/2099-00/000001', 'invoice', 'e9000000-0000-4000-8000-0000000000a1', '{"state_code":"24"}', '{"state_code":"24"}',
   '999293', 'Online course', 100000, 18, 9000, 9000, 0, 118000),
  -- Out of state but split as CGST + SGST, and the tax is short.
  ('INV/2099-00/000003', 'invoice', 'e9000000-0000-4000-8000-0000000000a2', '{"state_code":"24"}', '{"state_code":"27"}',
   '999293', 'Online course', 100000, 18, 8000, 9000, 0, 118000);
insert into public.invoice_counters (series, last) values ('INV/2099-00', 3);
insert into public.payment_events (provider, event_id, event_type, order_id, error)
  values ('razorpay', 'evt_r4p_1', 'payment.failed', 'e9000000-0000-4000-8000-0000000000a6', 'signature mismatch');
insert into public.payouts (affiliate_id, amount_paise, upi_id, status)
  values ('00000000-0000-0000-0000-0000000009a4', 60000, 'aff@okbank', 'requested');
insert into public.commissions (affiliate_id, source_id, sale_paise, commission_pct, amount_paise, available_at)
  values ('00000000-0000-0000-0000-0000000009a4', 'r4p-sale-1', 100000, 20, 20000, now() - interval '1 day');
insert into notify.outbox (idempotency_key, event_type, channel, recipient, template, status, created_at) values
  ('r4p-dead-0001', 'x', 'email', 'x@test.in', 'invoice', 'dead', now() - interval '1 day'),
  ('r4p-inactive-1', 'learn.inactive', 'email', 'y@test.in', 'learner_inactive', 'sent', now() - interval '3 days'),
  ('r4p-inactive-2', 'learn.inactive', 'email', 'z@test.in', 'learner_inactive', 'sent', now() - interval '40 days');
select ops.memory_put('team', 'token.github', jsonb_build_object('expires', ((now() at time zone 'Asia/Kolkata')::date + 5)::text),
                      null, 'owner');
select ops.memory_put('team', 'token.later', jsonb_build_object('expires', ((now() at time zone 'Asia/Kolkata')::date + 60)::text),
                      null, 'owner');
update content.brand_channels set enabled = true, token_expires_on = (now() at time zone 'Asia/Kolkata')::date + 3
 where platform = 'linkedin';
-- One failed task this week.
select ops.task_create('reliability.check', '{"probe":1}', null, 'test:failed') as failed_id \gset
update ops.tasks set state = 'running', attempts = 3 where id = :failed_id;
update ops.tasks set state = 'failed', error = 'test' where id = :failed_id;
update ops.agents set enabled = true, stopped_at = now() where key = 'learner-success';
update ops.agents set built = true where key = 'learner-success';

-- Scanners --------------------------------------------------------------------------
update ops.scanners set last_run_at = null, last_error = null;
select pg_temp.expect((select not (ops.scan_run(true) ?| array['reliability-weekly', 'compliance-weekly', 'finance-daily'])),
  'scanners of agents that are off do not run');
select pg_temp.expect((select count(*) = 0 from ops.tasks where type in ('compliance.check', 'finance.check')), 'and create nothing');
update ops.agents set enabled = true, stopped_at = null where key in ('reliability', 'compliance', 'finance-clerk');
select pg_temp.expect((select ops.scan_run(false) @> '{"compliance-weekly": 1, "finance-daily": 1, "reliability-weekly": 1}'::jsonb),
  'each scanner creates its task');
select pg_temp.expect((select count(*) = 0 from ops.scanners where last_error is not null
                        and key in ('reliability-weekly', 'compliance-weekly', 'finance-daily')), 'no scanner failed');
select pg_temp.expect((select ops.scan_run(true) @> '{"compliance-weekly": 0, "finance-daily": 0, "reliability-weekly": 0}'::jsonb),
  'running again the same day and week creates nothing new');
select pg_temp.expect((select count(*) = 1 from ops.tasks where type = 'finance.check' and state = 'queued'
                        and idem_key = 'finance:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')),
  'one finance task per IST day');
select pg_temp.expect((select pg_column_size(input) <= 32768 from ops.tasks where type = 'compliance.check'), 'inputs stay small');

-- Reliability facts
select input as rel from ops.tasks where type = 'reliability.check' and idem_key like 'reliability:%' \gset
select pg_temp.expect((select jsonb_array_length(:'rel'::jsonb -> 'health') >= 8), 'the health checks are in');
select pg_temp.expect((select (:'rel'::jsonb -> 'agents') @> '[{"key":"learner-success","stopped":true}]'), 'a stopped agent is in');
select pg_temp.expect((select (:'rel'::jsonb -> 'dead_emails') @> '[{"template":"invoice","n":1}]'), 'dead emails by template');
select pg_temp.expect((select (:'rel'::jsonb -> 'failed_tasks') @> '[{"type":"reliability.check","n":1}]'), 'failed tasks by type');
select pg_temp.expect((select jsonb_array_length(:'rel'::jsonb -> 'beats') = 4), 'the four beats are listed');
select pg_temp.expect((select (:'rel'::jsonb -> 'tokens') @> '[{"kind":"channel","name":"linkedin","days_left":3},{"kind":"memory","name":"token.github","days_left":5}]'
                          and not ((:'rel'::jsonb -> 'tokens') @> '[{"name":"token.later"}]')),
  'tokens ending within 14 days, not later ones');

-- Compliance facts
select input as com from ops.tasks where type = 'compliance.check' \gset
select pg_temp.expect((select (:'com'::jsonb -> 'billing') @> '{"gstin_set":false,"address_set":false,"state_code":"24"}'),
  'missing billing details');
select pg_temp.expect((select jsonb_array_length(:'com'::jsonb -> 'invoice_errors') = 1
                          and (:'com'::jsonb -> 'invoice_errors' -> 0 ->> 'number') = 'INV/2099-00/000003'
                          and (:'com'::jsonb -> 'invoice_errors' -> 0 -> 'problems') @> '["tax","cgst_sgst_out_of_state","total"]'),
  'the invoice with wrong GST maths, and why');
select pg_temp.expect((select (:'com'::jsonb -> 'numbering') @> '[{"series":"INV/2099-00","missing":[2],"repeated":0}]'),
  'the gap in the invoice numbers');
select pg_temp.expect((select (:'com'::jsonb ->> 'paid_without_invoice')::int = 1), 'a paid order with no invoice');
select pg_temp.expect((select (:'com'::jsonb ->> 'marketing_emails_30d')::int = 1), 'reminder emails of the last 30 days');

-- Finance facts
select input as fin from ops.tasks where type = 'finance.check' \gset
select pg_temp.expect((select (:'fin'::jsonb -> 'paid_without_invoice') @> '[{"order":"E9000000"}]'
                          and jsonb_array_length(:'fin'::jsonb -> 'paid_without_invoice') = 1), 'paid with no invoice');
select pg_temp.expect((select jsonb_array_length(:'fin'::jsonb -> 'stuck_orders') = 1
                          and (:'fin'::jsonb -> 'stuck_orders' -> 0 ->> 'provider') = 'razorpay'), 'a gateway order left open');
select pg_temp.expect((select (:'fin'::jsonb -> 'payment_events') @> '[{"provider":"razorpay","error":"signature mismatch"}]'),
  'a payment event with an error');
select pg_temp.expect((select jsonb_array_length(:'fin'::jsonb -> 'manual_orders') = 2
                          and (:'fin'::jsonb -> 'manual_orders') @> '[{"same_amount":2,"total_paise":118000}]'),
  'direct UPI orders to confirm, with a shared amount marked');
select pg_temp.expect((select (:'fin'::jsonb -> 'gst_export') @> '[{"kind":"invoice","buyer_state":"27","count":1,"igst_paise":0,"cgst_paise":8000}]'),
  'the GST export by buyer state');
select pg_temp.expect((select (:'fin'::jsonb -> 'payouts') @> '[{"affiliate_id":"00000000-0000-0000-0000-0000000009a4","payout_status":"requested","payout_paise":60000,"available_paise":20000}]'),
  'the payout batch by affiliate');
select pg_temp.expect((select not (:'fin'::text ~ 'okbank')), 'no UPI IDs in the facts');
select pg_temp.expect((select (:'fin'::jsonb ? 'ist_date') and (:'fin'::jsonb ? 'first_of_month')), 'the IST day is in the facts');

-- Hand-off to a report
select pg_temp.as_worker();
create temp table f1 as select * from ops.task_claim('finance-clerk', 5);
select pg_temp.expect_error(format($q$select ops.task_finish(%s, '{}', '[{"type":"support.reply","input":{}}]')$q$, (select id from f1)),
  'the finance clerk may hand off only a report');
select ops.task_finish(id, '{"needs_look":true}', '[{"type":"owner.report","input":{"owner_brief":{"title":"Finance check","summary":"Things to look at.","risk":"medium"},"sections":[{"label":"x","text":"y"}]}}]')
  from f1;
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from ops.tasks where type = 'owner.report' and state = 'awaiting_owner'),
  'the report waits for the superadmin');
select pg_temp.expect(not exists (select 1 from public.orders where id = 'e9000000-0000-4000-8000-0000000000a4' and status <> 'created'),
  'nothing marked money as received');

\echo R4 PLATFORM TESTS PASSED
rollback;
