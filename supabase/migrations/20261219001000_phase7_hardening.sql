-- =============================================================================
-- Phase 7 groundwork: hardening that needs no paid service.
-- Builds on 20261219000900. Idempotent: safe to re-run.
--   1. recompute_course_completion was still callable by signed-in users through Supabase's default grants.
--   2. Per-user rate limits for server actions (check_rate_limit).
--   3. Gateway refunds recorded by payment id (service role only), so a refund of a refused second payment
--      can never mark the paid order refunded.
-- =============================================================================

begin;

-- 1. Internal helper, called only from SECURITY DEFINER functions.
revoke execute on function public.recompute_course_completion(uuid, uuid) from public, anon, authenticated;

-- 2. Rate limits: one row per (bucket, user, window). Fixed windows; small and cheap.
create table if not exists public.rate_limits (
  bucket        text not null check (bucket ~ '^[a-z][a-z0-9_.]{0,39}$'),
  subject       uuid not null,
  window_start  timestamptz not null,
  hits          int not null default 0,
  primary key (bucket, subject, window_start)
);
create index if not exists rate_limits_window_idx on public.rate_limits (window_start);
alter table public.rate_limits enable row level security;  -- no policies: function access only
revoke all on public.rate_limits from anon, authenticated;

-- Counts one hit for the signed-in user and says whether it is within _max per _window_seconds.
create or replace function public.check_rate_limit(_bucket text, _max int, _window_seconds int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _start timestamptz; _hits int;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if _bucket is null or _bucket !~ '^[a-z][a-z0-9_.]{0,39}$' then raise exception 'bad bucket' using errcode = '22023'; end if;
  if _max is null or _max not between 1 and 10000 or _window_seconds is null or _window_seconds not between 1 and 86400 then
    raise exception 'bad limit' using errcode = '22023';
  end if;
  _start := to_timestamp(floor(extract(epoch from now()) / _window_seconds) * _window_seconds);
  insert into public.rate_limits (bucket, subject, window_start, hits) values (_bucket, _uid, _start, 1)
  on conflict (bucket, subject, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into _hits;
  -- Tidy this user's old windows now and then (about 1 call in 50).
  if random() < 0.02 then
    delete from public.rate_limits where subject = _uid and window_start < now() - interval '1 day';
  end if;
  return _hits <= _max;
end$$;

-- Service role: drop every window older than a day (for a scheduled job, optional).
create or replace function public.purge_rate_limits()
returns int language sql security definer set search_path = '' as $$
  with d as (delete from public.rate_limits where window_start < now() - interval '1 day' returning 1)
  select count(*)::int from d;
$$;

-- 3. A full refund made at the gateway, matched on the payment that paid the order.
create or replace function public.mark_order_refunded_by_payment(_provider text, _payment_id text, _reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  select o.id into _id from public.orders o where o.provider = _provider and o.provider_payment_id = _payment_id;
  if _id is null then raise exception 'no order was paid with that payment' using errcode = 'P0002'; end if;
  return public.mark_order_refunded(_id, _reason);
end$$;

revoke execute on function
  public.check_rate_limit(text, int, int), public.purge_rate_limits(),
  public.mark_order_refunded_by_payment(text, text, text)
  from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, int, int) to authenticated;
grant execute on function public.purge_rate_limits(), public.mark_order_refunded_by_payment(text, text, text) to service_role;

commit;
