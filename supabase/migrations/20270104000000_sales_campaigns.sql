-- =============================================================================
-- Occasion campaigns (docs/automation/campaigns.md): a small discount on course fees around an occasion, owned end to
-- end by one agent, with the numbers to learn from.
--
-- * public.campaign_occasions   the calendar: an occasion, its dates and its discount. The rows are data the
--                               superadmin keeps on Admin > Campaigns; none ship with this migration.
-- * public.campaigns            one campaign per occasion: proposed by the agent, then approved, ended, stopped or
--                               rejected. The discount is 5 to 10 percent and the window at most 7 days: the table
--                               refuses anything else, whoever writes it.
-- * A campaign's discount is an ordinary coupon (public.coupons) with the campaign's dates, created only when the
--   superadmin approves the launch. Checkout, GST and invoices work as they do for any coupon.
-- * public.campaign_events      counts, not people: one row per visitor key, day and kind (saw the offer, opened
--                               checkout with it). The key is a one-way hash that changes every day.
-- * Campaign manager (campaign-manager), Marketing:
--     campaign.plan      (scanner, hourly) an occasion at most 14 days away with no campaign yet becomes a proposed
--                        campaign; the agent writes the banner line and the announcement
--     campaign.launch    (outward) the superadmin approves: the coupon is created and the offer shows in its window
--     campaign.announce  (outward) the superadmin approves: one email to each subscriber who asked for offers
--     campaign.review    after the last day: the numbers, set against the days before and earlier campaigns, as a
--                        report for the superadmin and a note in the marketing memory for the next plan
-- * Newsletter sign-up can also ask for offer emails (notify.subscribers.offers_ok, off unless the person ticks it).
--
-- The agent is built and switched off: nothing starts without the owner's yes. Idempotent: safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- The agent
-- ---------------------------------------------------------------------------
insert into ops.agents (key, name, squad, job, built, enabled, position, department, route, persona, duty) values
  ('campaign-manager', 'Campaign manager', 'marketing',
   'Runs each occasion campaign: proposes it from the calendar, writes the offer, closes it on its last day and reports what it sold. Every discount waits for your approval.',
   true, false, 60, 'marketing', 'hub-json', 'Esha', 'daily')
on conflict (key) do update
  set name = excluded.name, squad = excluded.squad, job = excluded.job, built = true, position = excluded.position,
      department = excluded.department, persona = excluded.persona, duty = excluded.duty;

-- Its persona's name and how often it works, as packages/shared/src/personas.ts has them (a test compares the two).
update ops.agents a
   set persona = v.persona, duty = v.duty
  from (values
  ('campaign-manager', 'Esha', 'daily')
  ) v (key, persona, duty)
 where a.key = v.key and (a.persona is distinct from v.persona or a.duty is distinct from v.duty);

insert into ops.llm_jobs (tag, team) values ('campaign-plan', 'marketing') on conflict (tag) do nothing;

-- ---------------------------------------------------------------------------
-- Calendar, campaigns, counts
-- ---------------------------------------------------------------------------
create table if not exists public.campaign_occasions (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 3 and 60 and name !~ '[<>]'),
  -- First and last day of the offer, as dates in India (IST).
  starts_on  date not null,
  ends_on    date not null,
  percent    smallint not null check (percent between 5 and 10),
  note       text check (char_length(note) <= 300),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint campaign_occasions_window check (ends_on >= starts_on and ends_on <= starts_on + 6),
  constraint campaign_occasions_key unique (name, starts_on)
);
create index if not exists campaign_occasions_starts_idx on public.campaign_occasions (starts_on) where is_active;

