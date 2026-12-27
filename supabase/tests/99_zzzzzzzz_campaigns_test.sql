-- Occasion campaigns (docs/automation/campaigns.md): the calendar, the 5 to 10 percent and 7 day limits, the Campaign
-- manager's chain (propose, launch, announce, close, review), the coupon, the counts and access. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000ca01', 'camp-owner@test.in', '{"full_name":"Camp Owner"}'),
  ('00000000-0000-0000-0000-00000000ca02', 'camp-a@test.in', '{"full_name":"Farah Qureshi"}'),
  ('00000000-0000-0000-0000-00000000ca03', 'camp-b@test.in', '{"full_name":"Joseph Kurian"}'),
  ('00000000-0000-0000-0000-00000000ca04', 'camp-admin@test.in', '{"full_name":"Second Admin"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-00000000ca01', 'admin'), ('00000000-0000-0000-0000-00000000ca04', 'admin');
insert into public.courses (id, slug, title, status, price_paise) values
  ('ca000000-0000-4000-8000-000000000001', 'camp-course', 'Camp Course', 'published', 2000000);
update ops.settings set superadmin_id = '00000000-0000-0000-0000-00000000ca01';
update public.billing_settings set seller_gstin = '24ABCDE1234F1Z5', seller_state_code = '24' where id;

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role anon';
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
-- Today in India, and the two-digit year the codes end with.
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- The limits hold in the tables themselves ------------------------------------------------------
select pg_temp.expect_error($s$insert into public.campaign_occasions (name, starts_on, ends_on, percent) values ('Too much', current_date, current_date, 11)$s$,
  'an occasion above 10 percent is refused');
select pg_temp.expect_error($s$insert into public.campaign_occasions (name, starts_on, ends_on, percent) values ('Too little', current_date, current_date, 4)$s$,
  'an occasion under 5 percent is refused');
select pg_temp.expect_error($s$insert into public.campaign_occasions (name, starts_on, ends_on, percent) values ('Too long', current_date, current_date + 7, 5)$s$,
  'an occasion longer than 7 days is refused');
select pg_temp.expect_error($s$insert into public.campaigns (name, code, percent, starts_at, ends_at, banner) values ('Big sale', 'BIGSALE99', 25, now(), now() + interval '1 day', 'Big sale: 25% off with BIGSALE99')$s$,
  'a campaign above 10 percent is refused');
select pg_temp.expect_error($s$insert into public.campaigns (name, code, percent, starts_at, ends_at, banner) values ('Long sale', 'LONGSALE99', 5, now(), now() + interval '8 days', 'Long sale: 5% off with LONGSALE99')$s$,
  'a campaign longer than 7 days is refused');

-- The calendar: only the superadmin writes it -----------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca02');
select pg_temp.expect_error($s$select public.admin_campaign_occasion_save(null, 'Republic Day', current_date + 3, current_date + 7, 5, null, true)$s$,
  'a learner cannot add an occasion');
select pg_temp.expect_error($s$select * from public.admin_campaigns()$s$, 'or list campaigns');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca04');
select pg_temp.expect_error($s$select public.admin_campaign_occasion_save(null, 'Republic Day', current_date + 3, current_date + 7, 5, null, true)$s$,
  'another admin cannot change the calendar');
select pg_temp.expect((select count(*) = 0 from public.admin_campaign_occasions()), 'but can read it');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select pg_temp.expect_error($s$select public.admin_campaign_occasion_save(null, 'Republic Day', current_date, current_date, 12, null, true)$s$,
  'the superadmin cannot go above 10 percent either');
select pg_temp.expect_error($s$select public.admin_campaign_occasion_save(null, 'Republic Day', current_date, current_date + 9, 5, null, true)$s$,
  'or past 7 days');
select public.admin_campaign_occasion_save(null, 'Republic Day', pg_temp.today() + 3, pg_temp.today() + 7, 5, 'Five days around 26 January', true) as occ_a
\gset
select public.admin_campaign_occasion_save(null, 'Far Away Day', pg_temp.today() + 60, pg_temp.today() + 62, 10, null, true) as occ_far
\gset
select pg_temp.expect_error($s$select public.admin_campaign_occasion_save(null, 'Far Away Day', current_date + 60, current_date + 61, 5, null, true)$s$,
  'adding an occasion that is already on the calendar is refused, not overwritten');
