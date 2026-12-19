-- =============================================================================
-- Phase 6: referrals, commission ledger and payout approvals.
-- Builds on 20261218000600. Idempotent: safe to re-run.
--
-- Model
--   * An admin gives someone the 'affiliate' role (Phase 1 admin_set_role). The
--     affiliate gets one referral code (created on first visit to their portal).
--   * A visitor who arrives with ?ref=CODE and signs up within the window is
--     attributed to that affiliate, once and for good (first touch). Nobody can
--     refer themselves.
--   * record_referral_sale() is the only way a commission is created. Billing
--     (Phase 3) calls it in the same transaction that captures a payment, keyed
--     by the payment id, so a retried webhook can't pay twice. It is not callable
--     by signed-in users.
--   * A commission waits for the refund window (hold_days), then counts towards
--     the affiliate's available balance. A refund reverses an unpaid commission,
--     or books a negative adjustment against the next payout if it was paid.
--   * The affiliate asks for a payout of the whole available balance once it
--     reaches the minimum. An admin approves or rejects it, sends the money
--     outside the app (UPI), and marks it paid with the bank reference. The app
--     never moves money itself.
--   * All tables are RPC-only for clients (no table privileges).
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

-- Single-row settings.
create table if not exists public.referral_settings (
  id                 boolean primary key default true check (id),
  commission_pct     int not null default 20 check (commission_pct between 0 and 90),
  hold_days          int not null default 14 check (hold_days between 0 and 120),
  attribution_days   int not null default 30 check (attribution_days between 1 and 365),
  min_payout_paise   int not null default 50000 check (min_payout_paise between 100 and 100000000),
  updated_at         timestamptz not null default now(),
  updated_by         uuid references public.profiles(id) on delete set null
);
insert into public.referral_settings (id) values (true) on conflict (id) do nothing;
create index if not exists referral_settings_updated_by_idx on public.referral_settings (updated_by);

create table if not exists public.referral_codes (
  code            text primary key check (code ~ '^[A-Z2-9]{6,12}$'),
  affiliate_id    uuid not null unique references public.profiles(id) on delete cascade,
  commission_pct  int check (commission_pct between 0 and 90),   -- null = settings default
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

create table if not exists public.referral_attributions (
  user_id       uuid primary key references public.profiles(id) on delete cascade,
  affiliate_id  uuid not null references public.profiles(id) on delete cascade,
  code          text not null references public.referral_codes(code) on delete cascade,
  created_at    timestamptz not null default now(),
  check (user_id <> affiliate_id)
);
create index if not exists referral_attributions_affiliate_idx on public.referral_attributions (affiliate_id, created_at desc);
create index if not exists referral_attributions_code_idx on public.referral_attributions (code);

create table if not exists public.payouts (
  id             uuid primary key default gen_random_uuid(),
  affiliate_id   uuid not null references public.profiles(id) on delete cascade,
  amount_paise   int not null check (amount_paise > 0),
  upi_id         text not null,                  -- snapshot at request time
  status         text not null default 'requested' check (status in ('requested', 'approved', 'paid', 'rejected')),
  requested_at   timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     uuid references public.profiles(id) on delete set null,
  paid_at        timestamptz,
  reference      text check (reference is null or char_length(reference) between 4 and 64),
  note           text check (note is null or char_length(note) <= 500),
  check ((status = 'paid') = (paid_at is not null and reference is not null))
);
create index if not exists payouts_affiliate_idx on public.payouts (affiliate_id, requested_at desc);
create index if not exists payouts_status_idx on public.payouts (status, requested_at);
create index if not exists payouts_decided_by_idx on public.payouts (decided_by);
-- One open request per affiliate.
create unique index if not exists payouts_one_open_idx on public.payouts (affiliate_id) where status in ('requested', 'approved');

create table if not exists public.commissions (
  id                uuid primary key default gen_random_uuid(),
  affiliate_id      uuid not null references public.profiles(id) on delete cascade,
  referred_user_id  uuid references public.profiles(id) on delete set null,
  source_id         text not null check (char_length(source_id) between 1 and 120),  -- payment id; idempotency key
  kind              text not null default 'sale' check (kind in ('sale', 'clawback')),
  course_id         uuid references public.courses(id) on delete set null,
  sale_paise        int not null check (sale_paise >= 0),         -- net of GST
  commission_pct    int not null check (commission_pct between 0 and 90),
  amount_paise      int not null,                                -- negative for a clawback
  status            text not null default 'pending' check (status in ('pending', 'reversed', 'paid')),
  available_at      timestamptz not null,
  payout_id         uuid references public.payouts(id) on delete set null,
  reversed_at       timestamptz,
  reason            text check (reason is null or char_length(reason) <= 500),
  created_at        timestamptz not null default now(),
  unique (source_id, kind),
  check ((kind = 'sale') = (amount_paise >= 0)),
  check ((status = 'reversed') = (reversed_at is not null))
);
create index if not exists commissions_affiliate_idx on public.commissions (affiliate_id, created_at desc);
create index if not exists commissions_payout_idx on public.commissions (payout_id);
create index if not exists commissions_referred_idx on public.commissions (referred_user_id);
create index if not exists commissions_course_idx on public.commissions (course_id);

create table if not exists public.affiliate_payout_accounts (
  affiliate_id  uuid primary key references public.profiles(id) on delete cascade,
  upi_id        text not null check (upi_id ~ '^[a-zA-Z0-9.\-_]{2,128}@[a-zA-Z][a-zA-Z0-9]{1,63}$'),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Internal helpers
-- ---------------------------------------------------------------------------

-- 8 characters without 0/O/1/I/L lookalikes.
create or replace function public.new_referral_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  _alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  _b bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  _idx int[] := array[0, 1, 2, 3, 4, 5, 7, 9];
  _s text := ''; _i int;
begin
  foreach _i in array _idx loop _s := _s || substr(_alpha, (get_byte(_b, _i) % 31) + 1, 1); end loop;
  return _s;
end$$;

-- Money an affiliate can ask for now: unpaid, unreversed rows past their hold date, not in an open payout.
create or replace function public.affiliate_available_paise(_affiliate_id uuid)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_paise), 0)::int from public.commissions
   where affiliate_id = _affiliate_id and status = 'pending' and payout_id is null and available_at <= now();
