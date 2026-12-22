-- Paid checkout stays closed until the seller's GSTIN and state are saved (bug B12, Rishi's choice on 2026-12-22:
-- "Block paid checkout").
--
-- Before this, checkout added 18% GST with no seller GSTIN or state, so invoices showed tax the academy may not be
-- registered to charge, split CGST + SGST by default.
-- * public.paid_checkout_open(): true once billing_settings has seller_gstin and seller_state_code. Readable by
--   signed-in people, so the course page can show "not on sale yet" instead of a Buy button.
-- * public.price_order (used by quote_order and create_order): refuses a paid course while checkout is closed.
-- * public.admin_record_manual_payment: refuses while checkout is closed, so no invoice goes out without a GSTIN.
-- Free courses and full-discount coupons on free courses are unaffected. Payments a gateway already took are still
-- honoured by fulfil_order (no gateway is switched on).

create or replace function public.paid_checkout_open()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.seller_gstin is not null and s.seller_state_code is not null
                     from public.billing_settings s where s.id), false);
$$;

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
  -- No GST may be charged without the seller's GSTIN and state, so paid checkout stays closed until both are saved.
  if _s.seller_gstin is null or _s.seller_state_code is null then
    raise exception 'Paid courses aren''t on sale yet. Please check back soon.' using errcode = '55000';
  end if;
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

create or replace function public.admin_record_manual_payment(_order_id uuid, _reference text)
returns text language plpgsql security definer set search_path = '' as $$
declare _ref text := btrim(coalesce(_reference, '')); _o public.orders;
begin
  perform public.admin_require();
  if not public.paid_checkout_open() then
    raise exception 'Save the seller GSTIN and state in Billing settings first: an invoice can''t charge GST without them.' using errcode = '55000';
  end if;
  if char_length(_ref) not between 4 and 64 then
    raise exception 'enter the UPI or bank reference (4 to 64 characters)' using errcode = '22023';
  end if;
  select * into _o from public.orders where id = _order_id;
  if _o.id is null then raise exception 'order not found' using errcode = 'P0002'; end if;
  if _o.status not in ('created', 'cancelled') then raise exception 'this order is already paid' using errcode = '22023'; end if;
  return public.fulfil_order(_order_id, 'manual', 'manual:' || _ref, _o.total_paise);
end$$;

revoke execute on function public.paid_checkout_open() from public, anon;
grant execute on function public.paid_checkout_open() to authenticated;