create table if not exists public.campaigns (
  id          uuid primary key default gen_random_uuid(),
  occasion_id uuid references public.campaign_occasions (id) on delete set null,
  name        text not null check (char_length(name) between 3 and 80 and name !~ '[<>]'),
  -- The coupon code people type. The coupon itself exists only once the launch is approved.
  code        text not null unique check (code ~ '^[A-Z0-9]{5,20}$'),
  percent     smallint not null check (percent between 5 and 10),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  -- The line the site shows while the campaign is on.
  banner      text not null check (char_length(banner) between 10 and 160 and banner !~ '[<>]'),
  status      text not null default 'proposed' check (status in ('proposed', 'approved', 'ended', 'stopped', 'rejected')),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  closed_at   timestamptz,
  -- The numbers as they stood when the campaign closed (ops.campaign_stats).
  result      jsonb check (result is null or jsonb_typeof(result) = 'object'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint campaigns_window check (ends_at > starts_at and ends_at <= starts_at + interval '7 days'),
  -- Never two offers at once, waiting or running.
  constraint campaigns_no_overlap exclude using gist (tstzrange(starts_at, ends_at) with &&)
    where (status in ('proposed', 'approved'))
);
create index if not exists campaigns_status_idx on public.campaigns (status, ends_at);
create index if not exists campaigns_occasion_idx on public.campaigns (occasion_id);
create index if not exists campaigns_approved_by_idx on public.campaigns (approved_by);

create table if not exists public.campaign_events (
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  kind        text not null check (kind in ('view', 'checkout')),
  -- A one-way hash made by the website from the visitor's address, browser and the day. Never an id, name or address.
  visitor     text not null check (visitor ~ '^[0-9a-f]{32}$'),
  day         date not null,
  course_id   uuid references public.courses (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (campaign_id, kind, visitor, day)
);
create index if not exists campaign_events_day_idx on public.campaign_events (campaign_id, day);
create index if not exists campaign_events_course_idx on public.campaign_events (course_id);

alter table public.campaign_occasions enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_events enable row level security;
revoke all on public.campaign_occasions, public.campaigns, public.campaign_events from public, anon, authenticated;

-- Offer emails go only to newsletter subscribers who asked for them.
alter table notify.subscribers add column if not exists offers_ok boolean not null default false;

-- ---------------------------------------------------------------------------
-- The site: the offer that is on now, and counting who saw it
-- ---------------------------------------------------------------------------
-- The campaign that is on right now, if any: approved, inside its window, and its coupon still active.
create or replace function public.active_campaign()
returns table (id uuid, name text, code text, percent integer, banner text, ends_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name, c.code, c.percent::integer, c.banner, c.ends_at
    from public.campaigns c
    join public.coupons cp on cp.code = c.code
   where c.status = 'approved' and now() >= c.starts_at and now() < c.ends_at
     and cp.is_active and cp.kind = 'percent' and cp.value = c.percent
   order by c.starts_at
   limit 1;
$$;

-- One count per visitor key, day and kind, only while the campaign is on, at most 20,000 a day. Called by the
-- website's server with the service key; browsers cannot call it.
create or replace function public.campaign_track(_campaign uuid, _kind text, _visitor text, _course uuid default null)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  _day date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if _kind is null or _kind not in ('view', 'checkout') or coalesce(_visitor, '') !~ '^[0-9a-f]{32}$' then
    return false;
  end if;
  if not exists (select 1 from public.active_campaign() a where a.id = _campaign) then
    return false;
  end if;
  if (select count(*) from public.campaign_events e where e.campaign_id = _campaign and e.day = _day) >= 20000 then
    return false;
  end if;
  insert into public.campaign_events (campaign_id, kind, visitor, day, course_id)
  values (_campaign, _kind, _visitor, _day, (select c.id from public.courses c where c.id = _course))
  on conflict do nothing;
  return true;
end$$;

-- ---------------------------------------------------------------------------
-- Numbers
-- ---------------------------------------------------------------------------
/* A campaign's numbers:
     views, checkouts   visitor-days that saw the offer / opened checkout with the code
     orders             orders placed with the code (any state); paid, refunded: by their state now
     revenue_paise      fees before GST of the paid orders with the code; discount_paise: what the code took off them
     all_paid, all_revenue_paise        every paid order in the window, with or without the code
     before_paid, before_revenue_paise  every paid order in the window of the same length just before it
     by_course, by_day */
create or replace function ops.campaign_stats(_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  _c public.campaigns;
  _len interval;
begin
  select * into _c from public.campaigns where id = _id;
  if _c.id is null then
    return null;
  end if;
  _len := _c.ends_at - _c.starts_at;
  return jsonb_build_object(
    'views', (select count(*) from public.campaign_events e where e.campaign_id = _id and e.kind = 'view'),
    'checkouts', (select count(*) from public.campaign_events e where e.campaign_id = _id and e.kind = 'checkout'),
    'orders', (select count(*) from public.orders o where o.coupon_code = _c.code),
    'paid', (select count(*) from public.orders o where o.coupon_code = _c.code and o.status = 'paid'),
    'refunded', (select count(*) from public.orders o where o.coupon_code = _c.code and o.status = 'refunded'),
    'revenue_paise', (select coalesce(sum(o.taxable_paise), 0) from public.orders o where o.coupon_code = _c.code and o.status = 'paid'),
    'discount_paise', (select coalesce(sum(o.discount_paise), 0) from public.orders o where o.coupon_code = _c.code and o.status = 'paid'),
    'all_paid', (select count(*) from public.orders o where o.status = 'paid' and o.paid_at >= _c.starts_at and o.paid_at < _c.ends_at),
    'all_revenue_paise', (select coalesce(sum(o.taxable_paise), 0) from public.orders o
                           where o.status = 'paid' and o.paid_at >= _c.starts_at and o.paid_at < _c.ends_at),
    'before_paid', (select count(*) from public.orders o
                     where o.status = 'paid' and o.paid_at >= _c.starts_at - _len and o.paid_at < _c.starts_at),
    'before_revenue_paise', (select coalesce(sum(o.taxable_paise), 0) from public.orders o
                              where o.status = 'paid' and o.paid_at >= _c.starts_at - _len and o.paid_at < _c.starts_at),
    'by_course', coalesce((
      select jsonb_agg(jsonb_build_object('title', x.course_title, 'paid', x.n, 'revenue_paise', x.r) order by x.r desc, x.course_title)
        from (select o.course_title, count(*) as n, sum(o.taxable_paise) as r from public.orders o
               where o.coupon_code = _c.code and o.status = 'paid'
               group by o.course_title order by sum(o.taxable_paise) desc limit 10) x), '[]'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object(
               'day', d.day,
               'views', (select count(*) from public.campaign_events e where e.campaign_id = _id and e.kind = 'view' and e.day = d.day),
               'checkouts', (select count(*) from public.campaign_events e where e.campaign_id = _id and e.kind = 'checkout' and e.day = d.day),
               'paid', (select count(*) from public.orders o where o.coupon_code = _c.code and o.status = 'paid'
                          and (o.paid_at at time zone 'Asia/Kolkata')::date = d.day)) order by d.day)
        from (select g::date as day
                from generate_series((_c.starts_at at time zone 'Asia/Kolkata')::date,
                                     ((_c.ends_at - interval '1 second') at time zone 'Asia/Kolkata')::date, interval '1 day') g) d),
      '[]'::jsonb));
end$$;

-- What the agent needs to know about one campaign: its terms, the courses on sale, the brand, who asked for offers.
create or replace function ops.campaign_facts(_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'name', c.name, 'code', c.code, 'percent', c.percent, 'banner', c.banner,
    'starts_at', c.starts_at, 'ends_at', c.ends_at,
    'starts_on', to_char(c.starts_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD'),
    'ends_on', to_char((c.ends_at - interval '1 second') at time zone 'Asia/Kolkata', 'YYYY-MM-DD'),
    'note', (select left(o.note, 300) from public.campaign_occasions o where o.id = c.occasion_id),
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('title', left(k.title, 160), 'slug', k.slug, 'price_paise', k.price_paise,
                                          'cohort_price_paise', k.cohort_price_paise) order by k.price_paise desc, k.title)
        from (select * from public.courses k where k.status = 'published' and k.price_paise > 0
               order by k.price_paise desc, k.title limit 20) k), '[]'::jsonb),
    'subscribers', (select count(*) from notify.subscribers s
                     where s.confirmed_at is not null and s.unsubscribed_at is null and s.offers_ok),
    'brand', (select jsonb_build_object('academy_name', b.academy_name, 'voice', b.voice, 'website_url', b.website_url,
                                        'banned_words', to_jsonb(b.banned_words))
                from content.brand_profile b))
    from public.campaigns c where c.id = _id;