select pg_temp.expect_error($s$select public.admin_campaign_occasion_delete(gen_random_uuid())$s$, 'deleting an occasion that is gone says so');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 and bool_or(percent = 10) from public.campaign_occasions), 'two occasions are on the calendar');
select pg_temp.expect((select count(*) = 2 from public.audit_log where action = 'campaign.occasion_saved'), 'and audited');

-- The scanner proposes the next occasion, once, and only while the agent is on ------------------------
select pg_temp.expect((select built and not enabled and persona = 'Esha' and department = 'marketing' from ops.agents where key = 'campaign-manager'),
  'the Campaign manager is built and off');
select pg_temp.expect(ops.scan_run(true) ->> 'campaigns' is null, 'its scanner does not run while it is off');
update ops.agents set enabled = true where key = 'campaign-manager';
select pg_temp.expect((ops.scan_run(true) ->> 'campaigns')::int = 1, 'the occasion 3 days away becomes a proposal');
select pg_temp.expect((ops.scan_run(true) ->> 'campaigns')::int = 0, 'scanning again creates nothing; the far occasion waits');
select id as camp_a, code as code_a from public.campaigns where occasion_id = :'occ_a'
\gset
select pg_temp.expect((select status = 'proposed' and percent = 5 and name = 'Republic Day offer'
                              and code = 'REPUBLICDAY' || to_char(pg_temp.today() + 3, 'YY')
                              and starts_at = ((pg_temp.today() + 3)::timestamp at time zone 'Asia/Kolkata')
                              and ends_at = ((pg_temp.today() + 8)::timestamp at time zone 'Asia/Kolkata')
                              and banner like '%5% off every course%' and position(code in banner) > 0
                         from public.campaigns where id = :'camp_a'),
  'the proposal has the occasion''s terms, a code and a default banner line, in IST days');
select pg_temp.expect((select count(*) = 0 from public.coupons where code = :'code_a'), 'no coupon exists before approval');
select pg_temp.expect((select count(*) = 0 from public.active_campaign()), 'and nothing shows on the site');
select pg_temp.expect((select state = 'queued' and input -> 'campaign' ->> 'code' = :'code_a'
                              and input -> 'campaign' -> 'courses' @> '[{"slug": "camp-course", "price_paise": 2000000}]'::jsonb
                              and input -> 'past' = '[]'::jsonb
                         from ops.tasks where idem_key = 'campaign-plan:' || :'camp_a'),
  'the agent gets a task with the terms and the courses on sale');

-- The agent writes the banner line and the announcement; both wait for the superadmin ---------------------
create temp table plan as select id, input from ops.task_claim('campaign-manager', 5);
select pg_temp.expect((select count(*) = 1 from plan), 'the agent claims its task');
select ops.task_finish((select id from plan),
  jsonb_build_object('banner', 'Republic Day offer: 5% off every course until the 26th. Use code ' || :'code_a' || '.'),
  jsonb_build_array(
    jsonb_build_object('type', 'campaign.launch', 'key', 'launch', 'input', jsonb_build_object(
      'campaign_id', :'camp_a', 'campaign', (select input -> 'campaign' from plan), 'past', '[]'::jsonb,
      'draft', 'Republic Day offer: 5% off every course until the 26th. Use code ' || :'code_a' || '.',
      'draft_label', 'Banner line on the site',
      'owner_brief', '{"title": "Republic Day offer: 5% off", "summary": "A campaign.", "risk": "medium"}'::jsonb)),
    jsonb_build_object('type', 'campaign.announce', 'key', 'announce', 'input', jsonb_build_object(
      'campaign_id', :'camp_a', 'subject', 'Republic Day offer: 5% off every course',
      'draft', 'Hi there, every course is 5% off for the Republic Day week. Use code ' || :'code_a' || ' at checkout. The Ship AI Academy team',
      'draft_label', 'Email text',
      'owner_brief', '{"title": "Offer email", "summary": "An email.", "risk": "medium"}'::jsonb))));
