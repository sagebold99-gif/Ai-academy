-- Two tiers per course (Rishi, 2026-12-24: "Two tiers per course", from the pricing options after the market gap report).
--
-- * Self-paced tier: courses.price_paise, as before. Nothing changes for courses without a cohort tier.
-- * Live cohort tier: courses.cohort_price_paise (null = no cohort tier), with an optional start date, seat cap and a
--   short "what's included" line. The editor saves these through staff_save_cohort_tier.
-- * Orders and enrollments record their tier. A cohort order is priced from cohort_price_paise and its invoice line
--   reads "<course> (live cohort)". Seats are held by cohort enrollments plus other people's open cohort orders.
-- * Perks that are the cohort's: 1:1 session requests (session_eligible) and live classes an editor marks "cohort only"
--   (live_sessions.audience). Self-paced learners keep lessons, quizzes, the tutor, the discussion and the certificate.
-- * quote_order_tier / create_order_tier take the tier; quote_order / create_order stay as self-paced shortcuts, so
--   existing callers keep working.
-- Prices are not changed here: the editor sets both in Course builder > course > Details.

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
alter table public.courses add column if not exists cohort_price_paise bigint check (cohort_price_paise is null or cohort_price_paise > 0);
alter table public.courses add column if not exists cohort_starts_on date;
alter table public.courses add column if not exists cohort_seats integer check (cohort_seats is null or cohort_seats between 1 and 500);
alter table public.courses add column if not exists cohort_details text check (cohort_details is null or char_length(cohort_details) <= 1000);

alter table public.orders add column if not exists tier text not null default 'self_paced' check (tier in ('self_paced', 'cohort'));
alter table public.enrollments add column if not exists tier text not null default 'self_paced' check (tier in ('self_paced', 'cohort'));
create index if not exists enrollments_course_tier_idx on public.enrollments (course_id) where tier = 'cohort';

