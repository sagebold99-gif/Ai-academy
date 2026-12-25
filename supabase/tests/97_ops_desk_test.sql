-- Phase 1: the action policy, the stop switch, the one waiting list, and the Telegram desk (buttons, link, reminders).
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.expect(_cond boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_cond, false) then raise exception 'ASSERTION FAILED: %', _msg; end if;
  raise notice 'ok - %', _msg;
end $$;
create or replace function pg_temp.expect_error(_sql text, _like text, _msg text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if sqlerrm not ilike _like then raise exception 'ASSERTION FAILED: % (got: %)', _msg, sqlerrm; end if;
    raise notice 'ok - % (%)', _msg, sqlerrm;
    return;
  end;
  raise exception 'ASSERTION FAILED (no error): %', _msg;
end $$;
create or replace function pg_temp.be(_uid uuid) returns void language sql as
  $$ select set_config('request.jwt.claims', case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true) $$;

-- Hours ---------------------------------------------------------------------------
select pg_temp.expect(ops.desk_quiet('2026-12-24 22:00+05:30') and ops.desk_quiet('2026-12-25 07:59+05:30')
  and not ops.desk_quiet('2026-12-25 08:00+05:30') and not ops.desk_quiet('2026-12-25 21:59+05:30'), 'messages wait from 22:00 to 08:00 in India');
select pg_temp.expect(ops.desk_next_reminder('critical', true, '2026-12-24 10:00+05:30', null) = '2026-12-24 14:00+05:30'
  and ops.desk_next_reminder('critical', false, '2026-12-24 14:00+05:30', null) = '2026-12-25 08:00+05:30', 'critical: after 4 hours, then each morning');
select pg_temp.expect(ops.desk_next_reminder('dated', true, '2026-12-24 10:00+05:30', '2026-12-24 20:00+05:30') = '2026-12-24 15:00+05:30'
  and ops.desk_next_reminder('dated', false, '2026-12-24 15:00+05:30', '2026-12-24 20:00+05:30') is null, 'dated: once, at half its wait');
select pg_temp.expect(ops.desk_next_reminder('plan', true, '2026-12-27 18:00+05:30', null) = '2026-12-28 08:00+05:30', 'the plan: Monday morning');
-- The rest of this file must pass at any hour.
create or replace function ops.desk_quiet(_at timestamptz default now()) returns boolean language sql stable as $$ select false $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'desk-owner@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000d2', 'desk-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000000d3', 'desk-student@test.in', '{"full_name":"Asha Private"}');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'admin'), ('00000000-0000-0000-0000-0000000000d2', 'admin');
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000d1', stopped_at = null, desk_week_on = (now() at time zone 'Asia/Kolkata')::date;
delete from ops.desk_link; delete from ops.desk_notices; delete from ops.tasks; delete from ops.plans;
delete from content.brand_posts; delete from content.videos; delete from learn.questions; delete from learn.drafts;
delete from public.course_reviews; delete from public.payouts;

-- Policy ---------------------------------------------------------------------------
select pg_temp.expect(ops.policy_level('something.new') = 'ask', 'an action nobody listed asks');
select pg_temp.expect((select bool_and(ceiling = 'ask' and level = 'ask' and not on_phone) from ops.action_policy where critical), 'critical actions always ask, on the page only');
select pg_temp.expect((select count(*) = 0 from ops.action_policy where level <> 'ask' and action not in ('tutor.answer_cited', 'draft.write', 'record.issue')),
  'nothing gained freedom in phase 1');