select id as launch_a from ops.tasks where type = 'campaign.launch' and input ->> 'campaign_id' = :'camp_a'
\gset
select id as announce_a from ops.tasks where type = 'campaign.announce' and input ->> 'campaign_id' = :'camp_a'
\gset
select pg_temp.expect((select count(*) = 2 and bool_and(state = 'awaiting_owner') from ops.tasks where id in (:launch_a, :announce_a)),
  'the launch and the announcement wait for the superadmin');
select pg_temp.expect((select banner like '%until the 26th%' from public.campaigns where id = :'camp_a'), 'the agent''s banner line is saved on the campaign');
select pg_temp.expect((select count(*) = 2 from ops.action_policy where action in ('campaign.launch', 'campaign.announce')
                        and critical and level = 'ask' and ceiling = 'ask' and not on_phone),
  'both are critical on the desk: always ask, never a phone button');

select pg_temp.as_user('00000000-0000-0000-0000-00000000ca04');
select pg_temp.expect_error('select public.ops_owner_decide(' || :launch_a || ', ''approve'')', 'another admin cannot launch a campaign');
select pg_temp.expect_error($s$select public.admin_campaign_save('$s$ || :'camp_a' || $s$', 10, current_date, current_date + 2)$s$,
  'or change its terms');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select pg_temp.expect_error('select public.ops_owner_decide(' || :announce_a || ', ''approve'')',
  'the announcement cannot go before the campaign is approved');

-- The superadmin changes the terms before approving: 10 percent, from today for 3 days ----------------------
select pg_temp.expect_error($s$select public.admin_campaign_save('$s$ || :'camp_a' || $s$', 11, current_date, current_date + 2)$s$,
  'above 10 percent is refused');
select pg_temp.expect_error($s$select public.admin_campaign_save('$s$ || :'camp_a' || $s$', 10, current_date, current_date + 7)$s$,
  'longer than 7 days is refused');
select public.admin_campaign_save(:'camp_a', 10, pg_temp.today(), pg_temp.today() + 2);
select pg_temp.reset_user();
select pg_temp.expect((select state = 'sent_back' from ops.tasks where id = :launch_a) and (select state = 'rejected' from ops.tasks where id = :announce_a),
  'the drafts written for the old terms are withdrawn');
create temp table plan2 as select id, input from ops.task_claim('campaign-manager', 5);
select pg_temp.expect((select count(*) = 1 and bool_and(input ->> 'owner_note' like '%changed%' and (input -> 'campaign' ->> 'percent')::int = 10) from plan2),
  'and the agent is asked to write them again with the new terms');
select ops.task_finish((select id from plan2),
  jsonb_build_object('banner', 'Republic Day offer: 10% off every course until the 26th. Use code ' || :'code_a' || '.'),
  jsonb_build_array(
    jsonb_build_object('type', 'campaign.launch', 'key', 'launch', 'input', jsonb_build_object(
      'campaign_id', :'camp_a', 'draft', 'Republic Day offer: 10% off every course until the 26th. Use code ' || :'code_a' || '.',
      'owner_brief', '{"title": "Republic Day offer: 10% off", "summary": "A campaign.", "risk": "medium"}'::jsonb)),
    jsonb_build_object('type', 'campaign.announce', 'key', 'announce', 'input', jsonb_build_object(
      'campaign_id', :'camp_a', 'subject', 'Republic Day offer: 10% off every course',
      'draft', 'Hi there, every course is 5% off for the Republic Day week. Use code ' || :'code_a' || ' at checkout. The Ship AI Academy team',
      'owner_brief', '{"title": "Offer email", "summary": "An email.", "risk": "medium"}'::jsonb))));
select id as launch_a from ops.tasks where type = 'campaign.launch' and state = 'awaiting_owner' and input ->> 'campaign_id' = :'camp_a'
\gset
select id as announce_a from ops.tasks where type = 'campaign.announce' and state = 'awaiting_owner' and input ->> 'campaign_id' = :'camp_a'
\gset
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select pg_temp.expect_error('select public.ops_owner_decide(' || :launch_a || $s$, 'approve', null, '{"draft": "Republic Day offer: 10% off every course this week."}'::jsonb)$s$,
  'a banner line without the code is refused');
select pg_temp.expect_error('select public.ops_owner_decide(' || :launch_a || $s$, 'approve', null, '{"draft": "Republic Day offer: 15% off with $s$ || :'code_a' || $s$."}'::jsonb)$s$,
  'a banner line that names another discount is refused');