$$;

-- The last five campaigns that ran before this one, with their numbers, for comparison.
create or replace function ops.campaign_past(_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', p.name, 'percent', p.percent,
           'days', greatest(1, round(extract(epoch from (coalesce(p.closed_at, p.ends_at) - p.starts_at)) / 86400)::integer),
           'ended_on', to_char(coalesce(p.closed_at, p.ends_at) at time zone 'Asia/Kolkata', 'YYYY-MM-DD'),
           'views', coalesce((p.result ->> 'views')::bigint, 0), 'checkouts', coalesce((p.result ->> 'checkouts')::bigint, 0),
           'paid', coalesce((p.result ->> 'paid')::bigint, 0), 'revenue_paise', coalesce((p.result ->> 'revenue_paise')::bigint, 0),
           'before_paid', coalesce((p.result ->> 'before_paid')::bigint, 0)) order by p.starts_at desc), '[]'::jsonb)
    from (select * from public.campaigns p
           where p.id <> _id and p.status in ('ended', 'stopped') and p.approved_at is not null
           order by p.starts_at desc limit 5) p;
$$;

-- ---------------------------------------------------------------------------
-- The scanner: tidy, close, review, propose
-- ---------------------------------------------------------------------------
create or replace function ops.scan_campaigns()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  _today date := (now() at time zone 'Asia/Kolkata')::date;
  _c public.campaigns;
  _o public.campaign_occasions;
  _starts timestamptz;
  _ends timestamptz;
  _base text;
  _code text;
  _i integer := 0;
  _id uuid;
  _n integer := 0;