select pg_temp.expect_error($$update ops.action_policy set level = 'alone' where action = 'post.academy'$$, '%may not go above%', 'a level stays under its ceiling');
select pg_temp.expect_error($$update ops.action_policy set ceiling = 'alone' where action = 'post.academy'$$, 'only a migration%', 'a ceiling is raised by a migration only');
select pg_temp.expect_error($$update ops.action_policy set critical = false where action = 'money.payout'$$, 'only a migration%', 'critical stays critical');
select pg_temp.expect_error($$insert into ops.action_policy (action, label, level, ceiling) values ('x.y', 'New one', 'alone', 'alone')$$, 'only a migration%', 'and nothing adds itself');
select pg_temp.expect_error($$delete from ops.action_policy where action = 'money.payout'$$, 'only a migration%', 'or removes a rule');

select pg_temp.expect((select coalesce(string_agg(t.key, ', '), '') from ops.task_types t
    where t.outward and t.key <> 'support.send' and not exists (select 1 from ops.action_policy p where p.action = t.key)) = '',
  'every kind of agent work that waits for the owner has a name and a rule (support.send waits as help.reply)');

-- What waits ------------------------------------------------------------------------
insert into content.brand_posts (id, platform, slot_at, scheduled_for, kind, body, hashtags) values
  ('00000000-0000-0000-0000-00000000d001', 'instagram', now() + interval '2 days', now() + interval '2 days', 'tip', 'A tip about retrieval.', '{AIbasics}'),
  ('00000000-0000-0000-0000-00000000d002', 'linkedin', now() + interval '3 days', now() + interval '3 days', 'tip', 'A post in my own name.', '{}'),
  ('00000000-0000-0000-0000-00000000d003', 'instagram', now() + interval '4 days', now() + interval '4 days', 'tip', 'Another tip, on evals.', '{}');
insert into ops.tickets (id, user_id, subject, body) values
  ('00000000-0000-0000-0000-00000000d010', '00000000-0000-0000-0000-0000000000d3', 'Secret subject', 'My private words here');
insert into ops.tasks (type, state, input, idem_key) values ('support.send', 'awaiting_owner',
  '{"ticket_id":"00000000-0000-0000-0000-00000000d010","subject":"Secret subject","body":"My private words here","reply":"Hello Asha Private",
    "owner_brief":{"title":"Asha Private asks","summary":"Asha Private cannot sign in","risk":"low"}}', 'desk-test-1');
select pg_temp.expect((select count(*) = 4 from ops.waiting_items()), 'posts and agent work are on one list');

-- Without a linked chat nothing is handed out, but the desk keeps its record
select pg_temp.expect(public.ops_svc_desk_turn() = '{"chat":null}'::jsonb, 'no linked phone, no messages');
select pg_temp.expect((select count(*) = 4 from ops.desk_notices where closed_at is null and sent_at is null), 'one notice per waiting draft');

