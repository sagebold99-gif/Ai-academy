-- Paid checkout stays closed until the seller's GSTIN and state are saved (B12).
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'gate-buyer@test.in', '{"full_name":"Gate Buyer"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'gate-admin@test.in', '{"full_name":"Gate Admin"}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000c2', 'admin');
insert into public.courses (id, slug, title, status, price_paise) values
  ('c0000000-0000-4000-8000-000000000001', 'gate-paid', 'Gate Paid', 'published', 150000),
  ('c0000000-0000-4000-8000-000000000002', 'gate-free', 'Gate Free', 'published', 0);

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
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

update public.billing_settings set seller_gstin = null, seller_state_code = null where id;
-- An order left from before the gate, as on production.
insert into public.orders (user_id, course_id, course_title, list_paise, taxable_paise, gst_rate, cgst_paise, sgst_paise, total_paise,
                           buyer_name, buyer_email, expires_at)
values ('00000000-0000-0000-0000-0000000000c1', 'c0000000-0000-4000-8000-000000000001', 'Gate Paid', 150000, 150000, 18,
        13500, 13500, 177000, 'Gate Buyer', 'gate-buyer@test.in', now() + interval '30 minutes')
returning id as old_order \gset

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect(not public.paid_checkout_open(), 'checkout is closed without a GSTIN and state');
select pg_temp.expect_error($s$select public.quote_order('c0000000-0000-4000-8000-000000000001')$s$, 'a paid course cannot be quoted');
select pg_temp.expect_error($s$select public.create_order('c0000000-0000-4000-8000-000000000001')$s$, 'a paid course cannot be ordered');
select pg_temp.expect_error($s$select public.quote_order('c0000000-0000-4000-8000-000000000002')$s$,
  'a free course still goes through enrollment, not checkout');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect_error(format($s$select public.admin_record_manual_payment(%L, 'UPI123456')$s$, :'old_order'),
  'a manual payment cannot be recorded while checkout is closed');
-- A state alone is not enough.
select public.admin_save_billing_settings('AI Academy', null, '24', null, 18, 30);
select pg_temp.expect(not public.paid_checkout_open(), 'a state without a GSTIN keeps checkout closed');
select public.admin_save_billing_settings('AI Academy', '24ABCDE1234F1Z5', '24', 'Ahmedabad', 18, 30);
select pg_temp.expect(public.paid_checkout_open(), 'checkout opens once the GSTIN and state are saved');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((public.quote_order('c0000000-0000-4000-8000-000000000001') ->> 'total_paise')::bigint = 177000,
  'the paid course can be quoted again, with 18% GST');
select pg_temp.reset_user();

select pg_temp.expect(not has_function_privilege('anon', 'public.paid_checkout_open()', 'execute'),
  'anonymous visitors cannot call it');

\echo CHECKOUT GATE TESTS PASSED
rollback;
