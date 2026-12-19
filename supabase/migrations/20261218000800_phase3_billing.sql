-- =============================================================================
-- Phase 3 (framework): orders, coupons, 18% GST invoices and credit notes.
-- Builds on 20261218000700 (referrals). Idempotent: safe to re-run.
--
-- No payment provider is wired in here. A provider adapter (Razorpay comes last)
-- only has to:
--   1. create its own order for orders.total_paise and save the provider order id
--      (set_order_provider_ref), and
--   2. on a verified "payment captured" webhook, call record_payment_event() for
--      idempotency and then capture_order_payment().
-- Until then an admin can record an offline payment (UPI or bank transfer) with
-- admin_record_manual_payment(), which runs the very same fulfilment.
--
-- Money rules
--   * Course prices are GST-exclusive (courses.price_paise). GST is added on top.
--   * Place of supply is the buyer's state (profiles.state_code). Same state as
--     the seller, or either unknown: CGST + SGST, half each. Otherwise IGST.
--   * Amounts are integer paise. GST is rounded to the nearest paisa once, then
--     split; the odd paisa goes to SGST.
--   * Fulfilment (enroll, invoice, coupon use, referral commission, invoice email)
--     happens in one transaction and is keyed by the provider payment id.
--   * Invoice and credit-note numbers are gapless per Indian financial year:
--     INV/2026-27/000001, CN/2026-27/000001.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.billing_settings (
  id                boolean primary key default true check (id),
  seller_name       text not null default 'AI Academy' check (char_length(seller_name) between 1 and 160),
  seller_gstin      text check (seller_gstin is null or seller_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  seller_state_code text check (seller_state_code is null or seller_state_code ~ '^[0-9]{2}$'),
  seller_address    text check (seller_address is null or char_length(seller_address) <= 500),
  sac_code          text not null default '999293' check (sac_code ~ '^[0-9]{4,8}$'),  -- commercial training and coaching
  gst_rate          int not null default 18 check (gst_rate between 0 and 28),
  order_ttl_minutes int not null default 30 check (order_ttl_minutes between 5 and 1440),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.profiles(id) on delete set null,
  check (seller_gstin is null or seller_state_code is null or left(seller_gstin, 2) = seller_state_code)
);
insert into public.billing_settings (id) values (true) on conflict (id) do nothing;
create index if not exists billing_settings_updated_by_idx on public.billing_settings (updated_by);

create table if not exists public.coupons (
  code             text primary key check (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  kind             text not null check (kind in ('percent', 'flat')),
  value            int not null check (value > 0),                       -- percent 1..100, or paise
  course_id        uuid references public.courses(id) on delete cascade, -- null = any course
  max_redemptions  int check (max_redemptions is null or max_redemptions > 0),
  valid_from       timestamptz,
  valid_until      timestamptz,
  is_active        boolean not null default true,
  note             text check (note is null or char_length(note) <= 200),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.profiles(id) on delete set null,
  check (kind <> 'percent' or value <= 100),
  check (valid_until is null or valid_from is null or valid_until > valid_from)
);
create index if not exists coupons_course_idx on public.coupons (course_id);
create index if not exists coupons_created_by_idx on public.coupons (created_by);

create table if not exists public.orders (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.profiles(id) on delete restrict,
  course_id           uuid not null references public.courses(id) on delete restrict,
  course_title        text not null,
  list_paise          bigint not null check (list_paise > 0),
  coupon_code         text references public.coupons(code) on delete set null,
  discount_paise      bigint not null default 0 check (discount_paise >= 0),
  taxable_paise       bigint not null check (taxable_paise >= 0),
  gst_rate            int not null,
  cgst_paise          bigint not null default 0 check (cgst_paise >= 0),
  sgst_paise          bigint not null default 0 check (sgst_paise >= 0),
  igst_paise          bigint not null default 0 check (igst_paise >= 0),
  total_paise         bigint not null check (total_paise >= 0),
  buyer_name          text not null,
  buyer_email         text not null,
  buyer_state_code    text,
  buyer_gstin         text,
  status              text not null default 'created' check (status in ('created', 'paid', 'cancelled', 'refunded')),
  provider            text check (provider is null or provider ~ '^[a-z_]{2,20}$'),
  provider_order_id   text unique,
  provider_payment_id text unique,
  created_at          timestamptz not null default now(),
  expires_at          timestamptz not null,
  paid_at             timestamptz,
  cancelled_at        timestamptz,
  refunded_at         timestamptz,
  refund_reason       text check (refund_reason is null or char_length(refund_reason) <= 500),
  check (taxable_paise = list_paise - discount_paise),
  check (total_paise = taxable_paise + cgst_paise + sgst_paise + igst_paise),
  check ((status in ('paid', 'refunded')) = (paid_at is not null and provider_payment_id is not null))
);
create index if not exists orders_user_idx on public.orders (user_id, created_at desc);
create index if not exists orders_course_idx on public.orders (course_id);
create index if not exists orders_status_idx on public.orders (status, created_at desc);
create index if not exists orders_coupon_idx on public.orders (coupon_code) where coupon_code is not null;
-- At most one open order per learner and course.
create unique index if not exists orders_one_open_idx on public.orders (user_id, course_id) where status = 'created';

create table if not exists public.invoice_counters (
  series  text primary key check (series ~ '^(INV|CN)/[0-9]{4}-[0-9]{2}$'),
  last    int not null default 0
);

create table if not exists public.invoices (
  id            uuid primary key default gen_random_uuid(),
  number        text not null unique,
  kind          text not null check (kind in ('invoice', 'credit_note')),
  order_id      uuid not null references public.orders(id) on delete restrict,
  issued_at     timestamptz not null default now(),
  seller        jsonb not null,
  buyer         jsonb not null,
  sac_code      text not null,
  description   text not null,
  taxable_paise bigint not null,
  gst_rate      int not null,
  cgst_paise    bigint not null,
  sgst_paise    bigint not null,
  igst_paise    bigint not null,
  total_paise   bigint not null,
  reason        text,
  unique (order_id, kind)
);

create table if not exists public.payment_events (
  id            bigint generated always as identity primary key,
  provider      text not null check (provider ~ '^[a-z_]{2,20}$'),
  event_id      text not null check (char_length(event_id) between 1 and 200),
  event_type    text not null check (char_length(event_type) between 1 and 100),
  order_id      uuid references public.orders(id) on delete set null,
  payload       jsonb not null default '{}'::jsonb,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  error         text,
  unique (provider, event_id)
);
create index if not exists payment_events_order_idx on public.payment_events (order_id);

-- ---------------------------------------------------------------------------
-- 2. Internal helpers
-- ---------------------------------------------------------------------------

-- Indian financial year label for a moment, in IST: 2026-27 runs 1 Apr 2026 to 31 Mar 2027.
create or replace function public.financial_year(_at timestamptz)
returns text language sql immutable set search_path = '' as $$
  select case when extract(month from (_at at time zone 'Asia/Kolkata')) >= 4
              then to_char(_at at time zone 'Asia/Kolkata', 'YYYY') || '-' ||
                   lpad(((extract(year from (_at at time zone 'Asia/Kolkata'))::int + 1) % 100)::text, 2, '0')
              else (extract(year from (_at at time zone 'Asia/Kolkata'))::int - 1)::text || '-' ||
                   lpad((extract(year from (_at at time zone 'Asia/Kolkata'))::int % 100)::text, 2, '0') end;
$$;

-- Next gapless number in a series. The row lock serialises concurrent issuers.
create or replace function public.next_document_number(_prefix text, _at timestamptz)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare _series text := _prefix || '/' || public.financial_year(_at); _n int;
begin
  insert into public.invoice_counters (series, last) values (_series, 1)
    on conflict (series) do update set last = public.invoice_counters.last + 1
  returning last into _n;
  return _series || '/' || lpad(_n::text, 6, '0');
end$$;

-- Price breakdown for one learner, course and coupon. Raises 22023 with a user-facing message on a bad coupon.
create or replace function public.price_order(_uid uuid, _course_id uuid, _coupon_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _c public.courses; _s public.billing_settings; _cp public.coupons; _p public.profiles;
  _code text := nullif(upper(btrim(coalesce(_coupon_code, ''))), '');
  _disc bigint := 0; _taxable bigint; _gst bigint; _cgst bigint := 0; _sgst bigint := 0; _igst bigint := 0; _used int;
  _intra boolean;
begin
  select * into _c from public.courses where id = _course_id and status = 'published';
  if _c.id is null then raise exception 'course not found' using errcode = 'P0002'; end if;
  if _c.price_paise = 0 then raise exception 'this course is free; enroll from the course page' using errcode = '22023'; end if;
  select * into _s from public.billing_settings where id;
  select * into _p from public.profiles where id = _uid;
  if _code is not null then
    select * into _cp from public.coupons where code = _code;
    if _cp.code is null or not _cp.is_active then raise exception 'that coupon code is not valid' using errcode = '22023'; end if;
    if _cp.valid_from is not null and now() < _cp.valid_from then raise exception 'that coupon is not active yet' using errcode = '22023'; end if;
    if _cp.valid_until is not null and now() >= _cp.valid_until then raise exception 'that coupon has expired' using errcode = '22023'; end if;
    if _cp.course_id is not null and _cp.course_id <> _course_id then
      raise exception 'that coupon is for a different course' using errcode = '22023';
    end if;
    if exists (select 1 from public.orders o where o.user_id = _uid and o.coupon_code = _code and o.status in ('paid', 'refunded')) then
      raise exception 'you have already used that coupon' using errcode = '22023';
    end if;
    if _cp.max_redemptions is not null then
      -- Paid orders plus other people's open orders still inside their payment window hold a use.
      select count(*)::int into _used from public.orders o
       where o.coupon_code = _code and o.user_id <> _uid
         and (o.status = 'paid' or (o.status = 'created' and o.expires_at > now()));
      if _used >= _cp.max_redemptions then raise exception 'that coupon has been fully used' using errcode = '22023'; end if;
    end if;
    _disc := case when _cp.kind = 'percent' then floor(_c.price_paise * _cp.value / 100.0)::bigint
                  else least(_cp.value::bigint, _c.price_paise) end;
  end if;
  _taxable := _c.price_paise - _disc;
  _gst := round(_taxable * _s.gst_rate / 100.0)::bigint;
  _intra := _s.seller_state_code is null or _p.state_code is null or _p.state_code = _s.seller_state_code;
  if _intra then
    _cgst := floor(_gst / 2.0)::bigint; _sgst := _gst - _cgst;
  else
    _igst := _gst;
  end if;
  return jsonb_build_object(
    'course_id', _c.id, 'course_title', _c.title, 'course_slug', _c.slug,
    'list_paise', _c.price_paise, 'coupon_code', _code, 'discount_paise', _disc, 'taxable_paise', _taxable,
    'gst_rate', _s.gst_rate, 'cgst_paise', _cgst, 'sgst_paise', _sgst, 'igst_paise', _igst,
    'total_paise', _taxable + _gst, 'intra_state', _intra, 'buyer_state_code', _p.state_code);
end$$;

-- Issue the invoice or credit note for an order once. Returns its number.
create or replace function public.issue_billing_document(_order_id uuid, _kind text, _reason text default null)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare _o public.orders; _s public.billing_settings; _num text; _existing text; _sign int := 1;
begin
  select number into _existing from public.invoices where order_id = _order_id and kind = _kind;
  if _existing is not null then return _existing; end if;
  select * into _o from public.orders where id = _order_id;
  select * into _s from public.billing_settings where id;
  _num := public.next_document_number(case _kind when 'invoice' then 'INV' else 'CN' end, now());
  insert into public.invoices (number, kind, order_id, seller, buyer, sac_code, description, taxable_paise, gst_rate,
                               cgst_paise, sgst_paise, igst_paise, total_paise, reason)
    values (_num, _kind, _o.id,
            jsonb_build_object('name', _s.seller_name, 'gstin', _s.seller_gstin, 'state_code', _s.seller_state_code, 'address', _s.seller_address),
            jsonb_build_object('name', _o.buyer_name, 'email', _o.buyer_email, 'state_code', _o.buyer_state_code, 'gstin', _o.buyer_gstin),
            _s.sac_code, 'Online course: ' || _o.course_title
              || case when _o.coupon_code is not null then ' (coupon ' || _o.coupon_code || ')' else '' end,
            _o.taxable_paise, _o.gst_rate, _o.cgst_paise, _o.sgst_paise, _o.igst_paise, _o.total_paise, _reason);
  return _num;
end$$;

-- The one fulfilment path. Idempotent on the payment id. Returns the invoice number.
create or replace function public.fulfil_order(_order_id uuid, _provider text, _payment_id text, _amount_paise bigint)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare _o public.orders; _inv text;
begin
  if _payment_id is null or char_length(_payment_id) not between 1 and 200 then
    raise exception 'payment id required' using errcode = '22023';
  end if;
  select * into _o from public.orders where id = _order_id for update;
  if _o.id is null then raise exception 'order not found' using errcode = 'P0002'; end if;
  if _o.status in ('paid', 'refunded') then
    if _o.provider_payment_id = _payment_id then
      return (select number from public.invoices where order_id = _o.id and kind = 'invoice');
    end if;
    -- A second, different payment for the same order: never fulfil twice. The provider must refund it.
    raise exception 'order already paid by another payment' using errcode = '23505';
  end if;
  if _amount_paise is distinct from _o.total_paise then
    raise exception 'amount does not match the order total' using errcode = '22023';
  end if;
  -- A payment that arrives after the learner cancelled or the window closed is still honoured: the money was taken.
  update public.orders set status = 'paid', provider = _provider, provider_payment_id = _payment_id, paid_at = now(),
         cancelled_at = null
   where id = _o.id;
  insert into public.enrollments (user_id, course_id, source) values (_o.user_id, _o.course_id, 'purchase')
    on conflict (user_id, course_id) do nothing;
  _inv := public.issue_billing_document(_o.id, 'invoice');
  if _o.taxable_paise > 0 then
    perform public.record_referral_sale(_payment_id, _o.user_id, _o.course_id, _o.taxable_paise::int, now());
  end if;
  perform notify.enqueue('invoice:' || _o.id::text, 'order.paid', 'email', _o.buyer_email, 'invoice',
    jsonb_build_object('order_id', _o.id, 'invoice_number', _inv, 'course_title', _o.course_title, 'total_paise', _o.total_paise));
  perform public.write_audit('order.paid', 'order', _o.id::text, jsonb_build_object('status', _o.status),
    jsonb_build_object('provider', _provider, 'payment_id', _payment_id, 'total_paise', _o.total_paise, 'invoice', _inv), '{}'::jsonb);
  return _inv;
end$$;

-- ---------------------------------------------------------------------------
-- 3. Learner RPCs
-- ---------------------------------------------------------------------------

create or replace function public.quote_order(_course_id uuid, _coupon_code text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  return public.price_order(_uid, _course_id, _coupon_code);
end$$;

-- Create (or reuse) the learner's open order. A total of zero (full-discount coupon) is fulfilled straight away.
create or replace function public.create_order(_course_id uuid, _coupon_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _q jsonb; _p public.profiles; _s public.billing_settings; _open public.orders; _id uuid; _inv text;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _p from public.profiles where id = _uid;
  if _p.is_suspended then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('order:' || _uid::text || ':' || _course_id::text, 0));
  if exists (select 1 from public.enrollments where user_id = _uid and course_id = _course_id) then
    raise exception 'you already have this course' using errcode = '22023';
  end if;
  _q := public.price_order(_uid, _course_id, _coupon_code);
  select * into _s from public.billing_settings where id;

  select * into _open from public.orders where user_id = _uid and course_id = _course_id and status = 'created';
  if _open.id is not null then
    if _open.expires_at > now() and _open.coupon_code is not distinct from (_q->>'coupon_code')
       and _open.total_paise = (_q->>'total_paise')::bigint and _open.provider_order_id is null then
      return jsonb_build_object('order_id', _open.id, 'status', _open.status, 'total_paise', _open.total_paise, 'reused', true);
    end if;
    -- Replace a stale or different open order. One already sent to a provider is kept if still live, so a payment in
    -- flight can't be orphaned.
    if _open.provider_order_id is not null and _open.expires_at > now() then
      raise exception 'you have a payment in progress for this course; finish or cancel it first' using errcode = '22023';
    end if;
    update public.orders set status = 'cancelled', cancelled_at = now() where id = _open.id;
  end if;

  insert into public.orders (user_id, course_id, course_title, list_paise, coupon_code, discount_paise, taxable_paise, gst_rate,
                             cgst_paise, sgst_paise, igst_paise, total_paise, buyer_name, buyer_email, buyer_state_code,
                             buyer_gstin, expires_at)
    values (_uid, _course_id, _q->>'course_title', (_q->>'list_paise')::bigint, _q->>'coupon_code', (_q->>'discount_paise')::bigint,
            (_q->>'taxable_paise')::bigint, (_q->>'gst_rate')::int, (_q->>'cgst_paise')::bigint, (_q->>'sgst_paise')::bigint,
            (_q->>'igst_paise')::bigint, (_q->>'total_paise')::bigint, coalesce(_p.full_name, _p.email::text), _p.email::text,
            _p.state_code, _p.gstin, now() + make_interval(mins => _s.order_ttl_minutes))
  returning id into _id;
  perform public.write_audit('order.created', 'order', _id::text, null, _q, '{}'::jsonb);

  if (_q->>'total_paise')::bigint = 0 then
    _inv := public.fulfil_order(_id, 'coupon', 'free:' || _id::text, 0);
    return jsonb_build_object('order_id', _id, 'status', 'paid', 'total_paise', 0, 'invoice', _inv, 'reused', false);
  end if;
  return jsonb_build_object('order_id', _id, 'status', 'created', 'total_paise', (_q->>'total_paise')::bigint, 'reused', false);
end$$;

create or replace function public.cancel_order(_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  update public.orders set status = 'cancelled', cancelled_at = now()
   where id = _order_id and user_id = auth.uid() and status = 'created';
  if not found then raise exception 'order not found or already closed' using errcode = 'P0002'; end if;
end$$;

-- One order with its documents, for its buyer or an admin.
create or replace function public.get_order(_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _o public.orders;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _o from public.orders where id = _order_id;
  if _o.id is null or (_o.user_id <> auth.uid() and not public.has_role('admin')) then return null; end if;
  return (to_jsonb(_o) - 'provider_order_id')
    || jsonb_build_object(
         'expired', _o.status = 'created' and _o.expires_at <= now(),
         'course_slug', (select slug from public.courses where id = _o.course_id),
         'invoice_number', (select number from public.invoices where order_id = _o.id and kind = 'invoice'),
         'credit_note_number', (select number from public.invoices where order_id = _o.id and kind = 'credit_note'));
end$$;

create or replace function public.my_orders()
returns table (id uuid, course_title text, course_slug text, total_paise bigint, status text, expired boolean,
               created_at timestamptz, paid_at timestamptz, invoice_number text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  return query
    select o.id, o.course_title, c.slug, o.total_paise, o.status, o.status = 'created' and o.expires_at <= now(),
           o.created_at, o.paid_at,
           (select i.number from public.invoices i where i.order_id = o.id and i.kind = 'invoice')
      from public.orders o left join public.courses c on c.id = o.course_id
     where o.user_id = auth.uid()
     order by o.created_at desc limit 200;
end$$;

-- A tax document by number, for its buyer or an admin.
create or replace function public.get_billing_document(_number text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _i public.invoices; _o public.orders;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _i from public.invoices where number = _number;
  if _i.id is null then return null; end if;
  select * into _o from public.orders where id = _i.order_id;
  if _o.user_id <> auth.uid() and not public.has_role('admin') then return null; end if;
  return to_jsonb(_i) || jsonb_build_object(
    'original_number', case when _i.kind = 'credit_note'
                            then (select number from public.invoices where order_id = _i.order_id and kind = 'invoice') end,
    'order_status', _o.status, 'paid_at', _o.paid_at);
end$$;

-- ---------------------------------------------------------------------------
-- 4. Provider and admin RPCs
-- ---------------------------------------------------------------------------

-- Webhook idempotency: true the first time an event id is seen.
create or replace function public.record_payment_event(_provider text, _event_id text, _event_type text,
                                                        _order_id uuid default null, _payload jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into public.payment_events (provider, event_id, event_type, order_id, payload)
    values (_provider, _event_id, _event_type, _order_id, coalesce(_payload, '{}'::jsonb))
  on conflict (provider, event_id) do nothing;
  return found;
end$$;

create or replace function public.set_order_provider_ref(_order_id uuid, _provider text, _provider_order_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.orders set provider = _provider, provider_order_id = _provider_order_id
   where id = _order_id and status = 'created' and (provider_order_id is null or provider_order_id = _provider_order_id);
  if not found then raise exception 'order not open or already linked' using errcode = '22023'; end if;
end$$;

create or replace function public.capture_order_payment(_order_id uuid, _provider text, _payment_id text, _amount_paise bigint)
returns text language plpgsql security definer set search_path = '' as $$
begin
  return public.fulfil_order(_order_id, _provider, _payment_id, _amount_paise);
end$$;

-- An admin records money received outside a gateway (UPI, bank transfer). Same fulfilment as a gateway payment.
create or replace function public.admin_record_manual_payment(_order_id uuid, _reference text)
returns text language plpgsql security definer set search_path = '' as $$
declare _ref text := btrim(coalesce(_reference, '')); _o public.orders;
begin
  perform public.admin_require();
  if char_length(_ref) not between 4 and 64 then
    raise exception 'enter the UPI or bank reference (4 to 64 characters)' using errcode = '22023';
  end if;
  select * into _o from public.orders where id = _order_id;
  if _o.id is null then raise exception 'order not found' using errcode = 'P0002'; end if;
  if _o.status not in ('created', 'cancelled') then raise exception 'this order is already paid' using errcode = '22023'; end if;
  return public.fulfil_order(_order_id, 'manual', 'manual:' || _ref, _o.total_paise);
end$$;

-- Records a refund that was made (gateway refund API or bank transfer): removes access, issues a credit note and
-- takes back any referral commission. Does not move money itself.
create or replace function public.mark_order_refunded(_order_id uuid, _reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare _o public.orders; _cn text; _r text := nullif(btrim(coalesce(_reason, '')), '');
begin
  if _r is null then raise exception 'give a reason for the refund' using errcode = '22023'; end if;
  select * into _o from public.orders where id = _order_id for update;
  if _o.id is null then raise exception 'order not found' using errcode = 'P0002'; end if;
  if _o.status = 'refunded' then return (select number from public.invoices where order_id = _o.id and kind = 'credit_note'); end if;
  if _o.status <> 'paid' then raise exception 'only a paid order can be refunded' using errcode = '22023'; end if;
  update public.orders set status = 'refunded', refunded_at = now(), refund_reason = left(_r, 500) where id = _o.id;
  delete from public.enrollments where user_id = _o.user_id and course_id = _o.course_id and source = 'purchase';
  _cn := public.issue_billing_document(_o.id, 'credit_note', left(_r, 500));
  perform public.reverse_referral_sale(_o.provider_payment_id, 'refund: ' || left(_r, 400));
  perform public.write_audit('order.refunded', 'order', _o.id::text, jsonb_build_object('status', 'paid'),
    jsonb_build_object('credit_note', _cn, 'reason', _r), '{}'::jsonb);
  return _cn;
end$$;

create or replace function public.admin_refund_order(_order_id uuid, _reason text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return public.mark_order_refunded(_order_id, _reason);
end$$;

create or replace function public.admin_orders(_status text default null, _limit int default 200)
returns table (id uuid, buyer_name text, buyer_email text, course_title text, total_paise bigint, coupon_code text,
               status text, expired boolean, provider text, provider_payment_id text, created_at timestamptz,
               paid_at timestamptz, invoice_number text, credit_note_number text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return query
    select o.id, o.buyer_name, o.buyer_email, o.course_title, o.total_paise, o.coupon_code, o.status,
           o.status = 'created' and o.expires_at <= now(), o.provider, o.provider_payment_id, o.created_at, o.paid_at,
           (select i.number from public.invoices i where i.order_id = o.id and i.kind = 'invoice'),
           (select i.number from public.invoices i where i.order_id = o.id and i.kind = 'credit_note')
      from public.orders o
     where _status is null or o.status = _status
     order by o.created_at desc
     limit least(greatest(coalesce(_limit, 200), 1), 1000);
end$$;

create or replace function public.admin_billing_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return (select to_jsonb(s) - 'id' - 'updated_by' from public.billing_settings s where id);
end$$;

create or replace function public.admin_save_billing_settings(
  _seller_name text, _seller_gstin text, _seller_state_code text, _seller_address text, _gst_rate int, _order_ttl_minutes int)
returns void language plpgsql security definer set search_path = '' as $$
declare _before jsonb;
begin
  perform public.admin_require();
  select to_jsonb(s) - 'id' - 'updated_at' - 'updated_by' into _before from public.billing_settings s where id;
  begin
    update public.billing_settings set seller_name = btrim(_seller_name), seller_gstin = nullif(upper(btrim(coalesce(_seller_gstin, ''))), ''),
           seller_state_code = nullif(btrim(coalesce(_seller_state_code, '')), ''), seller_address = nullif(btrim(coalesce(_seller_address, '')), ''),
           gst_rate = _gst_rate, order_ttl_minutes = _order_ttl_minutes, updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or not_null_violation then
    raise exception 'check the GSTIN, state code and rates (the GSTIN must start with the state code)' using errcode = '22023';
  end;
  perform public.write_audit('billing.settings_saved', 'billing_settings', 'global', _before,
    (select to_jsonb(s) - 'id' - 'updated_at' - 'updated_by' from public.billing_settings s where id), '{}'::jsonb);
end$$;

create or replace function public.admin_coupons()
returns table (code text, kind text, value int, course_id uuid, course_title text, max_redemptions int, used bigint,
               valid_from timestamptz, valid_until timestamptz, is_active boolean, note text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return query
    select cp.code, cp.kind, cp.value, cp.course_id, c.title, cp.max_redemptions,
           (select count(*) from public.orders o where o.coupon_code = cp.code and o.status = 'paid'),
           cp.valid_from, cp.valid_until, cp.is_active, cp.note, cp.created_at
      from public.coupons cp left join public.courses c on c.id = cp.course_id
     order by cp.created_at desc;
end$$;

create or replace function public.admin_save_coupon(
  _code text, _kind text, _value int, _course_id uuid, _max_redemptions int, _valid_from timestamptz,
  _valid_until timestamptz, _is_active boolean, _note text)
returns void language plpgsql security definer set search_path = '' as $$
declare _norm text := upper(btrim(coalesce(_code, ''))); _before jsonb;
begin
  perform public.admin_require();
  select to_jsonb(cp) into _before from public.coupons cp where code = _norm;
  begin
    insert into public.coupons as cp (code, kind, value, course_id, max_redemptions, valid_from, valid_until, is_active, note, created_by)
      values (_norm, _kind, _value, _course_id, _max_redemptions, _valid_from, _valid_until, coalesce(_is_active, true),
              nullif(btrim(coalesce(_note, '')), ''), auth.uid())
    on conflict (code) do update set kind = excluded.kind, value = excluded.value, course_id = excluded.course_id,
      max_redemptions = excluded.max_redemptions, valid_from = excluded.valid_from, valid_until = excluded.valid_until,
      is_active = excluded.is_active, note = excluded.note;
  exception when check_violation or not_null_violation then
    raise exception 'check the coupon: code 3 to 32 letters or digits, percent 1 to 100, end after start' using errcode = '22023';
  when foreign_key_violation then
    raise exception 'that course does not exist' using errcode = '22023';
  end;
  perform public.write_audit(case when _before is null then 'coupon.created' else 'coupon.updated' end, 'coupon', _norm, _before,
    (select to_jsonb(cp) from public.coupons cp where code = _norm), '{}'::jsonb);
end$$;

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------
revoke all on public.billing_settings, public.coupons, public.orders, public.invoice_counters, public.invoices,
              public.payment_events from anon, authenticated;

revoke execute on function
  public.financial_year(timestamptz), public.next_document_number(text, timestamptz), public.price_order(uuid, uuid, text),
  public.issue_billing_document(uuid, text, text), public.fulfil_order(uuid, text, text, bigint),
  public.quote_order(uuid, text), public.create_order(uuid, text), public.cancel_order(uuid), public.get_order(uuid),
  public.my_orders(), public.get_billing_document(text),
  public.record_payment_event(text, text, text, uuid, jsonb), public.set_order_provider_ref(uuid, text, text),
  public.capture_order_payment(uuid, text, text, bigint), public.mark_order_refunded(uuid, text),
  public.admin_record_manual_payment(uuid, text), public.admin_refund_order(uuid, text), public.admin_orders(text, int),
  public.admin_billing_settings(), public.admin_save_billing_settings(text, text, text, text, int, int),
  public.admin_coupons(), public.admin_save_coupon(text, text, int, uuid, int, timestamptz, timestamptz, boolean, text)
  from public, anon, authenticated;

grant execute on function
  public.quote_order(uuid, text), public.create_order(uuid, text), public.cancel_order(uuid), public.get_order(uuid),
  public.my_orders(), public.get_billing_document(text),
  public.admin_record_manual_payment(uuid, text), public.admin_refund_order(uuid, text), public.admin_orders(text, int),
  public.admin_billing_settings(), public.admin_save_billing_settings(text, text, text, text, int, int),
  public.admin_coupons(), public.admin_save_coupon(text, text, int, uuid, int, timestamptz, timestamptz, boolean, text)
  to authenticated;

-- The payment adapter (server-side, service role) links orders, records webhook events, captures and refunds.
grant execute on function
  public.record_payment_event(text, text, text, uuid, jsonb), public.set_order_provider_ref(uuid, text, text),
  public.capture_order_payment(uuid, text, text, bigint), public.mark_order_refunded(uuid, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 6. RLS (no policies: RPC access only)
-- ---------------------------------------------------------------------------
alter table public.billing_settings enable row level security;
alter table public.coupons          enable row level security;
alter table public.orders           enable row level security;
alter table public.invoice_counters enable row level security;
alter table public.invoices         enable row level security;
alter table public.payment_events   enable row level security;

commit;