$$;

-- ---------------------------------------------------------------------------
-- 3. Attribution and sales (called by the app / billing)
-- ---------------------------------------------------------------------------

-- Signed-in user claims the code they arrived with. Returns true only when a new attribution was made.
create or replace function public.claim_referral(_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid(); _c public.referral_codes; _s public.referral_settings; _joined timestamptz;
  _norm text := upper(btrim(coalesce(_code, '')));
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if _norm !~ '^[A-Z2-9]{6,12}$' then return false; end if;
  select * into _c from public.referral_codes where code = _norm and is_active;
  if _c.code is null or _c.affiliate_id = _uid then return false; end if;
  if exists (select 1 from public.referral_attributions where user_id = _uid) then return false; end if;
  select * into _s from public.referral_settings where id;
  select created_at into _joined from public.profiles where id = _uid;
  -- Only new accounts: someone who joined long ago can't be "referred" later.
  if _joined < now() - make_interval(days => _s.attribution_days) then return false; end if;
  insert into public.referral_attributions (user_id, affiliate_id, code) values (_uid, _c.affiliate_id, _c.code)
    on conflict (user_id) do nothing;
  if not found then return false; end if;
  perform public.write_audit('referral.attributed', 'profile', _uid::text, null,
    jsonb_build_object('code', _c.code), '{}'::jsonb);
  return true;
end$$;

-- Book the commission for a captured payment. Idempotent on _source_id. Returns the commission id or null.
-- Service role / billing only. _net_paise is the amount excluding GST.
create or replace function public.record_referral_sale(
  _source_id text, _buyer_id uuid, _course_id uuid, _net_paise int, _captured_at timestamptz default now())
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  _a public.referral_attributions; _c public.referral_codes; _s public.referral_settings;
  _pct int; _id uuid;
begin
  if _source_id is null or char_length(_source_id) not between 1 and 120 then
    raise exception 'source id required' using errcode = '22023';
  end if;
  if _net_paise is null or _net_paise < 0 then raise exception 'amount must be zero or more' using errcode = '22023'; end if;
  select id into _id from public.commissions where source_id = _source_id and kind = 'sale';
  if _id is not null then return _id; end if;
  select * into _a from public.referral_attributions where user_id = _buyer_id;
  if _a.user_id is null or _net_paise = 0 then return null; end if;
  select * into _c from public.referral_codes where code = _a.code;
  if _c.code is null or not _c.is_active then return null; end if;
  if exists (select 1 from public.profiles where id = _a.affiliate_id and is_suspended)
     or not public.has_role('affiliate', _a.affiliate_id) then
    return null;
  end if;
  select * into _s from public.referral_settings where id;
  _pct := coalesce(_c.commission_pct, _s.commission_pct);
  insert into public.commissions (affiliate_id, referred_user_id, source_id, kind, course_id, sale_paise, commission_pct,
                                  amount_paise, available_at)
    values (_a.affiliate_id, _buyer_id, _source_id, 'sale', _course_id, _net_paise, _pct,
            floor(_net_paise * _pct / 100.0)::int, coalesce(_captured_at, now()) + make_interval(days => _s.hold_days))
  on conflict (source_id, kind) do nothing
  returning id into _id;
  if _id is null then
    select id into _id from public.commissions where source_id = _source_id and kind = 'sale';
  end if;
  return _id;
end$$;

-- A refund of the payment behind _source_id. Unpaid → reversed. Already paid → negative clawback row.
-- Idempotent. Returns 'reversed', 'clawback', or 'none'.
create or replace function public.reverse_referral_sale(_source_id text, _reason text default 'refund')
returns text language plpgsql security definer set search_path = '' as $$
declare _c public.commissions;
begin
  select * into _c from public.commissions where source_id = _source_id and kind = 'sale' for update;
  if _c.id is null then return 'none'; end if;
  if _c.status = 'reversed' then return 'reversed'; end if;
  if exists (select 1 from public.commissions where source_id = _source_id and kind = 'clawback') then return 'clawback'; end if;
  if _c.amount_paise = 0 or (_c.status = 'pending' and (_c.payout_id is null
      or exists (select 1 from public.payouts p where p.id = _c.payout_id and p.status in ('requested', 'approved')))) then
    -- If it sits in an open payout request, that request shrinks by the same amount, or closes if nothing is left.
    if _c.payout_id is not null and _c.status = 'pending' then
      if (select amount_paise from public.payouts where id = _c.payout_id) - _c.amount_paise > 0 then
        update public.payouts set amount_paise = amount_paise - _c.amount_paise where id = _c.payout_id;
      else
        update public.commissions set payout_id = null where payout_id = _c.payout_id and id <> _c.id;
        update public.payouts set status = 'rejected', decided_at = now(),
               note = 'Closed: the sales in it were refunded' where id = _c.payout_id;
      end if;
    end if;
    update public.commissions set status = 'reversed', reversed_at = now(),
           payout_id = case when status = 'paid' then payout_id end,
           reason = left(coalesce(_reason, 'refund'), 500) where id = _c.id;
    return 'reversed';
  end if;
  insert into public.commissions (affiliate_id, referred_user_id, source_id, kind, course_id, sale_paise, commission_pct,
                                  amount_paise, available_at, reason)
    values (_c.affiliate_id, _c.referred_user_id, _source_id, 'clawback', _c.course_id, _c.sale_paise, _c.commission_pct,
            -_c.amount_paise, now(), left(coalesce(_reason, 'refund'), 500))
  on conflict (source_id, kind) do nothing;
  return 'clawback';
end$$;

-- ---------------------------------------------------------------------------
-- 4. Affiliate RPCs
-- ---------------------------------------------------------------------------

create or replace function public.affiliate_require()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if not public.has_role('affiliate', _uid) then raise exception 'forbidden' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles where id = _uid and is_suspended) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return _uid;
end$$;