select public.ops_owner_decide(:launch_a, 'approve');
select pg_temp.reset_user();
select pg_temp.expect((select status = 'approved' and percent = 10 and approved_by = '00000000-0000-0000-0000-00000000ca01'
                              and banner like '%10% off every course%' and banner not like '%5\%%'
                         from public.campaigns where id = :'camp_a'),
  'approved with the changed terms and the rewritten banner line');
select pg_temp.expect((select kind = 'percent' and value = 10 and course_id is null and is_active
                              and valid_from = ((pg_temp.today())::timestamp at time zone 'Asia/Kolkata')
                              and valid_until = ((pg_temp.today() + 3)::timestamp at time zone 'Asia/Kolkata')
                              and note = 'Campaign: Republic Day offer'
                         from public.coupons where code = :'code_a'),
  'the coupon is created with the campaign''s discount and dates');
select pg_temp.expect((select count(*) = 1 from public.audit_log where action = 'coupon.created' and entity_id = :'code_a'), 'and audited');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select pg_temp.expect_error($s$select public.admin_campaign_save('$s$ || :'camp_a' || $s$', 5, current_date, current_date + 2)$s$,
  'an approved campaign''s terms cannot be changed');
select pg_temp.reset_user();

-- On the site and at checkout -----------------------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.expect((select count(*) = 1 and bool_and(code = :'code_a' and percent = 10 and banner like '%10%%') from public.active_campaign()),
  'visitors see the offer that is on');
select pg_temp.expect_error($s$select public.campaign_track('$s$ || :'camp_a' || $s$', 'view', repeat('a', 32), null)$s$, 'visitors cannot write counts');
select pg_temp.expect_error($s$select * from public.campaigns$s$, 'or read the campaign table');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-00000000ca02');
select public.quote_order('ca000000-0000-4000-8000-000000000001', :'code_a') as q
\gset
select pg_temp.expect((:'q'::jsonb ->> 'discount_paise')::bigint = 200000 and (:'q'::jsonb ->> 'taxable_paise')::bigint = 1800000,
  'the code takes 10 percent off the fee, before GST');
select public.create_order('ca000000-0000-4000-8000-000000000001', :'code_a') ->> 'order_id' as order_a
\gset
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca03');
select public.create_order('ca000000-0000-4000-8000-000000000001', :'code_a') ->> 'order_id' as order_b
\gset
select pg_temp.reset_user();
select public.fulfil_order(:'order_a', 'manual', 'UPI-CAMP-1', (select total_paise from public.orders where id = :'order_a'));

set local role service_role;
select pg_temp.expect(public.campaign_track(:'camp_a', 'view', repeat('a', 32), null), 'the website counts a view');
select pg_temp.expect(public.campaign_track(:'camp_a', 'view', repeat('a', 32), null), 'the same visitor again');
select pg_temp.expect(public.campaign_track(:'camp_a', 'view', repeat('b', 32), 'ca000000-0000-4000-8000-000000000001'), 'another visitor');
select pg_temp.expect(public.campaign_track(:'camp_a', 'checkout', repeat('a', 32), 'ca000000-0000-4000-8000-000000000001'), 'a checkout view');
select pg_temp.expect(not public.campaign_track(:'camp_a', 'view', 'not-a-hash', null), 'a malformed visitor key is ignored');
select pg_temp.expect(not public.campaign_track(:'camp_a', 'click', repeat('a', 32), null), 'an unknown kind is ignored');
select pg_temp.expect(not public.campaign_track(gen_random_uuid(), 'view', repeat('a', 32), null), 'a campaign that is not on is ignored');
reset role;

select ops.campaign_stats(:'camp_a') as st
\gset
select pg_temp.expect((:'st'::jsonb ->> 'views')::int = 2 and (:'st'::jsonb ->> 'checkouts')::int = 1, 'one count per visitor, day and kind');
select pg_temp.expect((:'st'::jsonb ->> 'orders')::int = 2 and (:'st'::jsonb ->> 'paid')::int = 1
                      and (:'st'::jsonb ->> 'revenue_paise')::bigint = 1800000 and (:'st'::jsonb ->> 'discount_paise')::bigint = 200000,
  'orders, sales, revenue before GST and the discount given');