begin
  -- A proposal whose dates passed, or whose launch you rejected, is closed as rejected. Its occasion is not proposed again.
  update public.campaigns c
     set status = 'rejected', closed_at = now(), updated_at = now()
   where c.status = 'proposed'
     and (c.ends_at <= now()
          or (exists (select 1 from ops.tasks t where t.type = 'campaign.launch' and t.state = 'rejected'
                         and t.input ->> 'campaign_id' = c.id::text)
              and not exists (select 1 from ops.tasks t where t.type in ('campaign.launch', 'campaign.plan')
                                 and t.state in ('awaiting_owner', 'queued', 'running')
                                 and t.input ->> 'campaign_id' = c.id::text)));

  -- A campaign past its last day is closed with its numbers. (Its coupon stopped working at the same moment.)
  for _c in select * from public.campaigns c where c.status = 'approved' and c.ends_at <= now() for update loop
    update public.campaigns
       set status = 'ended', closed_at = now(), result = ops.campaign_stats(_c.id), updated_at = now()
     where id = _c.id;
  end loop;

  -- Each closed campaign gets one review.
  for _c in
    select * from public.campaigns c
     where c.status in ('ended', 'stopped') and c.approved_at is not null
       and not exists (select 1 from ops.tasks t where t.idem_key = 'campaign-review:' || c.id)
     order by c.closed_at limit 5
  loop
    perform ops.task_create('campaign.review', jsonb_build_object(
      'campaign_id', _c.id, 'campaign', ops.campaign_facts(_c.id), 'status', _c.status,
      'stats', coalesce(_c.result, ops.campaign_stats(_c.id)), 'past', ops.campaign_past(_c.id)
    ), null, 'campaign-review:' || _c.id);
    _n := _n + 1;
  end loop;

  -- The next occasion on the calendar, at most 14 days away, with no campaign yet and no other offer in its window.
  select o.* into _o from public.campaign_occasions o
   where o.is_active and o.ends_on >= _today and o.starts_on <= _today + 14
     and not exists (select 1 from public.campaigns c where c.occasion_id = o.id)
   order by o.starts_on, o.name
   limit 1;
  if _o.id is null then
    return _n;
  end if;
  _starts := (_o.starts_on::timestamp) at time zone 'Asia/Kolkata';
  _ends := ((_o.ends_on + 1)::timestamp) at time zone 'Asia/Kolkata';
  if exists (select 1 from public.campaigns c where c.status in ('proposed', 'approved')
                and tstzrange(c.starts_at, c.ends_at) && tstzrange(_starts, _ends)) then
    return _n;
  end if;
  _base := left(regexp_replace(upper(_o.name), '[^A-Z0-9]', '', 'g'), 12);
  _base := case when char_length(_base) >= 3 then _base else 'OFFER' end || to_char(_o.starts_on, 'YY');
  _code := _base;
  while exists (select 1 from public.coupons cp where cp.code = _code)
     or exists (select 1 from public.campaigns c where c.code = _code) loop
    _i := _i + 1;
    if _i > 25 then
      return _n;
    end if;
    _code := _base || chr(64 + _i);
  end loop;
  insert into public.campaigns (occasion_id, name, code, percent, starts_at, ends_at, banner)
  values (_o.id, _o.name || ' offer', _code, _o.percent, _starts, _ends,
          format('%s offer: %s%% off every course until %s. Use code %s at checkout.',
                 _o.name, _o.percent, to_char(_o.ends_on, 'FMDD Mon'), _code))
  returning id into _id;
  perform ops.task_create('campaign.plan', jsonb_build_object(
    'campaign_id', _id, 'campaign', ops.campaign_facts(_id), 'past', ops.campaign_past(_id)
  ), null, 'campaign-plan:' || _id);
  return _n + 1;
end$$;

