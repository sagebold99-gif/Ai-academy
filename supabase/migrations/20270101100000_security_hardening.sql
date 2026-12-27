-- =============================================================================
-- Production hardening (docs/security-hardening.md). Idempotent: safe to re-run.
--   1. Audit log hash chain: every row carries chain_seq, prev_hash and row_hash (SHA-256), so an edited or
--      removed row shows up in verify_audit_chain(). Tamper-evident, not tamper-proof: someone with the database
--      owner's password could rewrite the whole chain, which is why the head hash is also copied off-site.
--      TRUNCATE is refused too (UPDATE and DELETE already were).
--   2. Rate limits for people who aren't signed in (OTP requests per number and per IP): keyed by a SHA-256 the
--      app computes, so no phone number or IP address is stored. Service role only.
--   3. log_admin_denied(): the proxy records a signed-in non-admin who tries /admin (at most once a minute each).
--   4. record_auth_event(): OTP request and verify outcomes in the audit log, with a masked number. Service role only.
-- =============================================================================

begin;

-- 1. Hash chain ------------------------------------------------------------------------------------------------
alter table public.audit_log add column if not exists chain_seq bigint;
alter table public.audit_log add column if not exists prev_hash text;
alter table public.audit_log add column if not exists row_hash  text;
create unique index if not exists audit_log_chain_seq_key on public.audit_log (chain_seq);

-- The exact text that is hashed. created_at goes in as microseconds since 1970 so the server's time zone
-- setting can't change it; jsonb prints in one normalised form.
create or replace function public.audit_log_digest(_r public.audit_log)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(concat_ws('|',
    _r.chain_seq::text, coalesce(_r.prev_hash, ''), _r.id::text, coalesce(_r.actor_id::text, ''), _r.action,
    _r.entity_type, coalesce(_r.entity_id, ''), coalesce(_r.before::text, ''), coalesce(_r.after::text, ''),
    coalesce(_r.metadata::text, '{}'), ((extract(epoch from _r.created_at) * 1000000)::bigint)::text
  ), 'UTF8')), 'hex');
$$;

-- Rows are chained in the order they are written (chain_seq), not by id: ids are handed out before this trigger
-- runs, so two writers could otherwise chain out of order. The advisory lock makes writers take turns.
create or replace function public.audit_log_chain()
returns trigger language plpgsql security definer set search_path = '' as $$
declare _last record;
begin
  perform pg_advisory_xact_lock(hashtext('public.audit_log.chain'));
  select l.chain_seq, l.row_hash into _last from public.audit_log l where l.chain_seq is not null order by l.chain_seq desc limit 1;
  new.chain_seq := coalesce(_last.chain_seq, 0) + 1;
  new.prev_hash := coalesce(_last.row_hash, repeat('0', 64));
  new.created_at := coalesce(new.created_at, now());
  new.row_hash := public.audit_log_digest(new);
  return new;
end$$;

drop trigger if exists audit_log_chain on public.audit_log;
create trigger audit_log_chain before insert on public.audit_log
  for each row execute function public.audit_log_chain();

create or replace function public.audit_log_no_truncate()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log is append-only' using errcode = '42501';
end$$;
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.audit_log_no_truncate();

-- Chain the rows written before this migration, in id order. Runs only while some row has no hash.
do $$
declare _r public.audit_log; _seq bigint := 0; _prev text := repeat('0', 64);
begin
  if exists (select 1 from public.audit_log where row_hash is null) then
    lock table public.audit_log in exclusive mode;
    alter table public.audit_log disable trigger audit_log_no_update;
    select coalesce(max(chain_seq), 0) into _seq from public.audit_log where row_hash is not null;
    select coalesce((select row_hash from public.audit_log where chain_seq = _seq), repeat('0', 64)) into _prev;
    for _r in select * from public.audit_log where row_hash is null order by id loop
      _seq := _seq + 1;
      _r.chain_seq := _seq;
      _r.prev_hash := _prev;
      _r.row_hash := public.audit_log_digest(_r);
      update public.audit_log set chain_seq = _r.chain_seq, prev_hash = _r.prev_hash, row_hash = _r.row_hash where id = _r.id;
      _prev := _r.row_hash;
    end loop;
    alter table public.audit_log enable trigger audit_log_no_update;
  end if;
end$$;

-- Walks the whole chain. ok is false at the first row whose hash or link doesn't match (first_bad_seq says
-- where); head_hash is the newest row's hash, to copy somewhere outside the database.
create or replace function public.verify_audit_chain()
returns table (ok boolean, rows_checked bigint, first_bad_seq bigint, head_seq bigint, head_hash text)
language plpgsql stable security definer set search_path = '' as $$
declare _r public.audit_log; _prev text := repeat('0', 64); _n bigint := 0; _expect bigint := 1;
begin
  -- Signed-in callers must be admins; the service role and a direct database login (scripts) may always check.
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'authenticated'
     and not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  for _r in select * from public.audit_log order by chain_seq nulls first loop
    _n := _n + 1;
    if _r.chain_seq is distinct from _expect or _r.prev_hash is distinct from _prev
       or _r.row_hash is distinct from public.audit_log_digest(_r) then
      return query select false, _n, coalesce(_r.chain_seq, -1), null::bigint, null::text;
      return;
    end if;
    _prev := _r.row_hash;
    _expect := _expect + 1;
  end loop;
  return query select true, _n, null::bigint, _n, case when _n = 0 then null else _prev end;