-- The caller's portal summary. Creates their code on first call.
create or replace function public.affiliate_summary()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := public.affiliate_require(); _c public.referral_codes; _s public.referral_settings;
  _try int := 0; _open public.payouts; _upi text;
begin
  select * into _c from public.referral_codes where affiliate_id = _uid;
  while _c.code is null loop
    _try := _try + 1;
    begin
      insert into public.referral_codes (code, affiliate_id) values (public.new_referral_code(), _uid)
        on conflict (affiliate_id) do nothing;
    exception when unique_violation then
      if _try >= 5 then raise; end if;
    end;
    select * into _c from public.referral_codes where affiliate_id = _uid;
  end loop;
  select * into _s from public.referral_settings where id;
  select * into _open from public.payouts where affiliate_id = _uid and status in ('requested', 'approved');
  select upi_id into _upi from public.affiliate_payout_accounts where affiliate_id = _uid;
  return jsonb_build_object(
    'code', _c.code, 'is_active', _c.is_active,
    'commission_pct', coalesce(_c.commission_pct, _s.commission_pct),
    'hold_days', _s.hold_days, 'attribution_days', _s.attribution_days, 'min_payout_paise', _s.min_payout_paise,
    'signups', (select count(*) from public.referral_attributions where affiliate_id = _uid),
    'sales', (select count(*) from public.commissions where affiliate_id = _uid and kind = 'sale' and status <> 'reversed'),
    'on_hold_paise', (select coalesce(sum(amount_paise), 0) from public.commissions
                       where affiliate_id = _uid and status = 'pending' and payout_id is null and available_at > now()),
    'available_paise', public.affiliate_available_paise(_uid),
    'paid_paise', (select coalesce(sum(amount_paise), 0) from public.payouts where affiliate_id = _uid and status = 'paid'),
    'upi_id', _upi,
    'open_payout', case when _open.id is null then null
                        else jsonb_build_object('id', _open.id, 'amount_paise', _open.amount_paise, 'status', _open.status,
                                                'requested_at', _open.requested_at) end);