-- The agent's banner line is saved on the campaign while it still waits, if it names the code and the right discount.
create or replace function ops.done_campaign_plan(_task bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _banner text;
begin
  select * into _t from ops.tasks where id = _task;
  _banner := btrim(regexp_replace(coalesce(_t.output ->> 'banner', ''), '\s+', ' ', 'g'));
  if char_length(_banner) not between 10 and 160 or _banner ~ '[<>]'
     or coalesce(_t.input ->> 'campaign_id', '') !~ '^[0-9a-f-]{36}$' then
    return;
  end if;
  update public.campaigns c
     set banner = _banner, updated_at = now()
   where c.id = (_t.input ->> 'campaign_id')::uuid and c.status = 'proposed'
     and position(c.code in _banner) > 0
     and not exists (select 1 from regexp_matches(_banner, '(\d+(?:\.\d+)?)\s*(?:%|percent)', 'gi') m
                      where m[1]::numeric <> c.percent);
end$$;

-- ---------------------------------------------------------------------------
-- Approvals
-- ---------------------------------------------------------------------------
-- Approved launch: the coupon is created with the campaign's dates and the banner line is saved. The terms are read
-- from the campaign as it stands now, so a change made on Admin > Campaigns before approving counts.
create or replace function ops.effect_campaign_launch(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _c public.campaigns;
  _banner text;
begin
  select * into _t from ops.tasks where id = _task;
  if coalesce(_t.input ->> 'campaign_id', '') !~ '^[0-9a-f-]{36}$' then
    raise exception 'This draft names no campaign. Reject it.' using errcode = '22023';
  end if;
  select * into _c from public.campaigns where id = (_t.input ->> 'campaign_id')::uuid for update;
  if _c.id is null then
    raise exception 'That campaign no longer exists. Reject this draft.' using errcode = 'P0002';
  end if;
  if _c.status <> 'proposed' then
    raise exception 'This campaign was already decided. Reject this draft.' using errcode = '55000';
  end if;
  if _c.ends_at <= now() then
    raise exception 'The campaign''s dates have passed. Reject this draft.' using errcode = '55000';
  end if;
  if _c.percent not between 5 and 10 then
    raise exception 'A campaign discount is 5 to 10 percent.' using errcode = '22023';
  end if;
  _banner := btrim(regexp_replace(coalesce(nullif(btrim(_edited ->> 'draft'), ''), nullif(btrim(_t.input ->> 'draft'), ''), _c.banner),
                                  '\s+', ' ', 'g'));
  if char_length(_banner) not between 10 and 160 or _banner ~ '[<>]' then
    raise exception 'The banner line must be 10 to 160 characters, without < or >.' using errcode = '22023';
  end if;
  if position(_c.code in _banner) = 0 then
    raise exception 'The banner line must name the code %.', _c.code using errcode = '22023';
  end if;
  if exists (select 1 from regexp_matches(_banner, '(\d+(?:\.\d+)?)\s*(?:%|percent)', 'gi') m where m[1]::numeric <> _c.percent) then
    raise exception 'The banner line names a discount other than the campaign''s % percent.', _c.percent using errcode = '22023';
  end if;
  if exists (select 1 from public.coupons cp where cp.code = _c.code) then
    raise exception 'A coupon named % already exists. Reject this draft.', _c.code using errcode = '55000';
  end if;
  insert into public.coupons (code, kind, value, course_id, max_redemptions, valid_from, valid_until, is_active, note, created_by)
  values (_c.code, 'percent', _c.percent, null, null, _c.starts_at, _c.ends_at, true, left('Campaign: ' || _c.name, 200), auth.uid());
  perform public.write_audit('coupon.created', 'coupon', _c.code, null,
    (select to_jsonb(cp) from public.coupons cp where cp.code = _c.code), jsonb_build_object('campaign', _c.id));
  update public.campaigns
     set status = 'approved', banner = _banner, approved_by = auth.uid(), approved_at = now(), updated_at = now()
   where id = _c.id;
  return jsonb_build_object('campaign_id', _c.id, 'code', _c.code, 'percent', _c.percent, 'starts_at', _c.starts_at,
                            'ends_at', _c.ends_at, 'banner', _banner,
                            'edited', _banner is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

-- Approved announcement: one email to each confirmed subscriber who asked for offers (once per campaign, even if a
-- second draft is approved), at most 90 newsletter-type emails per IST day, and none later than 12 hours before the
-- campaign ends. Only after the launch was approved.
create or replace function ops.effect_campaign_announce(_task bigint, _edited jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  _t ops.tasks;
  _c public.campaigns;
  _body text;
  _subject text;
  _today date := (now() at time zone 'Asia/Kolkata')::date;
  _day integer := 0;
  _left integer;
  _at timestamptz;
  _n integer := 0;
  _late integer := 0;
  _s record;
begin
  select * into _t from ops.tasks where id = _task;
  if coalesce(_t.input ->> 'campaign_id', '') !~ '^[0-9a-f-]{36}$' then
    raise exception 'This draft names no campaign. Reject it.' using errcode = '22023';
  end if;
  select * into _c from public.campaigns where id = (_t.input ->> 'campaign_id')::uuid;
  if _c.id is null then
    raise exception 'That campaign no longer exists. Reject this draft.' using errcode = 'P0002';
  end if;
  if _c.status = 'proposed' then
    raise exception 'Approve the campaign itself first: this email must not go out before the discount exists.' using errcode = '55000';
  end if;
  if _c.status <> 'approved' or _c.ends_at <= now() + interval '12 hours' then
    raise exception 'This campaign is over, about to end, or was not approved. Reject this draft.' using errcode = '55000';
  end if;
  _body := btrim(coalesce(nullif(btrim(_edited ->> 'draft'), ''), _t.input ->> 'draft', ''));
  _subject := btrim(regexp_replace(coalesce(_t.input ->> 'subject', ''), '\s+', ' ', 'g'));
  if char_length(_body) not between 50 and 4000 then
    raise exception 'The email text must be 50 to 4,000 characters.' using errcode = '22023';
  end if;
  if char_length(_subject) not between 3 and 150 then
    raise exception 'The subject must be 3 to 150 characters.' using errcode = '22023';
  end if;
  if position(_c.code in _body) = 0 then
    raise exception 'The email must name the code %.', _c.code using errcode = '22023';
  end if;
  if exists (select 1 from regexp_matches(_subject || ' ' || _body, '(\d+(?:\.\d+)?)\s*(?:%|percent)', 'gi') m
              where m[1]::numeric <> _c.percent) then
    raise exception 'The email names a discount other than the campaign''s % percent.', _c.percent using errcode = '22023';
  end if;
  if not exists (select 1 from notify.subscribers s
                  where s.confirmed_at is not null and s.unsubscribed_at is null and s.offers_ok) then
    raise exception 'Nobody has asked for offer emails yet. Reject this draft.' using errcode = '55000';
  end if;
  select 90 - count(*) into _left from notify.outbox o
   where o.template = 'newsletter' and (o.available_at at time zone 'Asia/Kolkata')::date = _today;
  for _s in
    select s.id, s.email::text as email, s.unsubscribe_token
      from notify.subscribers s
     where s.confirmed_at is not null and s.unsubscribed_at is null and s.offers_ok
     order by s.confirmed_at, s.id
  loop
    while _left <= 0 loop
      _day := _day + 1;
      select 90 - count(*) into _left from notify.outbox o
       where o.template = 'newsletter' and (o.available_at at time zone 'Asia/Kolkata')::date = _today + _day;
    end loop;
    _at := case when _day = 0 then greatest(now(), _c.starts_at)
                else greatest(((_today + _day) + time '09:00') at time zone 'Asia/Kolkata', _c.starts_at) end;
    if _at > _c.ends_at - interval '12 hours' then
      _late := _late + 1;
      continue;
    end if;
    insert into notify.outbox (idempotency_key, event_type, channel, recipient, template, payload, available_at)
    values ('offer:' || _c.id || ':' || _s.id, 'marketing.newsletter', 'email', _s.email, 'newsletter',
            jsonb_build_object('subject', _subject, 'body', _body, 'unsubscribeToken', _s.unsubscribe_token, 'kind', 'offer'), _at)
    on conflict (idempotency_key) do nothing;
    _left := _left - 1;
    _n := _n + 1;
  end loop;
  return jsonb_build_object('subject', _subject, 'recipients', _n, 'too_late', _late,
                            'edited', _body is distinct from btrim(coalesce(_t.input ->> 'draft', '')));
end$$;

-- ---------------------------------------------------------------------------
-- Task types, the desk, the scanner
-- ---------------------------------------------------------------------------
insert into ops.task_types (key, department, agent, outward, handoffs, memory_read, memory_write, max_attempts, lease_seconds,
                            description, effect, on_done) values
  ('campaign.plan',     'marketing', 'campaign-manager', false, '{campaign.launch,campaign.announce}', '{dept:marketing}', '{}', 3, 900,
   'The Campaign manager writes the banner line and the announcement for a proposed occasion campaign.',
   null, 'done_campaign_plan'),
  ('campaign.launch',   'marketing', null,               true,  '{}', '{}', '{}', 1, 600,
   'A discount campaign waiting for the superadmin. Approving creates its coupon; the offer shows on the site in its window.',
   'effect_campaign_launch', null),
  ('campaign.announce', 'marketing', null,               true,  '{}', '{}', '{}', 1, 600,
   'A campaign''s announcement email waiting for the superadmin. Approving emails the subscribers who asked for offers.',
   'effect_campaign_announce', null),
  ('campaign.review',   'marketing', 'campaign-manager', false, '{owner.report}', '{dept:marketing}', '{dept:marketing}', 3, 900,
   'The Campaign manager reviews a finished campaign: its numbers, a comparison and what to try next.',
   null, null)
on conflict (key) do update
  set department = excluded.department, agent = excluded.agent, outward = excluded.outward, handoffs = excluded.handoffs,
      memory_read = excluded.memory_read, memory_write = excluded.memory_write, max_attempts = excluded.max_attempts,
      lease_seconds = excluded.lease_seconds, description = excluded.description, effect = excluded.effect,
      on_done = excluded.on_done;
update ops.task_types set revise_type = 'campaign.plan' where key = 'campaign.launch';

do $$
begin
  perform set_config('ops.policy_migration', 'on', true);
  insert into ops.action_policy (position, action, label, level, ceiling, critical, on_phone, reminders) values
    (14, 'campaign.launch',   'Discount campaign on course fees', 'ask', 'ask', true, false, 'critical'),
    (15, 'campaign.announce', 'Offer email to subscribers',       'ask', 'ask', true, false, 'critical')
  on conflict (action) do nothing;
  perform set_config('ops.policy_migration', '', true);
end$$;

insert into ops.scanners (key, agent, fn, every_minutes, description) values
  ('campaigns', 'campaign-manager', 'scan_campaigns', 60,
   'Hourly: proposes the next occasion on the calendar (at most 14 days ahead), closes a campaign after its last day and queues its review.')
on conflict (key) do update
  set agent = excluded.agent, fn = excluded.fn, every_minutes = excluded.every_minutes, description = excluded.description;

-- ---------------------------------------------------------------------------
-- Admin > Campaigns
-- ---------------------------------------------------------------------------
create or replace function public.admin_campaigns()
returns table (id uuid, name text, code text, percent integer, starts_at timestamptz, ends_at timestamptz, banner text,
               status text, is_live boolean, occasion text, approved_at timestamptz, closed_at timestamptz, stats jsonb)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select c.id, c.name, c.code, c.percent::integer, c.starts_at, c.ends_at, c.banner, c.status,
           exists (select 1 from public.active_campaign() a where a.id = c.id),
           (select o.name from public.campaign_occasions o where o.id = c.occasion_id),
           c.approved_at, c.closed_at,
           case when c.status in ('ended', 'stopped') and c.result is not null then c.result
                when c.status in ('approved', 'ended', 'stopped') then ops.campaign_stats(c.id) end
      from public.campaigns c
     order by c.starts_at desc
     limit 50;
end$$;

-- The superadmin changes a proposed campaign's discount or dates before approving it (dates in IST, both included).
-- The drafts waiting on the desk were written for the old terms, so they are withdrawn and the agent writes new ones.
create or replace function public.admin_campaign_save(_id uuid, _percent integer, _starts_on date, _ends_on date)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _c public.campaigns;
  _before jsonb;
  _starts timestamptz := (_starts_on::timestamp) at time zone 'Asia/Kolkata';
  _ends timestamptz := ((_ends_on + 1)::timestamp) at time zone 'Asia/Kolkata';
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change a campaign.' using errcode = '42501';
  end if;
  select * into _c from public.campaigns where id = _id for update;
  if _c.id is null then
    raise exception 'That campaign no longer exists.' using errcode = 'P0002';
  end if;
  if _c.status <> 'proposed' then
    raise exception 'Only a campaign that still waits for approval can be changed. Stop a running one instead.' using errcode = '55000';
  end if;
  if _percent is null or _percent not between 5 and 10 then
    raise exception 'A campaign discount is 5 to 10 percent.' using errcode = '22023';
  end if;
  if _starts_on is null or _ends_on is null or _ends_on < _starts_on or _ends_on > _starts_on + 6 then
    raise exception 'A campaign runs 1 to 7 days.' using errcode = '22023';
  end if;
  if _ends <= now() then
    raise exception 'The last day has already passed.' using errcode = '22023';
  end if;
  if exists (select 1 from public.campaigns x where x.id <> _id and x.status in ('proposed', 'approved')
                and tstzrange(x.starts_at, x.ends_at) && tstzrange(_starts, _ends)) then
    raise exception 'Another campaign is planned in those days.' using errcode = '22023';
  end if;
  _before := to_jsonb(_c);
  -- The banner follows the new terms where it still has the old ones; the approval checks it again.
  update public.campaigns c
     set percent = _percent, starts_at = _starts, ends_at = _ends, updated_at = now(),
         banner = replace(replace(c.banner, c.percent || '%', _percent || '%'),
                          'until ' || to_char((c.ends_at - interval '1 second') at time zone 'Asia/Kolkata', 'FMDD Mon'),
                          'until ' || to_char(_ends_on, 'FMDD Mon'))
   where c.id = _id;
  perform public.write_audit('campaign.updated', 'campaign', _id::text, _before,
    (select to_jsonb(c) from public.campaigns c where c.id = _id), '{}'::jsonb);
  -- Drafts written for the old terms are withdrawn, and the agent writes new ones for the new terms.
  perform set_config('ops.actor', 'owner', true);
  update ops.tasks t
     set state = 'cancelled'
   where t.type = 'campaign.plan' and t.state = 'queued' and t.input ->> 'campaign_id' = _id::text;
  update ops.tasks t
     set state = case when t.type = 'campaign.launch' then 'sent_back' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), owner_note = 'The discount or the dates were changed on Admin > Campaigns.'
   where t.type in ('campaign.launch', 'campaign.announce') and t.state = 'awaiting_owner'
     and t.input ->> 'campaign_id' = _id::text;
  perform ops.task_create('campaign.plan', jsonb_build_object(
    'campaign_id', _id, 'campaign', ops.campaign_facts(_id), 'past', ops.campaign_past(_id),
    'owner_note', 'The discount or the dates were changed. Write the banner line and the email again for the terms as they are now.'
  ), null, 'campaign-plan:' || _id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
end$$;

-- The superadmin ends a running (or approved, not yet started) campaign now: the coupon stops working at once.
create or replace function public.admin_campaign_stop(_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _c public.campaigns;
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can stop a campaign.' using errcode = '42501';
  end if;
  select * into _c from public.campaigns where id = _id for update;
  if _c.id is null then
    raise exception 'That campaign no longer exists.' using errcode = 'P0002';
  end if;
  if _c.status <> 'approved' then
    raise exception 'Only an approved campaign can be stopped.' using errcode = '55000';
  end if;
  if _c.ends_at <= now() then
    raise exception 'This campaign has already ended: its code stopped working after the last day.' using errcode = '55000';
  end if;
  update public.coupons set is_active = false where code = _c.code;
  update public.campaigns
     set status = 'stopped', closed_at = now(), result = ops.campaign_stats(_id), updated_at = now()
   where id = _id;
  perform public.write_audit('campaign.stopped', 'campaign', _id::text, to_jsonb(_c),
    (select to_jsonb(c) from public.campaigns c where c.id = _id), '{}'::jsonb);
end$$;

create or replace function public.admin_campaign_occasions()
returns table (id uuid, name text, starts_on date, ends_on date, percent integer, note text, is_active boolean,
               campaign_status text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select o.id, o.name, o.starts_on, o.ends_on, o.percent::integer, o.note, o.is_active,
           (select c.status from public.campaigns c where c.occasion_id = o.id order by c.created_at desc limit 1)
      from public.campaign_occasions o
     order by o.starts_on, o.name
     limit 200;
end$$;

-- Adds an occasion (_id null) or changes one. Changing an occasion never changes a campaign already proposed from it.
create or replace function public.admin_campaign_occasion_save(_id uuid, _name text, _starts_on date, _ends_on date,
                                                               _percent integer, _note text, _is_active boolean)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  _clean text := btrim(regexp_replace(coalesce(_name, ''), '\s+', ' ', 'g'));
  _note_clean text := nullif(btrim(coalesce(_note, '')), '');
  _out uuid;
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change the campaign calendar.' using errcode = '42501';
  end if;
  if char_length(_clean) not between 3 and 60 or _clean ~ '[<>]' then
    raise exception 'Name the occasion in 3 to 60 characters.' using errcode = '22023';
  end if;
  if _percent is null or _percent not between 5 and 10 then
    raise exception 'A campaign discount is 5 to 10 percent.' using errcode = '22023';
  end if;
  if _starts_on is null or _ends_on is null or _ends_on < _starts_on or _ends_on > _starts_on + 6 then
    raise exception 'A campaign runs 1 to 7 days.' using errcode = '22023';
  end if;
  if char_length(_note_clean) > 300 then
    raise exception 'Keep the note under 300 characters.' using errcode = '22023';
  end if;
  if _id is null then
    insert into public.campaign_occasions (name, starts_on, ends_on, percent, note, is_active)
    values (_clean, _starts_on, _ends_on, _percent, _note_clean, coalesce(_is_active, true))
    returning id into _out;
  else
    update public.campaign_occasions o
       set name = _clean, starts_on = _starts_on, ends_on = _ends_on, percent = _percent, note = _note_clean,
           is_active = coalesce(_is_active, true), updated_at = now()
     where o.id = _id
    returning o.id into _out;
    if _out is null then
      raise exception 'That occasion no longer exists.' using errcode = 'P0002';
    end if;
  end if;
  perform public.write_audit('campaign.occasion_saved', 'campaign_occasion', _out::text, null,
    (select to_jsonb(o) from public.campaign_occasions o where o.id = _out), '{}'::jsonb);
  return _out;
exception when unique_violation then
  raise exception 'That occasion is already on the calendar for that day.' using errcode = '22023';
end$$;

create or replace function public.admin_campaign_occasion_delete(_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _before jsonb;
begin
  if not public.is_superadmin(auth.uid()) then
    raise exception 'Only the superadmin can change the campaign calendar.' using errcode = '42501';
  end if;
  select to_jsonb(o) into _before from public.campaign_occasions o where o.id = _id;
  if _before is null then
    raise exception 'That occasion no longer exists.' using errcode = 'P0002';
  end if;
  delete from public.campaign_occasions o where o.id = _id;
  perform public.write_audit('campaign.occasion_deleted', 'campaign_occasion', _id::text, _before, null, '{}'::jsonb);
end$$;

-- ---------------------------------------------------------------------------
-- Newsletter sign-up with the offers choice
-- ---------------------------------------------------------------------------
-- As public.newsletter_subscribe, plus whether the person also wants offer emails. The choice is saved only together
-- with a fresh confirmation email to an address that is not confirmed yet, so nobody can opt a confirmed subscriber
-- in, and the newest link (the only one that still works) always carries the choice made with it.
create or replace function public.newsletter_subscribe_offers(_email text, _offers boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  _clean text := lower(btrim(coalesce(_email, '')));
  _token text;
begin
  select s.confirm_token into _token from notify.subscribers s where s.email = _clean::extensions.citext;
  perform public.newsletter_subscribe(_email);
  -- A new confirmation token means that call has just sent a confirmation email. A try that was silently skipped (the
  -- per-address limit, or an address already on the list) changes nothing, so a link someone holds keeps its choice.
  update notify.subscribers s
     set offers_ok = coalesce(_offers, false), updated_at = now()
   where s.email = _clean::extensions.citext and s.confirmed_at is null and s.confirm_token is distinct from _token
     and s.offers_ok is distinct from coalesce(_offers, false);
end$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema ops from public, anon, authenticated;

revoke execute on function
  public.active_campaign(),
  public.campaign_track(uuid, text, text, uuid),
  public.admin_campaigns(),
  public.admin_campaign_save(uuid, integer, date, date),
  public.admin_campaign_stop(uuid),
  public.admin_campaign_occasions(),
  public.admin_campaign_occasion_save(uuid, text, date, date, integer, text, boolean),
  public.admin_campaign_occasion_delete(uuid),
  public.newsletter_subscribe_offers(text, boolean)
  from public, anon, authenticated;
grant execute on function public.active_campaign(), public.newsletter_subscribe_offers(text, boolean) to anon, authenticated;
grant execute on function public.campaign_track(uuid, text, text, uuid) to service_role;
grant execute on function
  public.admin_campaigns(),
  public.admin_campaign_save(uuid, integer, date, date),
  public.admin_campaign_stop(uuid),
  public.admin_campaign_occasions(),
  public.admin_campaign_occasion_save(uuid, text, date, date, integer, text, boolean),
  public.admin_campaign_occasion_delete(uuid)
  to authenticated;
