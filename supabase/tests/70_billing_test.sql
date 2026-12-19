-- Phase 3 framework: orders, coupons, GST invoices, refunds. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'buy-gj@test.in', '{"full_name":"Kiran Gujarat"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'buy-mh@test.in', '{"full_name":"Neha Mumbai"}'),
  ('00000000-0000-0000-0000-0000000000e3', 'bill-admin@test.in', '{"full_name":"Admin"}'),
  ('00000000-0000-0000-0000-0000000000e4', 'bill-aff@test.in', '{"full_name":"Aff"}'),
  ('00000000-0000-0000-0000-0000000000e5', 'buy-free@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e3', 'admin'),
  ('00000000-0000-0000-0000-0000000000e4', 'affiliate');
update public.profiles set state_code = '24' where id = '00000000-0000-0000-0000-0000000000e1';
update public.profiles set state_code = '27' where id = '00000000-0000-0000-0000-0000000000e2';
insert into public.courses (id, slug, title, status, price_paise) values
  ('e0000000-0000-4000-8000-000000000001', 'paid-course', 'Agents in Production', 'published', 499900),
  ('e0000000-0000-4000-8000-000000000002', 'free-course', 'Free Intro', 'published', 0),
  ('e0000000-0000-4000-8000-000000000003', 'draft-course', 'Draft', 'draft', 100000);

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  execute 'set local role service_role';
end $$;
create or replace function pg_temp.reset_user() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '{}', true); end $$;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;
create or replace function pg_temp.expect_error(_sql text, _msg text) returns void language plpgsql as $$
begin
  begin execute _sql; exception when others then raise notice 'ok - % (%)', _msg, sqlerrm; return; end;
  raise exception 'ASSERTION FAILED (no error): %', _msg;
end $$;
create temp table t (k text primary key, v jsonb);
grant all on t to authenticated, anon, service_role;

select pg_temp.expect(public.financial_year('2026-04-01 00:30+05:30') = '2026-27', 'financial year starts on 1 April IST');
select pg_temp.expect(public.financial_year('2027-03-31 23:30+05:30') = '2026-27', '31 March is still the same year');
select pg_temp.expect(public.financial_year('2026-03-31 20:00+00') = '2026-27', 'UTC evening of 31 March is already April in India');

-- ---------------------------------------------------------------------------
-- Settings and coupons (admin)
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error($s$select public.admin_save_coupon('HACK', 'percent', 100, null, null, null, null, true, null)$s$, 'learners cannot make coupons');
select pg_temp.expect_error('select * from public.orders', 'learners cannot read the orders table');
select pg_temp.expect_error('select * from public.invoices', 'learners cannot read the invoices table');
select pg_temp.expect_error($s$select public.capture_order_payment(gen_random_uuid(), 'x', 'p', 1)$s$, 'learners cannot capture payments');
select pg_temp.expect_error($s$select public.record_payment_event('x', 'e', 't')$s$, 'learners cannot write payment events');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select pg_temp.expect_error($s$select public.admin_save_billing_settings('AI Academy', '27ABCDE1234F1Z5', '24', null, 18, 30)$s$, 'GSTIN must match the state code');
select public.admin_save_billing_settings('AI Academy LLP', '24ABCDE1234F1Z5', '24', 'Ahmedabad', 18, 30);
select public.admin_save_coupon('launch20', 'percent', 20, null, null, null, null, true, 'Launch');
select public.admin_save_coupon('FLAT1000', 'flat', 100000, 'e0000000-0000-4000-8000-000000000001', 1, null, null, true, null);
select public.admin_save_coupon('FREE100', 'percent', 100, null, null, null, null, true, null);
select public.admin_save_coupon('OLD', 'percent', 10, null, null, null, now() - interval '1 day', true, null);
select pg_temp.expect_error($s$select public.admin_save_coupon('BAD', 'percent', 150, null, null, null, null, true, null)$s$, 'percent over 100 refused');
select pg_temp.expect((select count(*) from public.admin_coupons()) = 4, 'admin lists coupons (code upper-cased)');

-- ---------------------------------------------------------------------------
-- Quotes and GST
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
insert into t values ('q1', public.quote_order('e0000000-0000-4000-8000-000000000001'));
select pg_temp.expect((select (v->>'cgst_paise')::int = 44991 and (v->>'sgst_paise')::int = 44991 and (v->>'igst_paise')::int = 0 from t where k = 'q1'),
  'same state: 9% CGST + 9% SGST on Rs 4,999');
