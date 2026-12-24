-- AI Academy readiness: database checks. READ ONLY: every statement is a SELECT, and readiness.mjs runs this file with
-- default_transaction_read_only=on, so even a mistake here cannot change data.
-- Output: one row per check, columns separated by "|":
--   area | check | status (pass, fail, todo, info) | detail | owner (R = Rishi, C = Claude) | how to fix
-- "fail" means something that should work is broken. "todo" means a service is not switched on yet.
-- readiness.mjs joins the statements below into one UNION ALL query (each one wrapped in brackets), so every statement
-- must return exactly these six text columns. :'newest' is replaced with the newest migration file's version.

-- 1. Migrations: every migration in the repo should be recorded. readiness.mjs passes the newest file name as :newest.
select 'Database', 'Migrations applied',
       case when max(version) >= :'newest' then 'pass' else 'fail' end,
       count(*) || ' recorded, newest ' || max(version) || ' (repo newest ' || :'newest' || ')',
       'R', 'Run the db-migrate-prod workflow (needs PROD_DATABASE_URL in the production-database environment)'
from supabase_migrations.schema_migrations;

-- 2. The academy's own health checks (ops.health_eval): clock, backups, restore, email, tutor, help desk, news, agents.
select 'Operations', h.label,
       case when h.ok then 'pass' else 'fail' end,
       coalesce(h.detail, ''), 'C', 'Admin > Week shows the same check; docs/automation/clock-and-health.md section 3'
from ops.health_eval() h;

-- 3. Courses, exams and certificates.
select 'Courses', 'Courses published',
       case when count(*) filter (where status = 'published' and slug not like 'test-%') >= 1 then 'pass' else 'todo' end,
       count(*) filter (where status = 'published') || ' published: ' || string_agg(slug, ', ' order by slug),
       'R', 'Instructor > course > Publish'
from public.courses;

select 'Courses', 'Test data on the live site',
       case when count(*) = 0 then 'pass' else 'todo' end,
       case when count(*) = 0 then 'no [TEST] course is public'
            else count(*) || ' test course(s) published: ' || string_agg(slug, ', ') end,
       'R', 'Unpublish or delete the [TEST] course before launch (Instructor > course > Details)'
from public.courses where status = 'published' and (slug like 'test-%' or title ilike '[TEST]%');

select 'Courses', 'Final exams published',
       case when count(*) > 0 and count(*) = count(*) filter (where status = 'published') then 'pass' else 'todo' end,
       count(*) filter (where status = 'published') || ' of ' || count(*) || ' published',
       'R', 'Instructor > course > Exams > Publish'
from public.exams;

select 'Courses', 'Live cohort price and start date set',
       case when count(*) filter (where cohort_price_paise is not null and cohort_starts_on is not null) = count(*) then 'pass' else 'todo' end,
       count(*) filter (where cohort_price_paise is not null and cohort_starts_on is not null) || ' of ' || count(*) ||
       ' paid courses have a cohort price and start date',
       'R', 'Instructor > course > Details > Live cohort (docs/course-tiers.md)'
from public.courses where status = 'published' and price_paise > 0 and slug not like 'test-%';

select 'Courses', 'Certificates issued', 'info', count(*) || ' issued so far', 'C', ''
from public.certificates;

-- 4. Payments and invoices.
select 'Payments', 'Business details for invoices (seller, GSTIN, state, address)',
       case when seller_gstin is not null and seller_state_code is not null and seller_address is not null then 'pass' else 'todo' end,
       'seller ' || seller_name || ', GSTIN ' || case when seller_gstin is null then 'missing' else 'saved' end ||
       ', state ' || coalesce(seller_state_code, 'missing') || ', address ' || case when seller_address is null then 'missing' else 'saved' end,
       'R', 'Admin > Billing (docs/prod-setup.md section 2)'
from public.billing_settings;

select 'Payments', 'Paid checkout open', case when public.paid_checkout_open() then 'pass' else 'todo' end,
       case when public.paid_checkout_open() then 'checkout accepts paid orders' else 'checkout closed until GSTIN and state are saved' end,
       'R', 'Admin > Billing'
;

select 'Payments', 'Orders and gateway events', 'info',
       (select count(*) from public.orders) || ' orders, ' || (select count(*) from public.payment_events) || ' gateway events',
       'C', '';

