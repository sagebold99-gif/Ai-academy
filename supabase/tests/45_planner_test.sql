-- Agent team stage S2 (Planner): weekly plan, owner edits and approval, the writer and video maker following it,
-- last week's numbers, inbox line, access.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'plan-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000f2', 'plan-student@test.in', '{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000f1', 'admin');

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

-- Known starting point: default schedules (LinkedIn Mon/Wed/Fri 10:00, Instagram Tue/Thu/Sat 19:00,
-- videos 2 a day at 09:00 and 19:00), two academy facts, no posts, videos or plans.
delete from ops.plans;
delete from content.brand_posts;
delete from content.videos;
delete from content.brand_facts;
update content.brand_channels set enabled = true, post_days = case platform when 'linkedin' then '{1,3,5}'::smallint[] else '{2,4,6}'::smallint[] end,
       post_time = case platform when 'linkedin' then '10:00'::time else '19:00'::time end;
update content.video_settings set per_day = 2, slots = '{09:00,19:00}', auto_render = false;
insert into content.brand_facts (kind, title, body) values
  ('course', 'Shipping RAG to Production', 'A course on building retrieval systems that hold up.'),
  ('announcement', 'Free workshop', 'A free online workshop every month.');

create temp table wk as
  select (now() at time zone 'Asia/Kolkata')::date + (8 - extract(isodow from (now() at time zone 'Asia/Kolkata')::date)::int) as next_monday,
         (now() at time zone 'Asia/Kolkata')::date - (extract(isodow from (now() at time zone 'Asia/Kolkata')::date)::int - 1) as this_monday;
grant select on wk to content_service, authenticated;
create or replace function pg_temp.at(_day int, _t time) returns timestamptz language sql as $$
  select ((select next_monday from pg_temp.wk) + _day + _t) at time zone 'Asia/Kolkata' $$;

-- The Planner drafts next week.
select pg_temp.as_worker();
select pg_temp.expect(ops.plan_week() = 20, 'next week: 3 LinkedIn, 3 Instagram and 14 video slots');
select pg_temp.expect(ops.plan_week() = 0, 'a second run keeps the existing plan');
select pg_temp.expect(not exists (select 1 from ops.plan_slot('linkedin', pg_temp.at(0, '10:00'))),
  'the writer sees nothing from a plan that is not approved');
select pg_temp.expect_error($q$select * from ops.plans$q$, 'worker cannot read plans directly');
select pg_temp.expect_error($q$select * from public.ops_admin_plans()$q$, 'worker cannot call admin plan functions');
select pg_temp.reset_user();

create temp table pl as select id from ops.plans where week_start = (select next_monday from wk);
grant select on pl to authenticated, anon;
select pg_temp.expect((select status = 'review' and report ? 'video_views' from ops.plans where id = (select id from pl)),
  'plan waits for review with last week''s numbers');
select pg_temp.expect((select string_agg(w.kind || coalesce(':' || f.title, ''), ',' order by w.slot_at)
                         from ops.work_items w left join content.brand_facts f on f.id = w.fact_id
                        where w.channel = 'linkedin')
  = 'fact:Shipping RAG to Production,news,fact:Free workshop', 'LinkedIn keeps the fact, news, fact cycle with two different facts');
select pg_temp.expect((select count(*) = 14 and min(slot_at) = pg_temp.at(0, '09:00') from ops.work_items where channel = 'video'),
  'video slots follow the posting times');

-- Inbox line.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect((select count = 1 and href = '/admin/plan' and kind = 'approve' from public.ops_admin_inbox() where key = 'plan-review'),
  'the plan shows in the inbox');

-- Owner edits: drop Monday's LinkedIn post, brief Wednesday's.
create temp table it as
  select id, channel, slot_at from public.ops_admin_plan_items((select id from pl));
select pg_temp.expect((select count(*) = 20 from it), 'admin sees all items');
select public.ops_admin_plan_item_update((select id from it where channel = 'linkedin' and slot_at = pg_temp.at(0, '10:00')), true, null);
select public.ops_admin_plan_item_update((select id from it where channel = 'linkedin' and slot_at = pg_temp.at(2, '10:00')), false,
  '  Mention the free workshop on 3 Jan  ');
select pg_temp.expect_error(format('select public.ops_admin_plan_item_update(%s, false, %L)',
  (select id from it where channel = 'linkedin' and slot_at = pg_temp.at(4, '10:00')), repeat('x', 301)), 'a brief over 300 characters is refused');
select public.ops_admin_plan_decide((select id from pl), 'approve');
select pg_temp.expect_error(format('select public.ops_admin_plan_item_update(%s, true, null)', (select min(id) from it)),
  'an approved plan cannot be edited');
select pg_temp.expect_error(format('select public.ops_admin_plan_make(%L)', (select next_monday from wk)),
  'an approved plan cannot be made again');
select pg_temp.expect_error(format('select public.ops_admin_plan_decide(%L, %L)', (select id from pl), 'approve'),
  'approving twice is refused');
select pg_temp.expect_error(format('select public.ops_admin_plan_make(%L)', (select next_monday from wk) + 1),
  'a plan must start on a Monday');
select pg_temp.expect(not exists (select 1 from public.ops_admin_inbox() where key = 'plan-review'), 'approved plan leaves the inbox');
select pg_temp.reset_user();

-- The writer follows the approved plan.
select pg_temp.as_worker();
select pg_temp.expect((select kind = 'news' and brief = 'Mention the free workshop on 3 Jan' and not dropped
                         from ops.plan_slot('linkedin', pg_temp.at(2, '10:00'))), 'writer gets the planned kind and the brief');
select pg_temp.expect((select dropped from ops.plan_slot('linkedin', pg_temp.at(0, '10:00'))), 'writer sees the dropped slot');
select pg_temp.expect(not exists (select 1 from content.brand_open_slots(14) where platform = 'linkedin' and slot_at = pg_temp.at(0, '10:00')),
  'a dropped slot is not offered for drafting');
select pg_temp.expect(exists (select 1 from content.brand_open_slots(14) where platform = 'linkedin' and slot_at = pg_temp.at(2, '10:00')),
  'a kept slot is still offered');
select pg_temp.reset_user();

-- Reopen and change again.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.ops_admin_plan_decide((select id from pl), 'reopen');
select public.ops_admin_plan_item_update((select id from it where channel = 'linkedin' and slot_at = pg_temp.at(0, '10:00')), false, null);
select public.ops_admin_plan_decide((select id from pl), 'approve');
select pg_temp.expect((select count(*) = 1 from public.ops_admin_plans() where status = 'approved'), 'admin lists the plans');
select pg_temp.reset_user();
select pg_temp.expect(exists (select 1 from content.brand_open_slots(14) where platform = 'linkedin' and slot_at = pg_temp.at(0, '10:00')),
  'a slot kept again is offered again');
select pg_temp.expect((select count(*) = 6 from public.audit_log where action like 'ops.plan%'),
  'plan changes are audited (3 edits, 2 approvals, 1 reopen)');

-- The video maker follows today's planned number.
update content.video_settings set auto_render = true;
insert into content.stories (external_id, title, summary, script, status, score) values
  ('plan-test:1', 'Open model beats benchmark', 'A summary.', 'A script.', 'picked', 9);
select ops.plan_build((select this_monday from wk), null);
update ops.plans set status = 'approved' where week_start = (select this_monday from wk);
delete from ops.work_items w using ops.plans p where p.id = w.plan_id and p.week_start = (select this_monday from wk) and w.channel = 'video';
insert into ops.work_items (plan_id, channel, slot_at, kind, dropped)
  select p.id, 'video', ((now() at time zone 'Asia/Kolkata')::date + time '23:59') at time zone 'Asia/Kolkata', 'video', true
    from ops.plans p where p.week_start = (select this_monday from wk);
select pg_temp.as_worker();
select pg_temp.expect(content.video_queue_picked() = 0, 'no video is made on a day whose planned videos were all dropped');
select pg_temp.reset_user();
update ops.work_items set dropped = false where channel = 'video' and plan_id = (select id from ops.plans where week_start = (select this_monday from wk));
select pg_temp.as_worker();
select pg_temp.expect(content.video_queue_picked() = 1, 'the kept video slot gets a video');
select pg_temp.reset_user();

-- Last week's numbers.
insert into content.brand_posts (platform, slot_at, scheduled_for, kind, body, status, published_at, external_id)
values ('linkedin', now() - interval '1 minute', now() - interval '1 minute', 'tip', 'A published tip for the report.', 'published',
        now() - interval '1 minute', 'urn:li:share:1');
select pg_temp.expect((select (r ->> 'linkedin_posts')::int = 1 and (r ->> 'instagram_posts')::int = 0 and r -> 'top_video' = 'null'::jsonb
                         from (select ops.week_report((select this_monday from wk)) r) x), 'week report counts posts that went out');

-- Access.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect_error($q$select * from public.ops_admin_plans()$q$, 'a student cannot see plans');
select pg_temp.expect_error(format('select public.ops_admin_plan_decide(%L, %L)', (select id from pl), 'reopen'), 'a student cannot reopen a plan');
select pg_temp.expect_error($q$select ops.plan_week()$q$, 'a student cannot run the planner');
select pg_temp.reset_user();
set local role anon;
select pg_temp.expect_error(format('select * from public.ops_admin_plan_items(%L)', (select id from pl)), 'anon cannot read plan items');
select pg_temp.reset_user();

select pg_temp.expect((select built from ops.agents where key = 'planner'), 'the Planner is listed as built');

rollback;
\echo 'ALL PLANNER TESTS PASSED'