select pg_temp.expect((select (v->>'total_paise')::int from t where k = 'q1') = 589882, 'total Rs 5,898.82');
insert into t values ('q2', public.quote_order('e0000000-0000-4000-8000-000000000001', ' launch20 '));
select pg_temp.expect((select (v->>'discount_paise')::int = 99980 and (v->>'taxable_paise')::int = 399920 from t where k = 'q2'), '20% coupon off the list price');
select pg_temp.expect_error($s$select public.quote_order('e0000000-0000-4000-8000-000000000001', 'NOPE')$s$, 'unknown coupon refused');
select pg_temp.expect_error($s$select public.quote_order('e0000000-0000-4000-8000-000000000001', 'OLD')$s$, 'expired coupon refused');
select pg_temp.expect_error($s$select public.quote_order('e0000000-0000-4000-8000-000000000002')$s$, 'free course has no checkout');
select pg_temp.expect_error($s$select public.quote_order('e0000000-0000-4000-8000-000000000003')$s$, 'draft course cannot be bought');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
insert into t values ('q3', public.quote_order('e0000000-0000-4000-8000-000000000001'));
select pg_temp.expect((select (v->>'igst_paise')::int = 89982 and (v->>'cgst_paise')::int = 0 from t where k = 'q3'), 'other state: 18% IGST');

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
insert into t values ('o1', public.create_order('e0000000-0000-4000-8000-000000000001', 'LAUNCH20'));
select pg_temp.expect((select v->>'status' from t where k = 'o1') = 'created', 'order created and waiting for payment');
select pg_temp.expect((public.create_order('e0000000-0000-4000-8000-000000000001', 'LAUNCH20')->>'reused')::boolean, 'same order reused on a second click');
insert into t values ('o1b', public.create_order('e0000000-0000-4000-8000-000000000001'));
select pg_temp.expect((select v->>'order_id' from t where k = 'o1b') <> (select v->>'order_id' from t where k = 'o1'), 'changing the coupon replaces the open order');
select pg_temp.expect((public.get_order((select (v->>'order_id')::uuid from t where k = 'o1'))->>'status') = 'cancelled', 'old open order cancelled');
select pg_temp.expect((select count(*) from public.my_orders()) = 2, 'learner sees both orders');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect(public.get_order((select (v->>'order_id')::uuid from t where k = 'o1b')) is null, 'other learners cannot see the order');
select pg_temp.expect_error($s$select public.cancel_order((select (v->>'order_id')::uuid from t where k = 'o1b'))$s$, 'other learners cannot cancel it');

-- A second click after the gateway order is made reuses the same order (no second gateway order).
select pg_temp.as_service();
select public.set_order_provider_ref((select (v->>'order_id')::uuid from t where k = 'o1b'), 'test', 'order_T1');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
insert into t values ('o1c', public.create_order('e0000000-0000-4000-8000-000000000001'));
select pg_temp.expect((select (v->>'reused')::boolean and v->>'order_id' = (select v->>'order_id' from t where k = 'o1b') from t where k = 'o1c'), 'gateway-linked open order reused');
select pg_temp.expect((public.get_order((select (v->>'order_id')::uuid from t where k = 'o1b'))->>'provider_order_id') = 'order_T1', 'buyer sees the gateway order id');