end$$;

create or replace function public.my_commissions(_limit int default 100)
returns table (id uuid, kind text, course_title text, sale_paise int, commission_pct int, amount_paise int,
               status text, available_at timestamptz, created_at timestamptz, in_payout boolean)
language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := public.affiliate_require();
begin
  -- No buyer names or emails: affiliates see sales, not who bought.
  return query
    select c.id, c.kind, co.title, c.sale_paise, c.commission_pct, c.amount_paise, c.status, c.available_at, c.created_at,
           c.payout_id is not null
      from public.commissions c left join public.courses co on co.id = c.course_id
     where c.affiliate_id = _uid
     order by c.created_at desc
     limit least(greatest(coalesce(_limit, 100), 1), 500);
end$$;

create or replace function public.my_payouts()
returns table (id uuid, amount_paise int, upi_id text, status text, requested_at timestamptz, decided_at timestamptz,
               paid_at timestamptz, reference text, note text)
language plpgsql stable security definer set search_path = '' as $$
declare _uid uuid := public.affiliate_require();
begin
  return query
    select p.id, p.amount_paise, p.upi_id, p.status, p.requested_at, p.decided_at, p.paid_at, p.reference, p.note
      from public.payouts p where p.affiliate_id = _uid order by p.requested_at desc;
end$$;

create or replace function public.set_payout_upi(_upi_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.affiliate_require(); _norm text := btrim(coalesce(_upi_id, '')); _before text;
begin
  if _norm !~ '^[a-zA-Z0-9.\-_]{2,128}@[a-zA-Z][a-zA-Z0-9]{1,63}$' then
    raise exception 'enter a UPI ID like name@bank' using errcode = '22023';
  end if;
  -- Changing where money goes while a payout is open is refused: it could redirect money already approved.
  if exists (select 1 from public.payouts where affiliate_id = _uid and status in ('requested', 'approved')) then
    raise exception 'you have a payout in progress; change your UPI ID after it is paid or rejected' using errcode = '22023';
  end if;
  select upi_id into _before from public.affiliate_payout_accounts where affiliate_id = _uid;
  insert into public.affiliate_payout_accounts (affiliate_id, upi_id) values (_uid, _norm)
    on conflict (affiliate_id) do update set upi_id = excluded.upi_id, updated_at = now();
  perform public.write_audit('affiliate.upi_changed', 'profile', _uid::text,
    case when _before is null then null else jsonb_build_object('upi_id', _before) end, jsonb_build_object('upi_id', _norm), '{}'::jsonb);
end$$;

-- Ask for the whole available balance. Returns the payout id.
create or replace function public.request_payout()
returns uuid language plpgsql security definer set search_path = '' as $$
declare _uid uuid := public.affiliate_require(); _upi text; _amt int; _min int; _id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('payout:' || _uid::text, 0));
  if exists (select 1 from public.payouts where affiliate_id = _uid and status in ('requested', 'approved')) then
    raise exception 'you already have a payout in progress' using errcode = '22023';
  end if;
  select upi_id into _upi from public.affiliate_payout_accounts where affiliate_id = _uid;
  if _upi is null then raise exception 'add your UPI ID first' using errcode = '22023'; end if;
  select min_payout_paise into _min from public.referral_settings where id;
  _amt := public.affiliate_available_paise(_uid);
  if _amt < _min then
    raise exception 'the minimum payout is Rs %', round(_min / 100.0, 2) using errcode = '22023';
  end if;
  insert into public.payouts (affiliate_id, amount_paise, upi_id) values (_uid, _amt, _upi) returning id into _id;
  update public.commissions set payout_id = _id
   where affiliate_id = _uid and status = 'pending' and payout_id is null and available_at <= now();
  perform public.write_audit('payout.requested', 'payout', _id::text, null,
    jsonb_build_object('amount_paise', _amt, 'upi_id', _upi), '{}'::jsonb);
  return _id;