select pg_temp.expect(:'st'::jsonb -> 'by_course' = '[{"title": "Camp Course", "paid": 1, "revenue_paise": 1800000}]'::jsonb
                      and jsonb_array_length(:'st'::jsonb -> 'by_day') = 3, 'by course and by day');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca04');
select pg_temp.expect((select count(*) = 1 and bool_and(is_live and status = 'approved' and (stats ->> 'paid')::int = 1 and occasion = 'Republic Day')
                         from public.admin_campaigns()), 'admins see the campaign, live, with its numbers');
select pg_temp.reset_user();

-- The announcement: only to subscribers who asked for offers ------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select pg_temp.expect_error('select public.ops_owner_decide(' || :announce_a || $s$, 'approve', null, '{"draft": "Hi there, every course is 10% off this week with code $s$ || :'code_a' || $s$. The Ship AI Academy team"}'::jsonb)$s$,
  'with nobody asking for offers, it cannot be sent');
select pg_temp.as_anon();
select public.newsletter_subscribe_offers('Offers.Yes@example.com', true);
select public.newsletter_subscribe_offers('offers.no@example.com', false);
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 2 and count(*) filter (where offers_ok) = 1 and bool_and(confirmed_at is null)
                         from notify.subscribers where email in ('offers.yes@example.com', 'offers.no@example.com')),
  'the offers choice is stored with an unconfirmed sign-up');
select pg_temp.as_anon();
select public.newsletter_subscribe_offers('offers.no@example.com', false);
select public.newsletter_subscribe_offers('offers.no@example.com', false);
select public.newsletter_subscribe_offers('offers.no@example.com', true);
select pg_temp.reset_user();
select pg_temp.expect((select not offers_ok from notify.subscribers where email = 'offers.no@example.com'),
  'a try past the per-address limit sends no email and changes no choice');
update notify.subscribers set confirmed_at = now() where email in ('offers.yes@example.com', 'offers.no@example.com');
select pg_temp.as_anon();
select public.newsletter_subscribe_offers('offers.no@example.com', true);
select pg_temp.reset_user();
select pg_temp.expect((select not offers_ok from notify.subscribers where email = 'offers.no@example.com'),
  'nobody can opt a confirmed subscriber in to offers');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select pg_temp.expect_error('select public.ops_owner_decide(' || :announce_a || $s$, 'approve', null, '{"draft": "Hi there, every course is 10% off this week at the academy. Come and have a look. The team"}'::jsonb)$s$,
  'an email without the code is refused');
select pg_temp.expect_error('select public.ops_owner_decide(' || :announce_a || ', ''approve'')',
  'an email that names 5 percent is refused: the campaign is 10');
select public.ops_owner_decide(:announce_a, 'approve', null, jsonb_build_object('draft',
  'Hi there, every course is 10% off for the Republic Day week. Use code ' || :'code_a' || ' at checkout. The Ship AI Academy team'));
select pg_temp.reset_user();
select pg_temp.expect_error($s$select public.ops_owner_decide(0, 'approve')$s$, 'sanity: deciding needs a signed-in superadmin');
select pg_temp.expect((select count(*) = 1 and bool_and(recipient = 'offers.yes@example.com' and payload ->> 'kind' = 'offer'
                              and payload ->> 'body' like '%10% off%' and payload ->> 'unsubscribeToken' ~ '^[0-9a-f]{64}$')
                         from notify.outbox where idempotency_key like 'offer:%'),
  'one offer email, to the subscriber who asked, with an unsubscribe token');
select pg_temp.expect((select output ->> 'recipients' = '1' from ops.tasks where id = :announce_a), 'the task records how many');
select ops.task_create('campaign.announce', jsonb_build_object('campaign_id', :'camp_a', 'subject', 'Again: 10% off',
  'draft', 'Hi there, a second draft of the same offer: 10% off with code ' || :'code_a' || ' this week. The team',
  'owner_brief', '{"title": "Offer email again", "summary": "An email.", "risk": "medium"}'::jsonb), null, 'camp-announce-again') as announce_again
\gset
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select public.ops_owner_decide(:announce_again, 'approve');
select pg_temp.reset_user();
select pg_temp.expect((select count(*) = 1 from notify.outbox where idempotency_key like 'offer:%'), 'a second approved draft never emails the same person twice');