-- Gateway capture as the service role.
select pg_temp.as_service();
select pg_temp.expect(public.record_payment_event('test', 'evt_1', 'payment.captured', (select (v->>'order_id')::uuid from t where k = 'o1b')), 'first webhook event is new');
select pg_temp.expect(not public.record_payment_event('test', 'evt_1', 'payment.captured'), 'repeated webhook event is spotted');
select pg_temp.expect_error($s$select public.capture_order_payment((select (v->>'order_id')::uuid from t where k = 'o1b'), 'test', 'pay_A', 100)$s$, 'wrong amount refused');
insert into t values ('inv1', to_jsonb(public.capture_order_payment((select (v->>'order_id')::uuid from t where k = 'o1b'), 'test', 'pay_A', 589882)));
select pg_temp.expect((select v#>>'{}' from t where k = 'inv1') ~ '^INV/[0-9]{4}-[0-9]{2}/000001$', 'first invoice number of the year');
select pg_temp.expect(to_jsonb(public.capture_order_payment((select (v->>'order_id')::uuid from t where k = 'o1b'), 'test', 'pay_A', 589882)) = (select v from t where k = 'inv1'), 'retried capture returns the same invoice');
select pg_temp.expect_error($s$select public.capture_order_payment((select (v->>'order_id')::uuid from t where k = 'o1b'), 'test', 'pay_B', 589882)$s$, 'a second payment never fulfils twice');
select pg_temp.reset_user();
select pg_temp.expect(exists (select 1 from public.enrollments where user_id = '00000000-0000-0000-0000-0000000000e1' and course_id = 'e0000000-0000-4000-8000-000000000001' and source = 'purchase'), 'buyer is enrolled');
select pg_temp.expect((select count(*) from notify.outbox where idempotency_key = 'invoice:' || (select v->>'order_id' from t where k = 'o1b')) = 1, 'invoice email queued once');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error($s$select public.create_order('e0000000-0000-4000-8000-000000000001')$s$, 'cannot buy a course twice');
insert into t values ('doc', public.get_billing_document((select v#>>'{}' from t where k = 'inv1')));
select pg_temp.expect((select v->'seller'->>'gstin' = '24ABCDE1234F1Z5' and (v->>'total_paise')::int = 589882 and v->'buyer'->>'name' = 'Kiran Gujarat' from t where k = 'doc'), 'invoice snapshots seller, buyer and amounts');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect(public.get_billing_document((select v#>>'{}' from t where k = 'inv1')) is null, 'other learners cannot read the invoice');

-- Coupon limit: FLAT1000 has one use.
insert into t values ('o2', public.create_order('e0000000-0000-4000-8000-000000000001', 'FLAT1000'));
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e5');
select pg_temp.expect_error($s$select public.create_order('e0000000-0000-4000-8000-000000000001', 'FLAT1000')$s$, 'coupon held by an open order elsewhere');

-- Manual payment by an admin.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_error($s$select public.admin_record_manual_payment((select (v->>'order_id')::uuid from t where k = 'o2'), 'UTR99999')$s$, 'learner cannot record a payment');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select pg_temp.expect_error($s$select public.admin_record_manual_payment((select (v->>'order_id')::uuid from t where k = 'o2'), 'x')$s$, 'manual payment needs a reference');
insert into t values ('inv2', to_jsonb(public.admin_record_manual_payment((select (v->>'order_id')::uuid from t where k = 'o2'), 'UTR99999')));
select pg_temp.expect((select v#>>'{}' from t where k = 'inv2') ~ '/000002$', 'invoice numbers have no gaps');
select pg_temp.expect((select count(*) from public.admin_orders('paid')) = 2, 'admin sees both paid orders');

-- Full-discount coupon: fulfilled at once, no payment step.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e5');
insert into t values ('o3', public.create_order('e0000000-0000-4000-8000-000000000001', 'FREE100'));
select pg_temp.expect((select v->>'status' = 'paid' and (v->>'total_paise')::int = 0 from t where k = 'o3'), '100% coupon enrolls straight away');
select pg_temp.expect(exists (select 1 from public.enrollments where user_id = auth.uid() and course_id = 'e0000000-0000-4000-8000-000000000001'), 'and the learner is in');
select pg_temp.expect_error($s$select public.create_order('e0000000-0000-4000-8000-000000000003')$s$, 'draft course cannot be ordered');

-- ---------------------------------------------------------------------------
-- Referral commission and refunds
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e4');
insert into t values ('aff', public.affiliate_summary());
select pg_temp.reset_user();
insert into public.referral_attributions (user_id, affiliate_id, code)
  values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e4', (select v->>'code' from t where k = 'aff'));
-- The e1 purchase above was before the attribution; buy a second course to see a commission.
insert into public.courses (id, slug, title, status, price_paise) values ('e0000000-0000-4000-8000-000000000004', 'second', 'Second', 'published', 100000);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
insert into t values ('o4', public.create_order('e0000000-0000-4000-8000-000000000004'));
select pg_temp.as_service();
select public.capture_order_payment((select (v->>'order_id')::uuid from t where k = 'o4'), 'test', 'pay_C', 118000);
select pg_temp.reset_user();
select pg_temp.expect((select amount_paise from public.commissions where source_id = 'pay_C') = 20000, 'referral commission on the price before GST');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error($s$select public.admin_refund_order((select (v->>'order_id')::uuid from t where k = 'o4'), 'changed mind')$s$, 'learner cannot refund');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
select pg_temp.expect_error($s$select public.admin_refund_order((select (v->>'order_id')::uuid from t where k = 'o4'), ' ')$s$, 'refund needs a reason');
insert into t values ('cn', to_jsonb(public.admin_refund_order((select (v->>'order_id')::uuid from t where k = 'o4'), 'Asked within 7 days')));
select pg_temp.expect((select v#>>'{}' from t where k = 'cn') ~ '^CN/[0-9]{4}-[0-9]{2}/000001$', 'refund issues a credit note');
select pg_temp.expect(to_jsonb(public.admin_refund_order((select (v->>'order_id')::uuid from t where k = 'o4'), 'again')) = (select v from t where k = 'cn'), 'refunding twice does nothing more');
select pg_temp.reset_user();
select pg_temp.expect(not exists (select 1 from public.enrollments where user_id = '00000000-0000-0000-0000-0000000000e1' and course_id = 'e0000000-0000-4000-8000-000000000004'), 'refund removes access');
select pg_temp.expect((select status from public.commissions where source_id = 'pay_C') = 'reversed', 'refund reverses the commission');
select pg_temp.expect(exists (select 1 from public.audit_log where action = 'order.refunded'), 'refund is audited');

-- Cancel and expiry
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
insert into t values ('o5', public.create_order('e0000000-0000-4000-8000-000000000004'));
select public.cancel_order((select (v->>'order_id')::uuid from t where k = 'o5'));
select pg_temp.expect((public.get_order((select (v->>'order_id')::uuid from t where k = 'o5'))->>'status') = 'cancelled', 'learner can cancel an open order');
select pg_temp.as_service();
select pg_temp.expect(public.capture_order_payment((select (v->>'order_id')::uuid from t where k = 'o5'), 'test', 'pay_late', 118000) is not null,
  'a late payment on a cancelled order is still honoured');
select pg_temp.reset_user();

\echo 'BILLING TESTS PASSED'
rollback;