alter table public.live_sessions add column if not exists audience text not null default 'all' check (audience in ('all', 'cohort'));
grant insert (audience), update (audience) on public.live_sessions to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Editor: the cohort tier of a course
-- ---------------------------------------------------------------------------
create or replace function public.staff_save_cohort_tier(_course_id uuid, _price_paise bigint, _starts_on date, _seats integer, _details text)
returns void language plpgsql security definer set search_path = '' as $$
declare _old jsonb;
begin
  if not public.can_edit_course(_course_id, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  if _price_paise is not null and _price_paise <= 0 then raise exception 'the cohort price must be more than zero' using errcode = '22023'; end if;
  select jsonb_build_object('cohort_price_paise', c.cohort_price_paise, 'cohort_starts_on', c.cohort_starts_on,
                            'cohort_seats', c.cohort_seats)
    into _old from public.courses c where c.id = _course_id;
  update public.courses
     set cohort_price_paise = _price_paise,
         cohort_starts_on = case when _price_paise is null then null else _starts_on end,
         cohort_seats = case when _price_paise is null then null else _seats end,
         cohort_details = case when _price_paise is null then null else nullif(btrim(coalesce(_details, '')), '') end
   where id = _course_id;
  perform public.write_audit('course.cohort_tier_saved', 'course', _course_id::text, _old,
    jsonb_build_object('cohort_price_paise', _price_paise, 'cohort_starts_on', _starts_on, 'cohort_seats', _seats));
end$$;

-- Seats still free in the cohort, or null when there is no cap. Other people's open orders hold a seat while live.
create or replace function public.cohort_seats_left(_course_id uuid, _uid uuid default null)
returns integer language sql stable security definer set search_path = '' as $$
  select case when c.cohort_seats is null then null else greatest(0, c.cohort_seats
    - (select count(*) from public.enrollments e where e.course_id = c.id and e.tier = 'cohort')::int
    - (select count(*) from public.orders o where o.course_id = c.id and o.tier = 'cohort' and o.status = 'created'
         and o.expires_at > now() and o.user_id is distinct from _uid)::int) end
    from public.courses c where c.id = _course_id;
$$;

-- ---------------------------------------------------------------------------
-- 3. Pricing and orders with a tier
-- ---------------------------------------------------------------------------
create or replace function public.price_order(_uid uuid, _course_id uuid, _coupon_code text, _tier text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _c public.courses; _s public.billing_settings; _cp public.coupons; _p public.profiles;
  _code text := nullif(upper(btrim(coalesce(_coupon_code, ''))), '');
  _disc bigint := 0; _taxable bigint; _gst bigint; _cgst bigint := 0; _sgst bigint := 0; _igst bigint := 0; _used int;
  _intra boolean; _list bigint; _title text; _left int;
begin
  if _tier not in ('self_paced', 'cohort') then raise exception 'unknown tier' using errcode = '22023'; end if;
  select * into _c from public.courses where id = _course_id and status = 'published';
  if _c.id is null then raise exception 'course not found' using errcode = 'P0002'; end if;
  if _tier = 'cohort' then
    if _c.cohort_price_paise is null then raise exception 'this course has no live cohort' using errcode = '22023'; end if;
    _left := public.cohort_seats_left(_c.id, _uid);
    if _left is not null and _left <= 0 then raise exception 'the live cohort is full' using errcode = '55000'; end if;
    _list := _c.cohort_price_paise;
    _title := _c.title || ' (live cohort)';
  else
    if _c.price_paise = 0 then raise exception 'this course is free; enroll from the course page' using errcode = '22023'; end if;
    _list := _c.price_paise;
    _title := _c.title;
  end if;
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
      select count(*)::int into _used from public.orders o
       where o.coupon_code = _code and o.user_id <> _uid
         and (o.status = 'paid' or (o.status = 'created' and o.expires_at > now()));
      if _used >= _cp.max_redemptions then raise exception 'that coupon has been fully used' using errcode = '22023'; end if;
    end if;
    _disc := case when _cp.kind = 'percent' then floor(_list * _cp.value / 100.0)::bigint
                  else least(_cp.value::bigint, _list) end;
  end if;
  _taxable := _list - _disc;
  _gst := round(_taxable * _s.gst_rate / 100.0)::bigint;
  _intra := _s.seller_state_code is null or _p.state_code is null or _p.state_code = _s.seller_state_code;
  if _intra then
    _cgst := floor(_gst / 2.0)::bigint; _sgst := _gst - _cgst;
  else
    _igst := _gst;
  end if;
  return jsonb_build_object(
    'course_id', _c.id, 'course_title', _title, 'course_slug', _c.slug, 'tier', _tier,
    'list_paise', _list, 'coupon_code', _code, 'discount_paise', _disc, 'taxable_paise', _taxable,
    'gst_rate', _s.gst_rate, 'cgst_paise', _cgst, 'sgst_paise', _sgst, 'igst_paise', _igst,
    'total_paise', _taxable + _gst, 'intra_state', _intra, 'buyer_state_code', _p.state_code);
end$$;

-- The three-argument form stays for anything that still calls it: self-paced.
create or replace function public.price_order(_uid uuid, _course_id uuid, _coupon_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.price_order(_uid, _course_id, _coupon_code, 'self_paced');
$$;

create or replace function public.quote_order_tier(_course_id uuid, _coupon_code text, _tier text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  return public.price_order(_uid, _course_id, _coupon_code, coalesce(_tier, 'self_paced'));
end$$;

create or replace function public.quote_order(_course_id uuid, _coupon_code text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.quote_order_tier(_course_id, _coupon_code, 'self_paced');
$$;

-- Create (or reuse) the learner's open order for a tier. A total of zero (full-discount coupon) is fulfilled at once.
create or replace function public.create_order_tier(_course_id uuid, _coupon_code text, _tier text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _q jsonb; _p public.profiles; _s public.billing_settings; _open public.orders; _id uuid; _inv text;
  _have text;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  _tier := coalesce(_tier, 'self_paced');
  select * into _p from public.profiles where id = _uid;
  if _p.is_suspended then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('order:' || _uid::text || ':' || _course_id::text, 0));
  select e.tier into _have from public.enrollments e where e.user_id = _uid and e.course_id = _course_id;
  if _have is not null then
    if _have = 'self_paced' and _tier = 'cohort' then
      raise exception 'you already have the self-paced course; ask on the Help page to move to the live cohort' using errcode = '22023';
    end if;
    raise exception 'you already have this course' using errcode = '22023';
  end if;
  -- Seats: one cohort order at a time per course, so two people can't take the last seat together.
  if _tier = 'cohort' then perform pg_advisory_xact_lock(hashtextextended('cohort:' || _course_id::text, 0)); end if;
  _q := public.price_order(_uid, _course_id, _coupon_code, _tier);
  select * into _s from public.billing_settings where id;

  select * into _open from public.orders where user_id = _uid and course_id = _course_id and status = 'created';
  if _open.id is not null then
    if _open.expires_at > now() and _open.tier = _tier and _open.coupon_code is not distinct from (_q->>'coupon_code')
       and _open.total_paise = (_q->>'total_paise')::bigint then
      return jsonb_build_object('order_id', _open.id, 'status', _open.status, 'total_paise', _open.total_paise, 'reused', true);
    end if;
    if _open.provider_order_id is not null and _open.expires_at > now() then
      raise exception 'you have a payment in progress for this course; finish or cancel it first' using errcode = '22023';
    end if;
    update public.orders set status = 'cancelled', cancelled_at = now() where id = _open.id;
  end if;

  insert into public.orders (user_id, course_id, course_title, tier, list_paise, coupon_code, discount_paise, taxable_paise, gst_rate,
                             cgst_paise, sgst_paise, igst_paise, total_paise, buyer_name, buyer_email, buyer_state_code,
                             buyer_gstin, expires_at)
    values (_uid, _course_id, _q->>'course_title', _tier, (_q->>'list_paise')::bigint, _q->>'coupon_code', (_q->>'discount_paise')::bigint,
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

create or replace function public.create_order(_course_id uuid, _coupon_code text default null)
returns jsonb language sql security definer set search_path = '' as $$
  select public.create_order_tier(_course_id, _coupon_code, 'self_paced');
$$;

-- The one fulfilment path (copy of 20261218000800 with the enrollment's tier).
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
    raise exception 'order already paid by another payment' using errcode = '23505';
  end if;
  if _amount_paise is distinct from _o.total_paise then
    raise exception 'amount does not match the order total' using errcode = '22023';
  end if;
  update public.orders set status = 'paid', provider = _provider, provider_payment_id = _payment_id, paid_at = now(),
         cancelled_at = null
   where id = _o.id;
  insert into public.enrollments (user_id, course_id, source, tier) values (_o.user_id, _o.course_id, 'purchase', _o.tier)
    on conflict (user_id, course_id) do update set tier = 'cohort' where excluded.tier = 'cohort';
  _inv := public.issue_billing_document(_o.id, 'invoice');
  if _o.taxable_paise > 0 then
    perform public.record_referral_sale(_payment_id, _o.user_id, _o.course_id, _o.taxable_paise::int, now());
  end if;
  perform notify.enqueue('invoice:' || _o.id::text, 'order.paid', 'email', _o.buyer_email, 'invoice',
    jsonb_build_object('order_id', _o.id, 'invoice_number', _inv, 'course_title', _o.course_title, 'total_paise', _o.total_paise));
  perform public.write_audit('order.paid', 'order', _o.id::text, jsonb_build_object('status', _o.status),
    jsonb_build_object('provider', _provider, 'payment_id', _payment_id, 'total_paise', _o.total_paise, 'invoice', _inv,
                       'tier', _o.tier), '{}'::jsonb);
  return _inv;
end$$;

-- The caller's tier on a course: 'cohort', 'self_paced', or null when not enrolled.
create or replace function public.my_course_tier(_course_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select e.tier from public.enrollments e where e.user_id = auth.uid() and e.course_id = _course_id;
$$;

-- ---------------------------------------------------------------------------
-- 4. Cohort perks
-- ---------------------------------------------------------------------------
-- 1:1 sessions come with the live cohort (was: any paid course).
create or replace function public.session_eligible(_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select _uid is not null and (public.is_staff(_uid) or exists (
    select 1 from public.enrollments e join public.profiles p on p.id = e.user_id
     where e.user_id = _uid and e.tier = 'cohort' and not p.is_suspended));
$$;

create or replace function public.session_request_submit(_kind text, _course_id uuid, _note text, _preferred_times text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _id uuid;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if not public.session_eligible(_uid) then
    raise exception '1:1 sessions come with the live cohort' using errcode = '42501';
  end if;
  if _kind not in ('capstone_review', 'mock_interview', 'resume_review', 'career_chat', 'doubt_session') then
    raise exception 'unknown session type' using errcode = '22023';
  end if;
  if _course_id is not null and not public.is_enrolled(_course_id, _uid) and not public.is_staff(_uid) then
    raise exception 'pick a course you are enrolled in' using errcode = '22023';
  end if;
  _note := btrim(coalesce(_note, ''));
  if char_length(_note) not between 10 and 1500 then raise exception 'tell us a bit more (10 to 1500 characters)' using errcode = '22023'; end if;
  if (select count(*) from public.session_requests where user_id = _uid and status in ('requested', 'scheduled')) >= 2 then
    raise exception 'you already have 2 open requests; cancel one or wait for it to finish' using errcode = '54000';
  end if;
  insert into public.session_requests (user_id, course_id, kind, note, preferred_times)
  values (_uid, _course_id, _kind, _note, nullif(btrim(coalesce(_preferred_times, '')), ''))
  returning id into _id;
  return _id;
end$$;

-- Join link and recording (copy of 20261218000400): a "cohort" class is for cohort learners and editors only.
create or replace function public.live_session_links(_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _s public.live_sessions; _editor boolean; _open boolean; _cohort_only boolean;
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into _s from public.live_sessions where id = _session_id;
  if _s.id is null then raise exception 'session not found' using errcode = 'P0002'; end if;
  _editor := public.can_edit_course(_s.course_id, _uid);
  if not _editor and not (public.is_enrolled(_s.course_id, _uid)
       and exists (select 1 from public.courses c where c.id = _s.course_id and c.status = 'published')) then
    raise exception 'enroll to join live sessions' using errcode = '42501';
  end if;
  _cohort_only := _s.audience = 'cohort' and not _editor
    and not exists (select 1 from public.enrollments e where e.user_id = _uid and e.course_id = _s.course_id and e.tier = 'cohort');
  _open := _s.status = 'scheduled'
       and now() between _s.starts_at - interval '15 minutes' and _s.starts_at + make_interval(mins => _s.duration_minutes);
  return jsonb_build_object(
    'join_url', case when not _cohort_only and (_editor or _open) then _s.join_url end,
    'join_opens_at', _s.starts_at - interval '15 minutes',
    'recording_url', case when _cohort_only then null else _s.recording_url end,
    'cohort_only', _cohort_only);
end$$;

-- ---------------------------------------------------------------------------
-- 5. Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  public.price_order(uuid, uuid, text, text),
  public.price_order(uuid, uuid, text),
  public.cohort_seats_left(uuid, uuid),
  public.staff_save_cohort_tier(uuid, bigint, date, integer, text),
  public.quote_order_tier(uuid, text, text),
  public.create_order_tier(uuid, text, text),
  public.my_course_tier(uuid)
  from public, anon;
revoke execute on function public.price_order(uuid, uuid, text, text), public.price_order(uuid, uuid, text),
  public.cohort_seats_left(uuid, uuid), public.fulfil_order(uuid, text, text, bigint) from authenticated;
grant execute on function
  public.staff_save_cohort_tier(uuid, bigint, date, integer, text),
  public.quote_order_tier(uuid, text, text),
  public.create_order_tier(uuid, text, text),
  public.my_course_tier(uuid)
  to authenticated;