-- 5. Email (app emails through notify.outbox, sent by the notify-email workflow).
select 'Email', 'App emails sent',
       case when count(*) filter (where status = 'sent') > 0 and count(*) filter (where status = 'dead' and created_at > now() - interval '7 days') = 0 then 'pass'
            when count(*) = 0 then 'todo' else 'fail' end,
       coalesce(string_agg(distinct status, ', '), 'none') || ': ' || count(*) filter (where status = 'sent') || ' sent, ' ||
       count(*) filter (where status in ('pending', 'processing')) || ' waiting, ' || count(*) filter (where status = 'dead') || ' gave up',
       'R', 'docs/email-sender.md'
from notify.outbox;

-- 6. Agent team.
select 'Agents', 'Superadmin chosen',
       case when superadmin_id is not null then 'pass' else 'todo' end,
       case when superadmin_id is not null then 'set' else 'nobody' end,
       'R', 'Admin > Agent team > Make me the superadmin'
from ops.settings;

select 'Agents', 'Stop switch', case when stopped_at is null then 'pass' else 'info' end,
       case when stopped_at is null then 'agents allowed to run' else 'all agents stopped since ' || stopped_at end,
       'R', 'Admin > Agent team'
from ops.settings;

select 'Agents', 'Agents switched on and running',
       case when count(*) filter (where enabled and stopped_at is null and consecutive_failures >= 2) > 0 then 'fail'
            when count(*) filter (where not enabled) > 0 then 'todo' else 'pass' end,
       count(*) filter (where enabled) || ' of ' || count(*) || ' on; off: ' ||
       coalesce(string_agg(key, ', ' order by position) filter (where not enabled), 'none') ||
       '; on but never succeeded: ' || coalesce(string_agg(key, ', ' order by position) filter (where enabled and last_ok_at is null), 'none'),
       'R', 'Admin > Agent team: switch on the ones you want (start with those that contact no one)'
from ops.agents;

select 'Agents', 'Approvals on the phone (Telegram desk)',
       case when exists (select 1 from ops.desk_link where linked_at is not null) then 'pass' else 'todo' end,
       case when exists (select 1 from ops.desk_link where linked_at is not null) then 'linked' else 'not linked' end,
       'R', 'docs/automation/approval-desk.md section 5'
;

select 'Agents', 'Daily digest email', case when digest_enabled then 'pass' else 'todo' end,
       'last sent ' || coalesce(last_digest_on::text, 'never'), 'R', 'Admin > Agent team > Digest'
from ops.settings;

-- 7. Instant tutor (LLM hub, private route).
select 'LLM hub', 'Instant tutor switched on',
       case when tutor_enabled then 'pass' else 'todo' end,
       'tutor ' || case when tutor_enabled then 'on' else 'off' end || ', auto answer ' || case when tutor_auto_answer then 'on' else 'off' end,
       'R', 'Admin > Learning > Tutor'
from learn.settings;

select 'LLM hub', 'Private model route answered recently',
       case when ok and last_ok_at > now() - interval '7 hours' then 'pass' when ok then 'todo' else 'fail' end,
       'last ok ' || coalesce(to_char(last_ok_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST', 'never'),
       'C', 'docs/llm-hub.md'
from ops.beats where key = 'route:hub-private';

-- 8. Content, news and social posting.
select 'Content', 'AI news arriving',
       case when max(fetched_at) > now() - interval '12 hours' then 'pass' else 'fail' end,
       count(*) || ' items, newest ' || coalesce(to_char(max(fetched_at) at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST', 'never'),
       'C', 'workflow content-ingest'
from content.news_items;

select 'Social', 'LinkedIn and Instagram posting',
       case when count(*) filter (where enabled) = count(*) then 'pass' else 'todo' end,
       string_agg(platform || ' ' || case when enabled then 'on' else 'off' end ||
                  case when last_error is not null then ' (error)' else '' end, ', '),
       'R', 'GitHub secrets LINKEDIN_*, IG_* then Admin > Content > Brand settings (docs/content-engine)'
from content.brand_channels;

select 'Social', 'YouTube Shorts and Instagram Reels',
       case when youtube_enabled and instagram_enabled then 'pass' else 'todo' end,
       'YouTube ' || case when youtube_enabled then 'on' else 'off' end || ', Instagram ' ||
       case when instagram_enabled then 'on' else 'off' end || ', auto render ' || case when auto_render then 'on' else 'off' end,
       'R', 'GitHub secrets YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN, IG_* then Admin > Content > Videos'
from content.video_settings;

select 'Social', 'Newsletter subscribers', 'info', count(*) || ' subscribers', 'R', ''
from notify.subscribers;