-- After the last day: closed with its numbers, the coupon expired, one review ---------------------------------
update public.campaigns set starts_at = now() - interval '3 days', ends_at = now() - interval '1 minute' where id = :'camp_a';
update public.coupons set valid_from = now() - interval '3 days', valid_until = now() - interval '1 minute' where code = :'code_a';
select pg_temp.expect((select count(*) = 0 from public.active_campaign()), 'the offer is off the site once the window ends');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca02');
select pg_temp.expect_error($s$select public.quote_order('ca000000-0000-4000-8000-000000000001', '$s$ || :'code_a' || $s$')$s$, 'the code no longer works');
select pg_temp.reset_user();
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select pg_temp.expect_error($s$select public.admin_campaign_stop('$s$ || :'camp_a' || $s$')$s$, 'a campaign past its last day cannot be stopped');
select pg_temp.reset_user();
select pg_temp.expect((ops.scan_run(true) ->> 'campaigns')::int = 1, 'the scanner closes it and queues one review');
select pg_temp.expect((select status = 'ended' and closed_at is not null and (result ->> 'paid')::int = 1 and (result ->> 'views')::int = 2
                         from public.campaigns where id = :'camp_a'), 'the campaign is ended with its numbers kept');
select pg_temp.expect((select state = 'queued' and (input -> 'stats' ->> 'revenue_paise')::bigint = 1800000 and input ->> 'status' = 'ended'
                         from ops.tasks where idem_key = 'campaign-review:' || :'camp_a'), 'the review task carries the numbers');
create temp table review as select id from ops.task_claim('campaign-manager', 5);
select ops.task_finish((select id from review), '{"lessons": 1}'::jsonb,
  jsonb_build_array(jsonb_build_object('type', 'owner.report', 'key', 'report', 'input', jsonb_build_object(
    'owner_brief', '{"title": "Republic Day offer: 1 sale", "summary": "Results.", "risk": "low"}'::jsonb,
    'sections', '[{"label": "Numbers", "text": "1 sale"}]'::jsonb))),
  jsonb_build_array(jsonb_build_object('scope', 'dept:marketing', 'key', 'campaign.' || lower(:'code_a'),
    'value', '{"text": "Republic Day offer, 10% for 3 days: 1 sale."}'::jsonb)));
select pg_temp.expect((select count(*) = 1 from ops.tasks where type = 'owner.report' and state = 'awaiting_owner'
                        and input -> 'owner_brief' ->> 'title' like 'Republic Day offer%'), 'the report waits for the superadmin');
select pg_temp.expect((select count(*) = 1 from ops.memory where scope = 'dept:marketing' and key = 'campaign.' || lower(:'code_a')),
  'and the lesson is kept in the marketing memory');
select pg_temp.expect((ops.scan_run(true) ->> 'campaigns')::int = 0, 'a reviewed campaign is not reviewed twice');

-- A rejected launch closes the proposal; its occasion is not proposed again ------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select public.admin_campaign_occasion_save(null, 'Holi', pg_temp.today() + 5, pg_temp.today() + 6, 5, null, true) as occ_b
\gset
select pg_temp.reset_user();
select pg_temp.expect((ops.scan_run(true) ->> 'campaigns')::int = 1, 'the next occasion is proposed');
select id as camp_b, code as code_b from public.campaigns where occasion_id = :'occ_b'
\gset
select pg_temp.expect((select input -> 'past' -> 0 ->> 'name' = 'Republic Day offer' and (input -> 'past' -> 0 ->> 'paid')::int = 1
                         from ops.tasks where idem_key = 'campaign-plan:' || :'camp_b'), 'its task carries the earlier campaign''s numbers');
create temp table plan_b as select id from ops.task_claim('campaign-manager', 5);
select ops.task_finish((select id from plan_b), '{}'::jsonb, jsonb_build_array(
  jsonb_build_object('type', 'campaign.launch', 'key', 'launch', 'input', jsonb_build_object('campaign_id', :'camp_b',
    'draft', 'Holi offer: 5% off with ' || :'code_b', 'owner_brief', '{"title": "Holi offer", "summary": "A campaign.", "risk": "medium"}'::jsonb))));
