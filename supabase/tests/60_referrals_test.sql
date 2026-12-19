-- Phase 6: referrals, commission ledger and payouts. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'aff@test.in', '{"full_name":"Asha Affiliate"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'buyer@test.in', '{"full_name":"Ravi Buyer"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'old@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000d4', 'plain@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000d5', 'ref-admin@test.in', '{"full_name":"Admin"}'),
  ('00000000-0000-0000-0000-0000000000d6', 'buyer2@test.in', '{}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'affiliate'),
  ('00000000-0000-0000-0000-0000000000d5', 'admin'),
  ('00000000-0000-0000-0000-0000000000d5', 'affiliate');
update public.profiles set created_at = now() - interval '400 days' where id = '00000000-0000-0000-0000-0000000000d3';

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;
create or replace function pg_temp.reset_user() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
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
grant all on t to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Codes and attribution
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into t values ('s1', public.affiliate_summary());
select pg_temp.expect((select v->>'code' from t where k = 's1') ~ '^[A-Z2-9]{8}$', 'affiliate gets an 8-character code on first visit');
select pg_temp.expect(public.affiliate_summary()->>'code' = (select v->>'code' from t where k = 's1'), 'the code stays the same');
select pg_temp.expect((public.affiliate_summary()->>'commission_pct')::int = 20, 'default commission is 20%');
select pg_temp.expect(not public.claim_referral((select v->>'code' from t where k = 's1')), 'affiliate cannot refer themselves');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d4');
select pg_temp.expect_error('select public.affiliate_summary()', 'non-affiliate has no portal');
select pg_temp.expect_error('select * from public.commissions', 'learners cannot read the ledger table');
select pg_temp.expect_error('select * from public.referral_codes', 'learners cannot list codes');
select pg_temp.expect_error($s$select public.record_referral_sale('x', auth.uid(), null, 100)$s$, 'learners cannot book commissions');
select pg_temp.expect_error('select * from public.admin_payouts()', 'learners cannot list payouts');

select pg_temp.as_anon();
select pg_temp.expect_error($s$select public.claim_referral('ABCDEFGH')$s$, 'anon cannot claim a referral');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect(not public.claim_referral('bad code!'), 'malformed code is ignored');
select pg_temp.expect(not public.claim_referral('ZZZZZZZZ'), 'unknown code is ignored');
select pg_temp.expect(public.claim_referral(lower((select v->>'code' from t where k = 's1'))), 'new learner is attributed (code is case-insensitive)');
select pg_temp.expect(not public.claim_referral((select v->>'code' from t where k = 's1')), 'second claim does nothing');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d5');
insert into t values ('s5', public.affiliate_summary());
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect(not public.claim_referral((select v->>'code' from t where k = 's5')), 'an attributed learner cannot switch affiliate');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select pg_temp.expect(not public.claim_referral((select v->>'code' from t where k = 's1')), 'an account older than the window is not attributed');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) from public.referral_attributions where affiliate_id = '00000000-0000-0000-0000-0000000000d1') = 1, 'one attribution recorded');

-- ---------------------------------------------------------------------------
-- Sales (as the billing service)
-- ---------------------------------------------------------------------------
insert into t values ('c1', to_jsonb(public.record_referral_sale('pay_1', '00000000-0000-0000-0000-0000000000d2', null, 100000)));
select pg_temp.expect((select v from t where k = 'c1') <> 'null'::jsonb, 'captured sale books a commission');
select pg_temp.expect(to_jsonb(public.record_referral_sale('pay_1', '00000000-0000-0000-0000-0000000000d2', null, 100000)) = (select v from t where k = 'c1'), 'a retried webhook returns the same commission');
select pg_temp.expect((select count(*) from public.commissions where source_id = 'pay_1') = 1, 'still one row after the retry');
select pg_temp.expect((select amount_paise from public.commissions where source_id = 'pay_1') = 20000, '20% of Rs 1000 is Rs 200');
select pg_temp.expect(public.record_referral_sale('pay_x', '00000000-0000-0000-0000-0000000000d4', null, 100000) is null, 'no commission for a learner without a referrer');
select pg_temp.expect(public.record_referral_sale('pay_0', '00000000-0000-0000-0000-0000000000d2', null, 0) is null, 'free enrollment books nothing');
select pg_temp.expect_error($s$select public.record_referral_sale('pay_n', '00000000-0000-0000-0000-0000000000d2', null, -5)$s$, 'negative amount refused');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect((public.affiliate_summary()->>'on_hold_paise')::int = 20000, 'new commission waits for the refund window');
select pg_temp.expect((public.affiliate_summary()->>'available_paise')::int = 0, 'nothing available yet');
select pg_temp.expect((select count(*) from public.my_commissions()) = 1, 'affiliate sees the sale');
select pg_temp.expect_error('select public.request_payout()', 'no payout without a UPI ID');
select pg_temp.expect_error($s$select public.set_payout_upi('not a upi')$s$, 'bad UPI ID refused');
select public.set_payout_upi('asha.aff@okbank');
select pg_temp.expect(public.affiliate_summary()->>'upi_id' = 'asha.aff@okbank', 'UPI ID saved');
select pg_temp.reset_user();