end$$;

-- 2. Keyed rate limits (no sign-in) ----------------------------------------------------------------------------
create table if not exists public.rate_limits_keyed (
  bucket        text not null check (bucket ~ '^[a-z][a-z0-9_.]{0,39}$'),
  subject       text not null check (subject ~ '^[0-9a-f]{64}$'),
  window_start  timestamptz not null,
  hits          int not null default 0,
  primary key (bucket, subject, window_start)
);
create index if not exists rate_limits_keyed_window_idx on public.rate_limits_keyed (window_start);
alter table public.rate_limits_keyed enable row level security;  -- no policies: function access only
revoke all on public.rate_limits_keyed from anon, authenticated;

-- Counts one hit for _subject (a SHA-256 hex the app made from a phone number or an IP) and says whether it is
-- within _max per _window_seconds. Fixed windows, like check_rate_limit.
create or replace function public.check_keyed_rate_limit(_bucket text, _subject text, _max int, _window_seconds int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare _start timestamptz; _hits int;
begin
  if _bucket is null or _bucket !~ '^[a-z][a-z0-9_.]{0,39}$' then raise exception 'bad bucket' using errcode = '22023'; end if;
  if _subject is null or _subject !~ '^[0-9a-f]{64}$' then raise exception 'bad subject' using errcode = '22023'; end if;
  if _max is null or _max not between 1 and 100000 or _window_seconds is null or _window_seconds not between 1 and 86400 then
    raise exception 'bad limit' using errcode = '22023';
  end if;
  _start := to_timestamp(floor(extract(epoch from now()) / _window_seconds) * _window_seconds);
  insert into public.rate_limits_keyed (bucket, subject, window_start, hits) values (_bucket, _subject, _start, 1)
  on conflict (bucket, subject, window_start) do update set hits = public.rate_limits_keyed.hits + 1
  returning hits into _hits;
  if random() < 0.02 then
    delete from public.rate_limits_keyed where window_start < now() - interval '2 days';
  end if;
  return _hits <= _max;
end$$;

create or replace function public.purge_rate_limits()
returns int language sql security definer set search_path = '' as $$
  with a as (delete from public.rate_limits where window_start < now() - interval '1 day' returning 1),
       b as (delete from public.rate_limits_keyed where window_start < now() - interval '2 days' returning 1)
  select ((select count(*) from a) + (select count(*) from b))::int;
$$;

-- 3. Denied /admin visits ----------------------------------------------------------------------------------------
create or replace function public.log_admin_denied(_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null or public.has_role('admin', _uid) then return; end if;
  -- One entry a minute per person is enough to see who is knocking.
  if exists (select 1 from public.audit_log where actor_id = _uid and action = 'admin.access_denied'
             and created_at > now() - interval '1 minute') then
    return;
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
  values (_uid, 'admin.access_denied', 'route', left(coalesce(_path, ''), 200), '{}'::jsonb);
end$$;

-- 4. Sign-in code events -----------------------------------------------------------------------------------------
create or replace function public.record_auth_event(_action text, _who text, _metadata jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if _action not in ('auth.otp_requested', 'auth.otp_verified', 'auth.otp_failed', 'auth.otp_limited') then
    raise exception 'bad action' using errcode = '22023';
  end if;
  -- _who is already masked by the app (e.g. +91******3210 or r***@gmail.com); refuse anything that looks whole.
  if _who is null or char_length(_who) > 80 or _who !~ '\*' then raise exception 'bad subject' using errcode = '22023'; end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
  values (null, _action, 'auth', _who, coalesce(_metadata, '{}'::jsonb) - 'phone' - 'email' - 'ip' - 'token');
end$$;

revoke execute on function
  public.audit_log_digest(public.audit_log), public.verify_audit_chain(),
  public.check_keyed_rate_limit(text, text, int, int), public.purge_rate_limits(),
  public.log_admin_denied(text), public.record_auth_event(text, text, jsonb),
  public.audit_log_chain(), public.audit_log_no_truncate()
  from public, anon, authenticated;
grant execute on function public.verify_audit_chain(), public.log_admin_denied(text) to authenticated;
grant execute on function public.verify_audit_chain(), public.check_keyed_rate_limit(text, text, int, int),
  public.purge_rate_limits(), public.record_auth_event(text, text, jsonb) to service_role;

commit;
