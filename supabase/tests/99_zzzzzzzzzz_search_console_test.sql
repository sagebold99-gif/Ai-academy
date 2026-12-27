-- Weekly Search Console read (20270106180000): only the worker saves, a week is a Monday and is replaced when read
-- again, only admins read, and signed-out or ordinary callers get nothing.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000005c1', 'sc-admin@test.in', '{}'),
  ('00000000-0000-0000-0000-0000000005c2', 'sc-student@test.in', '{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000005c1', 'admin') on conflict do nothing;

create or replace function pg_temp.as_user(_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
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
grant execute on all functions in schema pg_temp to authenticated, anon, content_service;

-- The Monday two weeks back and the one before it.
create temp table wk as
  select (date_trunc('week', current_date)::date - 14) as w2, (date_trunc('week', current_date)::date - 21) as w3;
grant select on wk to authenticated, anon, content_service;

-- 1. The worker saves a week ------------------------------------------------------------------------------------------
select pg_temp.as_worker();
select pg_temp.expect(
  content.search_save((select w3 from wk), 2, 3, 16.333,
    '[{"kind":"query","key":"llm engineering course","clicks":0,"impressions":1,"position":47},
      {"kind":"page","key":"https://shipaiacademy.com/","clicks":2,"impressions":2,"position":1},
      {"kind":"country","key":"ind","clicks":2,"impressions":2,"position":1},
      {"kind":"device","key":"DESKTOP","clicks":2,"impressions":3,"position":16.3},
      {"kind":"hour","key":"12","clicks":1,"impressions":1,"position":1},
      {"kind":"query","key":"   ","clicks":1,"impressions":1,"position":1},
      "not a row"]'::jsonb) = 4,
  'four rows are kept: an unknown kind, an empty key and a non-object are left out');
select pg_temp.expect_error($$ select content.search_save(current_date - ((extract(isodow from current_date)::int + 5) % 7) - 6, 1, 1, 1, '[]') $$,
  'a week that does not start on a Monday is refused');
select pg_temp.expect_error($$ select content.search_save(date_trunc('week', current_date)::date + 7, 1, 1, 1, '[]') $$,
  'a week in the future is refused');
select pg_temp.expect_error($$ select content.search_save(date_trunc('week', current_date)::date - 700, 1, 1, 1, '[]') $$,
  'a week from long ago is refused');
select pg_temp.expect_error($$ select * from content.search_weeks $$, 'the worker cannot read the tables directly');
select pg_temp.expect_error($$ select public.content_admin_search(8) $$, 'the worker cannot use the admin read');

-- A week with no impressions has no position; reading a week again replaces it and its rows.
select content.search_save((select w2 from wk), 0, 0, 7.5, '[]');
select content.search_save((select w3 from wk), 5, 40, 9.126,
  '[{"kind":"query","key":"rag course","clicks":5,"impressions":40,"position":9.126}]'::jsonb);
select pg_temp.reset_user();
select pg_temp.expect((select position is null and clicks = 0 from content.search_weeks where week_start = (select w2 from wk)),
  'a week in which the site was never shown has no position');
select pg_temp.expect((select clicks = 5 and impressions = 40 and position = 9.13 from content.search_weeks where week_start = (select w3 from wk)),
  'a week read again holds the newer totals, rounded to two places');
select pg_temp.expect((select count(*) = 1 and min(key) = 'rag course' from content.search_rows where week_start = (select w3 from wk)),
  'and only the newer rows');
select pg_temp.expect((select last_ok_at is not null and last_error is null from content.search_state), 'a good run is recorded');

-- 2. A failed run ------------------------------------------------------------------------------------------------------
select pg_temp.as_worker();
select content.search_failed(repeat('x', 400));
select pg_temp.reset_user();
select pg_temp.expect((select char_length(last_error) = 300 and last_ok_at is not null from content.search_state),
  'a failed run keeps a short reason and the time of the last good run');
select pg_temp.expect((select count(*) = 2 from content.search_weeks), 'and leaves the saved weeks alone');

-- 3. Who can read -------------------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000005c1');
create temp table seen as select public.content_admin_search(8) as j;
select pg_temp.expect((select jsonb_array_length(j -> 'weeks') = 2 from seen), 'an admin sees both weeks');
select pg_temp.expect((select (j -> 'weeks' -> 0 ->> 'week_start')::date = (select w2 from wk) from seen), 'newest week first');
select pg_temp.expect((select (j ->> 'latest')::date = (select w2 from wk) and jsonb_array_length(j -> 'rows') = 0 from seen),
  'the rows shown are the newest week''s');
select pg_temp.expect((select j -> 'state' ->> 'last_error' like 'xxx%' from seen), 'and the reason the last run failed');
select pg_temp.expect((select jsonb_array_length(public.content_admin_search(1) -> 'weeks') = 1), 'the number of weeks can be limited');
select pg_temp.expect_error($$ select content.search_save(date_trunc('week', current_date)::date - 14, 9, 9, 1, '[]') $$,
  'an admin cannot save numbers');
select pg_temp.expect_error($$ select * from content.search_rows $$, 'an admin cannot read the tables directly');
select pg_temp.reset_user();

select pg_temp.as_user('00000000-0000-0000-0000-0000000005c2');
select pg_temp.expect_error($$ select public.content_admin_search(8) $$, 'a learner cannot read the search numbers');
select pg_temp.expect_error($$ select content.search_failed('x') $$, 'a learner cannot mark a run failed');
select pg_temp.reset_user();

select pg_temp.as_anon();
select pg_temp.expect_error($$ select public.content_admin_search(8) $$, 'a signed-out visitor cannot read the search numbers');
select pg_temp.reset_user();

rollback;
\echo 'SEARCH CONSOLE TESTS PASSED'