update public.commissions set available_at = now() - interval '1 minute' where source_id = 'pay_1';

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect((public.affiliate_summary()->>'available_paise')::int = 20000, 'available after the hold');
select pg_temp.expect_error('select public.request_payout()', 'below the Rs 500 minimum');
select pg_temp.expect_error('select public.admin_save_referral_settings(20, 14, 30, 10000)', 'affiliate cannot change settings');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d5');
select pg_temp.expect_error('select public.admin_save_referral_settings(95, 14, 30, 10000)', 'commission over 90% refused');
select public.admin_save_referral_settings(20, 14, 30, 10000);
select pg_temp.expect((public.admin_referral_settings()->>'min_payout_paise')::int = 10000, 'minimum lowered to Rs 100');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into t values ('p1', to_jsonb(public.request_payout()));
select pg_temp.expect((select amount_paise from public.my_payouts() limit 1) = 20000, 'payout asks for the whole balance');
select pg_temp.expect((public.affiliate_summary()->>'available_paise')::int = 0, 'balance moves into the request');
select pg_temp.expect_error('select public.request_payout()', 'one open request at a time');
select pg_temp.expect_error($s$select public.set_payout_upi('other@okbank')$s$, 'UPI ID locked while a payout is open');
select pg_temp.expect_error($s$select public.admin_decide_payout((select v#>>'{}' from t where k = 'p1')::uuid, 'approve')$s$, 'affiliate cannot approve');

-- ---------------------------------------------------------------------------
-- Admin decisions
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d5');
select pg_temp.expect((select count(*) from public.admin_payouts('requested')) = 1, 'admin sees the request');
select pg_temp.expect_error($s$select public.admin_decide_payout((select v#>>'{}' from t where k = 'p1')::uuid, 'paid', 'UTR12345')$s$, 'cannot mark paid before approval');
select public.admin_decide_payout((select v#>>'{}' from t where k = 'p1')::uuid, 'approve');
select pg_temp.expect_error($s$select public.admin_decide_payout((select v#>>'{}' from t where k = 'p1')::uuid, 'paid', ' ')$s$, 'paid needs a reference');
select public.admin_decide_payout((select v#>>'{}' from t where k = 'p1')::uuid, 'paid', 'UTR12345');
select pg_temp.expect_error($s$select public.admin_decide_payout((select v#>>'{}' from t where k = 'p1')::uuid, 'reject', null, 'oops')$s$, 'a paid payout cannot be rejected');
select pg_temp.reset_user();
select pg_temp.expect((select status from public.commissions where source_id = 'pay_1') = 'paid', 'commission marked paid');
select pg_temp.expect(exists (select 1 from public.audit_log where action = 'payout.paid'), 'payment is in the audit log');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect((public.affiliate_summary()->>'paid_paise')::int = 20000, 'paid total shows Rs 200');
select pg_temp.reset_user();

-- ---------------------------------------------------------------------------
-- Refunds
-- ---------------------------------------------------------------------------
select pg_temp.expect(public.reverse_referral_sale('pay_1') = 'clawback', 'refund after payout books a clawback');
select pg_temp.expect(public.reverse_referral_sale('pay_1') = 'clawback', 'a repeated refund does nothing more');
select pg_temp.expect((select count(*) from public.commissions where source_id = 'pay_1') = 2, 'one sale row and one clawback row');
select pg_temp.expect(public.affiliate_available_paise('00000000-0000-0000-0000-0000000000d1') = -20000, 'clawback comes off the next payout');

select public.record_referral_sale('pay_2', '00000000-0000-0000-0000-0000000000d2', null, 50000);
select pg_temp.expect(public.reverse_referral_sale('pay_2', 'refund') = 'reversed', 'refund inside the hold reverses the commission');
select pg_temp.expect(public.reverse_referral_sale('nope') = 'none', 'unknown payment is ignored');

-- Reject flow: a new sale brings the balance to +Rs 200.
select public.record_referral_sale('pay_3', '00000000-0000-0000-0000-0000000000d2', null, 200000, now() - interval '30 days');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect((public.affiliate_summary()->>'available_paise')::int = 20000, 'Rs 400 sale minus Rs 200 clawback');
insert into t values ('p2', to_jsonb(public.request_payout()));
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d5');
select pg_temp.expect_error($s$select public.admin_decide_payout((select v#>>'{}' from t where k = 'p2')::uuid, 'reject')$s$, 'rejecting needs a reason');
select public.admin_decide_payout((select v#>>'{}' from t where k = 'p2')::uuid, 'reject', null, 'UPI ID did not match the name');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect((public.affiliate_summary()->>'available_paise')::int = 20000, 'rejected money returns to the balance');
select public.set_payout_upi('asha@newbank');

-- Refund while the sale sits in an open request closes the request.
insert into t values ('p3', to_jsonb(public.request_payout()));
select pg_temp.reset_user();
select pg_temp.expect(public.reverse_referral_sale('pay_3') = 'reversed', 'refund of a sale inside an open request');
select pg_temp.expect((select status from public.payouts where id = (select (v#>>'{}')::uuid from t where k = 'p3')) = 'rejected', 'request closes when nothing is left to pay');
select pg_temp.expect(public.affiliate_available_paise('00000000-0000-0000-0000-0000000000d1') = -20000, 'only the clawback remains');

-- Self-decision and role removal.
select public.record_referral_sale('pay_4', '00000000-0000-0000-0000-0000000000d6', null, 100000);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d6');
select pg_temp.expect(public.claim_referral((select v->>'code' from t where k = 's5')), 'second learner referred by the admin-affiliate');
select pg_temp.reset_user();
select public.record_referral_sale('pay_5', '00000000-0000-0000-0000-0000000000d6', null, 100000, now() - interval '30 days');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d5');
select public.set_payout_upi('admin@okbank');
insert into t values ('p4', to_jsonb(public.request_payout()));
select pg_temp.expect_error($s$select public.admin_decide_payout((select v#>>'{}' from t where k = 'p4')::uuid, 'approve')$s$, 'an admin cannot approve their own payout');
select pg_temp.expect_error($s$select public.admin_update_referral_code('00000000-0000-0000-0000-0000000000d1', true, 95)$s$, 'custom rate over 90% refused');
select public.admin_update_referral_code('00000000-0000-0000-0000-0000000000d1', false, 30);
select pg_temp.expect((select count(*) from public.admin_affiliates()) = 2, 'admin lists both affiliates');
select pg_temp.reset_user();
select pg_temp.expect(public.record_referral_sale('pay_6', '00000000-0000-0000-0000-0000000000d2', null, 100000) is null, 'a turned-off code earns nothing');
delete from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000d1' and role = 'affiliate';
update public.referral_codes set is_active = true where affiliate_id = '00000000-0000-0000-0000-0000000000d1';
select pg_temp.expect(public.record_referral_sale('pay_7', '00000000-0000-0000-0000-0000000000d2', null, 100000) is null, 'a former affiliate earns nothing');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error('select public.affiliate_summary()', 'a former affiliate loses the portal');
select pg_temp.reset_user();

\echo 'REFERRAL TESTS PASSED'
rollback;