select id as launch_b from ops.tasks where type = 'campaign.launch' and input ->> 'campaign_id' = :'camp_b'
\gset
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select public.ops_owner_decide(:launch_b, 'reject');
select pg_temp.reset_user();
select pg_temp.expect((ops.scan_run(true) ->> 'campaigns')::int = 0, 'after a rejection nothing new is proposed for that occasion');
select pg_temp.expect((select status = 'rejected' from public.campaigns where id = :'camp_b'), 'and the proposal is closed as rejected');
select pg_temp.expect((select count(*) = 0 from public.coupons where code = :'code_b'), 'with no coupon ever created');

-- Never two offers at once; stopping one early --------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select public.admin_campaign_occasion_save(null, 'Founders Week', pg_temp.today(), pg_temp.today() + 4, 5, null, true) as occ_c
\gset
select public.admin_campaign_occasion_save(null, 'Clash Day', pg_temp.today() + 2, pg_temp.today() + 3, 10, null, true) as occ_d
\gset
select pg_temp.reset_user();
select pg_temp.expect((ops.scan_run(true) ->> 'campaigns')::int = 1, 'the earlier of two clashing occasions is proposed');
select pg_temp.expect((ops.scan_run(true) ->> 'campaigns')::int = 0, 'the one that clashes with it is not');
select pg_temp.expect((select count(*) = 0 from public.campaigns where occasion_id = :'occ_d'), 'no campaign for the clash');
select id as camp_c, code as code_c from public.campaigns where occasion_id = :'occ_c'
\gset
create temp table plan_c as select id from ops.task_claim('campaign-manager', 5);
select ops.task_finish((select id from plan_c), '{}'::jsonb, jsonb_build_array(
  jsonb_build_object('type', 'campaign.launch', 'key', 'launch', 'input', jsonb_build_object('campaign_id', :'camp_c',
    'owner_brief', '{"title": "Founders Week offer", "summary": "A campaign.", "risk": "medium"}'::jsonb))));
select id as launch_c from ops.tasks where type = 'campaign.launch' and input ->> 'campaign_id' = :'camp_c'
\gset
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select public.ops_owner_decide(:launch_c, 'approve');
select pg_temp.expect((select count(*) = 1 from public.active_campaign() where code = :'code_c'), 'approved and on, with the default banner line');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca04');
select pg_temp.expect_error($s$select public.admin_campaign_stop('$s$ || :'camp_c' || $s$')$s$, 'another admin cannot stop it');
select pg_temp.as_user('00000000-0000-0000-0000-00000000ca01');
select public.admin_campaign_stop(:'camp_c');
select pg_temp.reset_user();
select pg_temp.expect((select status = 'stopped' and result is not null from public.campaigns where id = :'camp_c')
                      and (select not is_active from public.coupons where code = :'code_c')
                      and (select count(*) = 0 from public.active_campaign()),
  'stopping ends the offer at once and switches its coupon off');
select pg_temp.expect((ops.scan_run(true) ->> 'campaigns')::int = 2, 'a stopped campaign gets its review, and the clash is free to be proposed');

-- Access ---------------------------------------------------------------------------------------------------
select pg_temp.expect(not has_table_privilege('anon', 'public.campaigns', 'select') and not has_table_privilege('authenticated', 'public.campaigns', 'select')
                      and not has_table_privilege('authenticated', 'public.campaign_occasions', 'select')
                      and not has_table_privilege('authenticated', 'public.campaign_events', 'select'),
  'nobody reads the campaign tables directly');
select pg_temp.expect(has_function_privilege('anon', 'public.active_campaign()', 'execute')
                      and has_function_privilege('anon', 'public.newsletter_subscribe_offers(text, boolean)', 'execute')
                      and not has_function_privilege('anon', 'public.admin_campaigns()', 'execute')
                      and not has_function_privilege('authenticated', 'public.campaign_track(uuid, text, text, uuid)', 'execute')
                      and has_function_privilege('service_role', 'public.campaign_track(uuid, text, text, uuid)', 'execute')
                      and not has_function_privilege('authenticated', 'ops.scan_campaigns()', 'execute')
                      and not has_function_privilege('authenticated', 'ops.effect_campaign_launch(bigint, jsonb)', 'execute'),
  'visitors see the offer and can ask for offer emails; counts come only from the website; the rest is closed');

\echo CAMPAIGN TESTS PASSED
rollback;