end$$;

-- ---------------------------------------------------------------------------
-- 5. Admin RPCs
-- ---------------------------------------------------------------------------

create or replace function public.admin_require()
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  return auth.uid();
end$$;

create or replace function public.admin_referral_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _s public.referral_settings;
begin
  perform public.admin_require();
  select * into _s from public.referral_settings where id;
  return to_jsonb(_s) - 'id' - 'updated_by';
end$$;

create or replace function public.admin_save_referral_settings(
  _commission_pct int, _hold_days int, _attribution_days int, _min_payout_paise int)
returns void language plpgsql security definer set search_path = '' as $$
declare _before jsonb;
begin
  perform public.admin_require();
  select to_jsonb(s) - 'id' - 'updated_at' - 'updated_by' into _before from public.referral_settings s where id;
  begin
    update public.referral_settings set commission_pct = _commission_pct, hold_days = _hold_days,
           attribution_days = _attribution_days, min_payout_paise = _min_payout_paise,
           updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or not_null_violation then
    raise exception 'one of the values is out of range' using errcode = '22023';
  end;
  perform public.write_audit('referral.settings_saved', 'referral_settings', 'global', _before,
    jsonb_build_object('commission_pct', _commission_pct, 'hold_days', _hold_days,
                       'attribution_days', _attribution_days, 'min_payout_paise', _min_payout_paise), '{}'::jsonb);
end$$;

