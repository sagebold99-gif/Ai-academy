-- Two tiers per course: self-paced (price_paise) and live cohort (cohort_price_paise), with seats and cohort perks.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'tier-admin@test.in', '{"full_name":"Tier Admin"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'tier-a@test.in', '{"full_name":"Tier A"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'tier-b@test.in', '{"full_name":"Tier B"}'),
  ('00000000-0000-0000-0000-0000000000d4', 'tier-c@test.in', '{"full_name":"Tier C"}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000d1', 'admin');
insert into public.courses (id, slug, title, status, price_paise) values
  ('d0000000-0000-4000-8000-000000000001', 'tier-course', 'Tier Course', 'published', 1999900);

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

update public.billing_settings set seller_gstin = '24ABCDE1234F1Z5', seller_state_code = '24' where id;

-- No cohort tier yet ------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_error($s$select public.quote_order_tier('d0000000-0000-4000-8000-000000000001', null, 'cohort')$s$,
  'no cohort tier: a cohort quote is refused');
select pg_temp.expect((public.quote_order('d0000000-0000-4000-8000-000000000001') ->> 'list_paise')::bigint = 1999900,
  'the old self-paced quote still works');
select pg_temp.expect_error($s$select public.staff_save_cohort_tier('d0000000-0000-4000-8000-000000000001', 7500000, null, 2, null)$s$,
  'a learner cannot add a cohort tier');
select pg_temp.reset_user();

-- The admin adds one: ₹75,000, 2 seats ---------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error($s$select public.staff_save_cohort_tier('d0000000-0000-4000-8000-000000000001', 0, null, 2, null)$s$,
  'a zero cohort price is refused');
select public.staff_save_cohort_tier('d0000000-0000-4000-8000-000000000001', 7500000, '2027-02-01', 2, 'Weekly live class and a capstone review');
select pg_temp.reset_user();
select pg_temp.expect((select cohort_price_paise = 7500000 and cohort_seats = 2 from public.courses where slug = 'tier-course'),
  'the cohort tier is saved');
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'course.cohort_tier_saved'), 'and audited');

-- Learner A buys the cohort, learner B the self-paced tier ---------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select (public.quote_order_tier('d0000000-0000-4000-8000-000000000001', null, 'cohort')) as q \gset
select pg_temp.expect((:'q'::jsonb ->> 'list_paise')::bigint = 7500000 and (:'q'::jsonb ->> 'total_paise')::bigint = 8850000
                      and :'q'::jsonb ->> 'course_title' = 'Tier Course (live cohort)', 'the cohort quote uses the cohort price, with GST');
select public.create_order_tier('d0000000-0000-4000-8000-000000000001', null, 'cohort') ->> 'order_id' as order_a \gset
select pg_temp.expect_error($s$select public.quote_order_tier('d0000000-0000-4000-8000-000000000001', null, 'gold')$s$, 'unknown tier refused');
select pg_temp.reset_user();
select pg_temp.expect((select tier = 'cohort' and course_title = 'Tier Course (live cohort)' from public.orders where id = :'order_a'),
  'the order records the tier and an invoice line that names it');
select public.fulfil_order(:'order_a', 'manual', 'UPI-TIER-1', 8850000);
select pg_temp.expect((select tier = 'cohort' from public.enrollments where user_id = '00000000-0000-0000-0000-0000000000d2'
                        and course_id = 'd0000000-0000-4000-8000-000000000001'), 'paying enrolls them in the cohort');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select public.create_order('d0000000-0000-4000-8000-000000000001') ->> 'order_id' as order_b \gset
select pg_temp.reset_user();
select public.fulfil_order(:'order_b', 'manual', 'UPI-TIER-2', 2359882);
select pg_temp.expect((select tier = 'self_paced' from public.enrollments where user_id = '00000000-0000-0000-0000-0000000000d3'
                        and course_id = 'd0000000-0000-4000-8000-000000000001'), 'the old checkout enrolls self-paced');

-- Perks -------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select pg_temp.expect(public.my_course_tier('d0000000-0000-4000-8000-000000000001') = 'self_paced', 'B sees their tier');
select pg_temp.expect((select not (public.session_request_mine() ->> 'eligible')::boolean), 'self-paced learners cannot ask for 1:1 sessions');
select pg_temp.expect_error($s$select public.create_order_tier('d0000000-0000-4000-8000-000000000001', null, 'cohort')$s$,
  'a self-paced learner is pointed to the Help page to move to the cohort');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect((select (public.session_request_mine() ->> 'eligible')::boolean), 'cohort learners can');
select pg_temp.reset_user();

insert into public.live_sessions (id, course_id, title, starts_at, duration_minutes, provider, join_url, recording_url, audience) values
  ('d2000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Cohort class', now() - interval '5 minutes', 60,
   'google_meet', 'https://meet.google.com/aaa-bbbb-ccc', 'https://youtu.be/rec1', 'cohort'),
  ('d2000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'Open class', now() - interval '5 minutes', 60,
   'google_meet', 'https://meet.google.com/ddd-eeee-fff', null, 'all');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select pg_temp.expect((select (x ->> 'cohort_only')::boolean and x ->> 'join_url' is null and x ->> 'recording_url' is null
                       from public.live_session_links('d2000000-0000-4000-8000-000000000001') x), 'a cohort class gives self-paced learners no link');
select pg_temp.expect((public.live_session_links('d2000000-0000-4000-8000-000000000002') ->> 'join_url') is not null,
  'an open class still does');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect((public.live_session_links('d2000000-0000-4000-8000-000000000001') ->> 'join_url') is not null,
  'cohort learners get the cohort class link');
select pg_temp.reset_user();

-- Seats: 2 seats, A holds one; C's open order holds the other ---------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d4');
select public.create_order_tier('d0000000-0000-4000-8000-000000000001', null, 'cohort') ->> 'order_id' as order_c \gset
select pg_temp.reset_user();
select pg_temp.expect(public.cohort_seats_left('d0000000-0000-4000-8000-000000000001') = 0, 'both seats are held');
select pg_temp.expect(public.cohort_seats_left('d0000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-0000000000d4') = 1,
  'C''s own open order does not count against C');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d5', 'tier-d@test.in');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d5');
select pg_temp.expect_error($s$select public.create_order_tier('d0000000-0000-4000-8000-000000000001', null, 'cohort')$s$,
  'a full cohort refuses new orders');
select pg_temp.expect((public.quote_order_tier('d0000000-0000-4000-8000-000000000001', null, 'self_paced') ->> 'tier') = 'self_paced',
  'the self-paced tier stays on sale');
select pg_temp.reset_user();

-- Removing the cohort tier clears its details
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select public.staff_save_cohort_tier('d0000000-0000-4000-8000-000000000001', null, '2027-02-01', 2, 'x');
select pg_temp.reset_user();
select pg_temp.expect((select cohort_price_paise is null and cohort_seats is null and cohort_details is null and cohort_starts_on is null
                       from public.courses where slug = 'tier-course'), 'removing the cohort tier clears its details');

select pg_temp.expect(not has_function_privilege('authenticated', 'public.price_order(uuid, uuid, text, text)', 'execute'),
  'pricing internals stay closed');
select pg_temp.expect(not has_function_privilege('anon', 'public.create_order_tier(uuid, text, text)', 'execute'),
  'anonymous visitors cannot order');

\echo COURSE TIERS TESTS PASSED
rollback;
