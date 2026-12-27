-- Phase 7 groundwork: grants, RLS coverage, rate limits, gateway refunds. Run after migrations + seed.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'harden-a@test.in', '{"full_name":"Hari A"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'harden-b@test.in', '{"full_name":"Bina B"}');
insert into public.courses (id, slug, title, status, price_paise) values
  ('f0000000-0000-4000-8000-000000000001', 'harden-course', 'Hardening', 'published', 100000);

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

-- ---------------------------------------------------------------------------
-- Grants and RLS across the whole public schema (the stub mirrors Supabase's default grants)
-- ---------------------------------------------------------------------------
insert into t select 'anon_fns', coalesce(jsonb_agg(p.proname order by p.proname), '[]')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
   -- news_feed: the public AI news page (track C stage C4); it returns only posts that already went out publicly.
   -- course_public_extras, site_live_summary: course and home pages (trust basics); published courses, approved
   -- reviews and live-class dates only, never join links or emails.
   -- career_skills_public: the skills listed on the career page; never the questions or anyone's results.
   -- newsletter_*: the public newsletter sign-up, confirm and unsubscribe links (R4 marketing); rate limited, and they
   -- never say whether an address is on the list.
   -- learn_set_reminders: the unsubscribe link in reminder emails; needs the person's own 64-character token.
   -- site_feed: the news page's write-ups (20261231200000); only ones the superadmin approved for the site.
   -- shared_answer_by_token: a shared tutor answer (20270101000000); needs the 64-character link token, returns only
   -- the copied question and answer and the course and lesson names, never who asked.
   -- course_video_lessons: course page labels (20261231300000); ids of a published course's lessons that have a video,
   -- never the video address.
   -- active_campaign: the offer that is on now (20270102000000); its name, code, discount, banner line and last moment,
   -- all of them public on the site while it runs. newsletter_subscribe_offers: the sign-up with the offers choice.
   and p.proname not in ('is_staff', 'verify_certificate', 'news_feed', 'site_feed', 'course_public_extras', 'site_live_summary',
                         'active_campaign', 'course_video_lessons', 'newsletter_subscribe_offers',
                         'newsletter_subscribe', 'newsletter_confirm', 'newsletter_unsubscribe', 'learn_set_reminders',
                         'career_skills_public', 'shared_answer_by_token');
select pg_temp.expect((select v = '[]'::jsonb from t where k = 'anon_fns'),
  'anonymous visitors can run only is_staff, verify_certificate, news_feed, the course and career page reads and the email links: ' || (select v::text from t where k = 'anon_fns'));

insert into t select 'internal', coalesce(jsonb_agg(p.proname order by p.proname), '[]')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
   and p.proname in ('recompute_course_completion', 'compute_course_score', 'finalize_exam_attempt', 'exam_attempt_view',
                     'finalize_expired_exam_attempts', 'fulfil_order', 'issue_billing_document', 'next_document_number',
                     'price_order', 'capture_order_payment', 'set_order_provider_ref', 'record_payment_event',
                     'mark_order_refunded', 'mark_order_refunded_by_payment', 'record_referral_sale',
                     'reverse_referral_sale', 'leaderboard_name', 'purge_rate_limits', 'write_audit',
                     'handle_new_user', 'enqueue_welcome_email');
select pg_temp.expect((select v = '[]'::jsonb from t where k = 'internal'),
  'internal functions are closed to signed-in users: ' || (select v::text from t where k = 'internal'));

insert into t select 'no_rls', coalesce(jsonb_agg(c.relname order by c.relname), '[]')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
select pg_temp.expect((select v = '[]'::jsonb from t where k = 'no_rls'),
  'every public table has row level security: ' || (select v::text from t where k = 'no_rls'));

insert into t select 'anon_write', coalesce(jsonb_agg(c.relname order by c.relname), '[]')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r'
   and (has_table_privilege('anon', c.oid, 'insert') or has_table_privilege('anon', c.oid, 'update')
        or has_table_privilege('anon', c.oid, 'delete'));
select pg_temp.expect((select v = '[]'::jsonb from t where k = 'anon_write'),
  'anonymous visitors cannot write any table: ' || (select v::text from t where k = 'anon_write'));

-- ---------------------------------------------------------------------------
-- Rate limits
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect(public.check_rate_limit('test.bucket', 3, 600), 'hit 1 allowed');
select pg_temp.expect(public.check_rate_limit('test.bucket', 3, 600), 'hit 2 allowed');
select pg_temp.expect(public.check_rate_limit('test.bucket', 3, 600), 'hit 3 allowed');
select pg_temp.expect(not public.check_rate_limit('test.bucket', 3, 600), 'hit 4 refused');
select pg_temp.expect(public.check_rate_limit('other.bucket', 3, 600), 'buckets are separate');
select pg_temp.expect_error($s$select public.check_rate_limit('Bad Bucket', 3, 600)$s$, 'bucket names are checked');
select pg_temp.expect_error($s$select public.check_rate_limit('test.bucket', 0, 600)$s$, 'limit must be at least 1');
select pg_temp.expect_error('select * from public.rate_limits', 'the counters table is closed');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect(public.check_rate_limit('test.bucket', 3, 600), 'each user has their own count');
select pg_temp.reset_user();
select pg_temp.expect_error($s$select public.check_rate_limit('test.bucket', 3, 600)$s$, 'needs a signed-in user');

-- ---------------------------------------------------------------------------
-- Gateway refund by payment id
-- ---------------------------------------------------------------------------
-- Paid checkout needs the seller's GSTIN and state (20261224300000_paid_checkout_gate.sql).
update public.billing_settings set seller_gstin = '24ABCDE1234F1Z5', seller_state_code = '24' where id;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
insert into t values ('o', public.create_order('f0000000-0000-4000-8000-000000000001'));
select pg_temp.expect_error($s$select public.mark_order_refunded_by_payment('test', 'pay_H1', 'x')$s$, 'learners cannot record refunds');
select pg_temp.as_service();
select public.capture_order_payment((select (v->>'order_id')::uuid from t where k = 'o'), 'test', 'pay_H1',
                                    (select (v->>'total_paise')::int from t where k = 'o'));
select pg_temp.expect_error($s$select public.mark_order_refunded_by_payment('test', 'pay_OTHER', 'Refunded in the gateway')$s$,
  'a refund of some other payment does not touch the order');
insert into t select 'cn', to_jsonb(public.mark_order_refunded_by_payment('test', 'pay_H1', 'Refunded in the gateway'));
select pg_temp.expect((select v#>>'{}' from t where k = 'cn') ~ '^CN/', 'full refund issues a credit note');
select pg_temp.expect(to_jsonb(public.mark_order_refunded_by_payment('test', 'pay_H1', 'Refunded in the gateway')) = (select v from t where k = 'cn'),
  'a repeated refund webhook returns the same credit note');
select pg_temp.reset_user();
select pg_temp.expect((select status = 'refunded' from public.orders where id = (select (v->>'order_id')::uuid from t where k = 'o')), 'order shows refunded');
select pg_temp.expect(not exists (select 1 from public.enrollments where user_id = '00000000-0000-0000-0000-0000000000f1'
                                    and course_id = 'f0000000-0000-4000-8000-000000000001'), 'access removed');
select pg_temp.as_service();
select pg_temp.expect(public.purge_rate_limits() >= 0, 'service role can purge old counters');
select pg_temp.reset_user();

rollback;
\echo 'HARDENING TESTS PASSED'