create or replace function public.admin_affiliates()
returns table (affiliate_id uuid, full_name text, email text, code text, is_active boolean, commission_pct int,
               signups bigint, sales bigint, available_paise int, paid_paise bigint, upi_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return query
    select p.id, p.full_name, p.email::text, rc.code, coalesce(rc.is_active, true), rc.commission_pct,
           (select count(*) from public.referral_attributions ra where ra.affiliate_id = p.id),
           (select count(*) from public.commissions c where c.affiliate_id = p.id and c.kind = 'sale' and c.status <> 'reversed'),
           public.affiliate_available_paise(p.id),
           (select coalesce(sum(po.amount_paise), 0) from public.payouts po where po.affiliate_id = p.id and po.status = 'paid'),
           pa.upi_id
      from public.user_roles ur
      join public.profiles p on p.id = ur.user_id
      left join public.referral_codes rc on rc.affiliate_id = p.id
      left join public.affiliate_payout_accounts pa on pa.affiliate_id = p.id
     where ur.role = 'affiliate'
     order by p.full_name nulls last, p.email;
end$$;

-- Turn a code on/off or give one affiliate their own rate (null = default).
create or replace function public.admin_update_referral_code(_affiliate_id uuid, _is_active boolean, _commission_pct int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare _before jsonb;
begin
  perform public.admin_require();
  if _commission_pct is not null and _commission_pct not between 0 and 90 then
    raise exception 'commission must be between 0 and 90 percent' using errcode = '22023';
  end if;
  select to_jsonb(rc) into _before from public.referral_codes rc where affiliate_id = _affiliate_id;
  if _before is null then raise exception 'this affiliate has no code yet' using errcode = 'P0002'; end if;
  update public.referral_codes set is_active = coalesce(_is_active, is_active), commission_pct = _commission_pct
   where affiliate_id = _affiliate_id;
  perform public.write_audit('referral.code_updated', 'profile', _affiliate_id::text, _before,
    jsonb_build_object('is_active', _is_active, 'commission_pct', _commission_pct), '{}'::jsonb);
end$$;

create or replace function public.admin_payouts(_status text default null)
returns table (id uuid, affiliate_id uuid, full_name text, email text, amount_paise int, upi_id text, status text,
               requested_at timestamptz, decided_at timestamptz, paid_at timestamptz, reference text, note text,
               commission_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return query
    select po.id, po.affiliate_id, p.full_name, p.email::text, po.amount_paise, po.upi_id, po.status,
           po.requested_at, po.decided_at, po.paid_at, po.reference, po.note,
           (select count(*) from public.commissions c where c.payout_id = po.id)
      from public.payouts po join public.profiles p on p.id = po.affiliate_id
     where _status is null or po.status = _status
     order by case po.status when 'requested' then 0 when 'approved' then 1 else 2 end, po.requested_at desc
     limit 500;
end$$;

-- approve: requested → approved. reject: requested/approved → rejected (commissions go back to the balance).
-- paid: approved → paid, needs the bank/UPI reference. Money is sent outside the app.
create or replace function public.admin_decide_payout(_payout_id uuid, _decision text, _reference text default null, _note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare _p public.payouts; _admin uuid := public.admin_require(); _ref text := nullif(btrim(coalesce(_reference, '')), '');
begin
  select * into _p from public.payouts where id = _payout_id for update;
  if _p.id is null then raise exception 'payout not found' using errcode = 'P0002'; end if;
  if _p.affiliate_id = _admin then raise exception 'another admin has to decide your own payout' using errcode = '42501'; end if;
  if _decision = 'approve' then
    if _p.status <> 'requested' then raise exception 'only a requested payout can be approved' using errcode = '22023'; end if;
    update public.payouts set status = 'approved', decided_at = now(), decided_by = _admin, note = left(_note, 500) where id = _p.id;
  elsif _decision = 'reject' then
    if _p.status not in ('requested', 'approved') then raise exception 'this payout is already closed' using errcode = '22023'; end if;
    if nullif(btrim(coalesce(_note, '')), '') is null then raise exception 'give a reason for rejecting' using errcode = '22023'; end if;
    update public.commissions set payout_id = null where payout_id = _p.id;
    update public.payouts set status = 'rejected', decided_at = now(), decided_by = _admin, note = left(_note, 500) where id = _p.id;
  elsif _decision = 'paid' then
    if _p.status <> 'approved' then raise exception 'approve the payout before marking it paid' using errcode = '22023'; end if;
    if _ref is null or char_length(_ref) not between 4 and 64 then
      raise exception 'enter the UPI or bank reference (4 to 64 characters)' using errcode = '22023';
    end if;
    update public.commissions set status = 'paid' where payout_id = _p.id and status = 'pending';
    update public.payouts set status = 'paid', paid_at = now(), reference = _ref, decided_by = _admin,
           note = coalesce(left(_note, 500), note) where id = _p.id;
  else
    raise exception 'unknown decision' using errcode = '22023';
  end if;
  perform public.write_audit('payout.' || case _decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'paid' end,
    'payout', _p.id::text, jsonb_build_object('status', _p.status),
    jsonb_build_object('amount_paise', _p.amount_paise, 'reference', _ref, 'note', _note), '{}'::jsonb);
end$$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
revoke all on public.referral_settings, public.referral_codes, public.referral_attributions, public.payouts,
              public.commissions, public.affiliate_payout_accounts from anon, authenticated;

revoke execute on function
  public.new_referral_code(), public.affiliate_available_paise(uuid),
  public.claim_referral(text), public.record_referral_sale(text, uuid, uuid, int, timestamptz),
  public.reverse_referral_sale(text, text), public.affiliate_require(), public.affiliate_summary(),
  public.my_commissions(int), public.my_payouts(), public.set_payout_upi(text), public.request_payout(),
  public.admin_require(), public.admin_referral_settings(), public.admin_save_referral_settings(int, int, int, int),
  public.admin_affiliates(), public.admin_update_referral_code(uuid, boolean, int), public.admin_payouts(text),
  public.admin_decide_payout(uuid, text, text, text)
  from public, anon, authenticated;

grant execute on function
  public.claim_referral(text), public.affiliate_summary(), public.my_commissions(int), public.my_payouts(),
  public.set_payout_upi(text), public.request_payout(),
  public.admin_referral_settings(), public.admin_save_referral_settings(int, int, int, int), public.admin_affiliates(),
  public.admin_update_referral_code(uuid, boolean, int), public.admin_payouts(text), public.admin_decide_payout(uuid, text, text, text)
  to authenticated;

-- Billing (Phase 3) books and reverses commissions server-side.
grant execute on function public.record_referral_sale(text, uuid, uuid, int, timestamptz),
                          public.reverse_referral_sale(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. RLS (no policies: RPC access only)
-- ---------------------------------------------------------------------------
alter table public.referral_settings         enable row level security;
alter table public.referral_codes            enable row level security;
alter table public.referral_attributions     enable row level security;
alter table public.payouts                   enable row level security;
alter table public.commissions               enable row level security;
alter table public.affiliate_payout_accounts enable row level security;

commit;