-- Linking ----------------------------------------------------------------------------
select pg_temp.be('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_error('select public.ops_owner_desk_code()', '%superadmin%', 'another admin can''t connect a phone');
select pg_temp.expect_error('select public.ops_owner_stop(true)', '%superadmin%', 'or use the stop switch');
select pg_temp.be('00000000-0000-0000-0000-0000000000d1');
create temp table c as select public.ops_owner_desk_code() code;
select pg_temp.be(null);
select pg_temp.expect((select code_hash <> (select code from c) from ops.desk_link), 'only the hash of a link code is stored');
select pg_temp.expect(not public.ops_svc_desk_link(666, 'guess'), 'a wrong link code links nothing');
update ops.desk_link set code_expires_at = now() - interval '1 second';
select pg_temp.expect(not public.ops_svc_desk_link(777, (select code from c)), 'nor does an old one');
update ops.desk_link set code_expires_at = now() + interval '1 minute';
select pg_temp.expect(public.ops_svc_desk_link(777, (select code from c)), 'the right one links the chat');
select pg_temp.expect(not public.ops_svc_desk_link(888, (select code from c)), 'once');

-- Sending ------------------------------------------------------------------------------
create temp table s as select x from jsonb_array_elements(public.ops_svc_desk_turn() -> 'send') x;
select pg_temp.expect((select count(*) = 4 from s), 'everything waiting is sent');
select pg_temp.expect((select count(*) = 2 from s where x ->> 'code' is not null) and (select bool_and(x ->> 'label' = 'Instagram post') from s where x ->> 'code' is not null),
  'only a public, non-critical draft shown whole gets buttons');
select pg_temp.expect((select x ->> 'body' is null and x ->> 'title' is null and (x ->> 'critical')::boolean from s where x ->> 'label' = 'LinkedIn post'),
  'a critical one is a label and a link');
select pg_temp.expect((select string_agg(x::text, ' ') !~* 'asha|private|secret|sign in' from s), 'nothing a learner wrote or is called leaves the site');
select pg_temp.expect((select count(*) = 0 from ops.desk_notices n join s on n.code_hash = s.x ->> 'code'), 'button codes are stored hashed');
select pg_temp.expect(public.ops_svc_desk_turn() -> 'send' = '[]'::jsonb, 'a claimed message is not sent twice');
select public.ops_svc_desk_sent((x ->> 'id')::bigint, 100 + (x ->> 'id')::bigint, null) from s where x ->> 'label' <> 'LinkedIn post';
select public.ops_svc_desk_sent((x ->> 'id')::bigint, null, 'HTTP 502') from s where x ->> 'label' = 'LinkedIn post';
update ops.desk_notices set claimed_at = now() - interval '6 minutes' where sent_at is null;
select pg_temp.expect((select jsonb_array_length(r -> 'send') = 1 from (select public.ops_svc_desk_turn() r) z), 'a message that failed is tried again');
select public.ops_svc_desk_sent(id, 500, null) from ops.desk_notices where sent_at is null;

-- Buttons --------------------------------------------------------------------------------
create temp table k as
  select x ->> 'code' code, n.item_id from s join ops.desk_notices n on n.id = (x ->> 'id')::bigint where x ->> 'code' is not null;
grant select on k to public;
create or replace function pg_temp.code(_n text) returns text language sql as $$ select code from k where item_id = '00000000-0000-0000-0000-00000000' || _n $$;
select pg_temp.expect(not (public.ops_svc_desk_tap(888, pg_temp.code('d001'), 'approve') ->> 'ok')::boolean, 'another chat can''t press the button');
select pg_temp.expect(not (public.ops_svc_desk_tap(777, repeat('0', 40), 'approve') ->> 'ok')::boolean, 'a forged code does nothing');
select pg_temp.expect(not (public.ops_svc_desk_tap(777, pg_temp.code('d001'), 'publish') ->> 'ok')::boolean, 'nor does an unknown decision');
select pg_temp.expect((select count(*) = 3 from content.brand_posts where status = 'review'), 'and nothing changed');
select pg_temp.expect((public.ops_svc_desk_tap(777, pg_temp.code('d001'), 'approve') ->> 'ok')::boolean, 'the owner''s press approves');
select pg_temp.expect((select status = 'approved' and decided_by = '00000000-0000-0000-0000-0000000000d1' from content.brand_posts where id = '00000000-0000-0000-0000-00000000d001'),
  'recorded as the superadmin''s decision');
select pg_temp.expect((select actor_id = '00000000-0000-0000-0000-0000000000d1' from public.audit_log where action = 'content.brand_post_approve' order by id desc limit 1),
  'with its audit row');
select pg_temp.expect(auth.uid() is null, 'and the superadmin''s identity ends with the call');
select pg_temp.expect(not (public.ops_svc_desk_tap(777, pg_temp.code('d001'), 'reject') ->> 'ok')::boolean, 'a second press does nothing');
update content.brand_posts set body = 'Edited after it was sent.' where id = '00000000-0000-0000-0000-00000000d003';
select pg_temp.expect((select not (r ->> 'ok')::boolean and r ->> 'say' like '%changed%' from (select public.ops_svc_desk_tap(777, pg_temp.code('d003'), 'approve') r) z),
  'an old button can''t approve an edited draft');
create temp table s2 as select public.ops_svc_desk_turn() r;
select pg_temp.expect((select jsonb_array_length(r -> 'send') = 1 and r #>> '{send,0,body}' like 'Edited after%' from s2), 'the edited draft is sent again with a new button');
select pg_temp.expect((select jsonb_array_length(r -> 'tidy') = 1 and r #>> '{tidy,0,verdict}' = 'changed' from s2), 'and the old message loses its buttons');
update ops.desk_notices set code_expires_at = now() - interval '1 minute' where code_hash is not null;
select pg_temp.expect(not (public.ops_svc_desk_tap(777, (select r #>> '{send,0,code}' from s2), 'approve') ->> 'ok')::boolean, 'an old code expires');
update ops.desk_notices set code_expires_at = now() + interval '1 day', action = 'post.linkedin' where code_hash is not null;
select pg_temp.expect(not (public.ops_svc_desk_tap(777, (select r #>> '{send,0,code}' from s2), 'approve') ->> 'ok')::boolean, 'a critical action never takes a button, even with a valid code');
update ops.desk_notices set action = 'post.academy' where code_hash is not null;
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000d2';
select pg_temp.expect(not (public.ops_svc_desk_tap(777, (select r #>> '{send,0,code}' from s2), 'approve') ->> 'ok')::boolean, 'a former superadmin''s phone decides nothing');
select pg_temp.expect(public.ops_svc_desk_list(777) is null and not public.ops_svc_desk_stop(777), 'and sees nothing');
update ops.settings set superadmin_id = '00000000-0000-0000-0000-0000000000d1';

-- Reminders --------------------------------------------------------------------------------
select pg_temp.expect(public.ops_svc_desk_turn() -> 'remind' = '[]'::jsonb, 'no reminder before its time');
update ops.desk_notices set remind_at = now() where closed_at is null and sent_at is not null and action = 'help.reply';
select pg_temp.expect((public.ops_svc_desk_turn() -> 'remind') = '[{"count": 1, "label": "Help reply on billing, or not covered by a help note"}]'::jsonb, 'then one line per kind');
select pg_temp.expect(public.ops_svc_desk_turn() -> 'remind' = '[]'::jsonb, 'once');

-- The signed-in page ---------------------------------------------------------------------------
create temp table w as select * from ops.waiting_items();
grant select on w to public;
select pg_temp.be('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect((select count(*) = 3 from public.ops_admin_waiting()), 'another admin can look');
select pg_temp.expect_error($$select public.ops_owner_desk_decide('post', id, 'approve', stamp) from w where id like '%d003'$$, '%superadmin%', 'but not decide');
select pg_temp.be('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error($$select public.ops_owner_desk_decide('post', id, 'approve', 'old') from w where id like '%d003'$$, '%changed%', 'a page left open can''t approve an edited draft');
select pg_temp.expect_error($$select public.ops_owner_desk_decide('task', id, 'approve', stamp) from w where kind = 'task'$$, '%own page%', 'a help reply is decided where it can be read');
select public.ops_owner_desk_decide('post', id, 'approve', stamp) from w where id like '%d002';
select pg_temp.expect((select status = 'approved' from content.brand_posts where id = '00000000-0000-0000-0000-00000000d002'), 'the signed-in page may approve a critical one');
select pg_temp.be('00000000-0000-0000-0000-0000000000d3');
select pg_temp.expect_error('select * from public.ops_admin_waiting()', 'forbidden', 'a student sees no list');
select pg_temp.expect_error('select public.ops_admin_week()', 'forbidden', 'and no review');
select pg_temp.be(null);
select public.ops_svc_desk_turn();
select pg_temp.expect((select verdict = 'yes' and via = 'website' from ops.desk_notices where item_id = '00000000-0000-0000-0000-00000000d002'), 'the desk records decisions made on the website');

-- Stop ----------------------------------------------------------------------------------------------
update content.brand_channels set enabled = true, last_error = null where platform in ('linkedin', 'instagram');
update content.brand_posts set scheduled_for = now() - interval '1 minute' where status = 'approved';
select pg_temp.expect((select count(*) = 2 from content.brand_due(10)), 'approved posts are due');
select pg_temp.expect(not public.ops_svc_desk_stop(888), 'another chat can''t stop anything');
select pg_temp.expect(public.ops_svc_desk_stop(777) and public.ops_svc_desk_stop(777), '/stop works, twice is fine');
select pg_temp.expect((select count(*) = 0 from content.brand_due(10)), 'nothing is due while stopped');
select pg_temp.expect(not content.brand_mark_publishing('00000000-0000-0000-0000-00000000d001', null), 'a post already picked up is held at the moment of sending');
select pg_temp.expect(ops.policy_level('tutor.answer_cited') = 'ask' and ops.policy_level('draft.write') = 'ask', 'every action asks');
update learn.settings set tutor_auto_answer = true;
insert into public.courses (id, slug, title) values ('00000000-0000-0000-0000-00000000dc01', 'desk-course', 'Desk course');
insert into learn.questions (id, user_id, course_id, question, status) values
  ('00000000-0000-0000-0000-00000000d021', '00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-00000000dc01', 'What is a vector?', 'thinking'),
  ('00000000-0000-0000-0000-00000000d022', '00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-00000000dc01', 'What is a token?', 'thinking');
select pg_temp.expect(learn.question_save('00000000-0000-0000-0000-00000000d021', 'A list of numbers.', true, '{}') = 'review', 'tutor answers wait too');
select pg_temp.be('00000000-0000-0000-0000-0000000000d1');
select public.ops_owner_stop(false);
select pg_temp.be(null);
select pg_temp.expect((select count(*) = 2 from content.brand_due(10)) and content.brand_mark_publishing('00000000-0000-0000-0000-00000000d001', null), 'starting again on the page releases them');
select pg_temp.expect(learn.question_save('00000000-0000-0000-0000-00000000d022', 'A piece of a word.', true, '{}') = 'answered', 'and the tutor answers by itself as before');

-- Sunday review ----------------------------------------------------------------------------------------
select pg_temp.be('00000000-0000-0000-0000-0000000000d1');
create temp table r as select public.ops_admin_week() r;
select pg_temp.expect((select (x ->> 'yes')::int = 1 and (x ->> 'changed')::int = 1 and (x ->> 'phone')::int = 1
                         from r, jsonb_array_elements(r.r -> 'decided') x where x ->> 'label' = 'Instagram post'), 'the week counts decisions by kind');
select pg_temp.expect((select jsonb_array_length(r -> 'samples') = 1 and r #>> '{samples,0,question}' = 'What is a token?' from r), 'and shows answers nobody checked');
select public.ops_owner_desk_unlink();
select pg_temp.be(null);
select pg_temp.expect(public.ops_svc_desk_turn() = '{"chat":null}'::jsonb and public.ops_svc_desk_list(777) is null, 'a disconnected phone gets nothing');

-- Access ---------------------------------------------------------------------------------------------------
select pg_temp.expect((select bool_and(not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')
                                       and has_function_privilege('service_role', p.oid, 'execute'))
                         from pg_proc p where p.proname like 'ops\_svc\_desk\_%'), 'only the website''s server runs the phone functions');
select pg_temp.expect((select bool_and(not has_table_privilege(r, t, 'select') and not has_table_privilege(r, t, 'update'))
                         from unnest(array['anon', 'authenticated', 'service_role', 'content_service']) r,
                              unnest(array['ops.action_policy', 'ops.desk_link', 'ops.desk_notices']) t), 'no role reads or writes the desk''s tables');
do $$ begin raise notice 'OPS DESK TESTS PASSED'; end $$;
rollback;
