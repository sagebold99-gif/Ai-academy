// Occasion campaigns (docs/automation/campaigns.md): the shapes the database answers with, and the small pure helpers
// the site and Admin > Campaigns share. Client-safe (no server-only imports) so it is tested on its own
// (tests/campaigns.test.ts). The calls themselves are in src/lib/campaigns.ts.
import { formatDate } from "@/lib/locale";

/** public.active_campaign(): the campaign that is on right now. */
export type ActiveCampaign = { id: string; name: string; code: string; percent: number; banner: string; ends_at: string };

export type CampaignStatus = "proposed" | "approved" | "ended" | "stopped" | "rejected";

/** ops.campaign_stats: counts, not people. Money is in paise, before GST. */
export type CampaignStats = {
  views: number;
  checkouts: number;
  orders: number;
  paid: number;
  refunded: number;
  revenue_paise: number;
  discount_paise: number;
  all_paid: number;
  all_revenue_paise: number;
  before_paid: number;
  before_revenue_paise: number;
  by_course: { title: string; paid: number; revenue_paise: number }[];
  by_day: { day: string; views: number; checkouts: number; paid: number }[];
};

/** public.admin_campaigns(). */
export type AdminCampaign = {
  id: string;
  name: string;
  code: string;
  percent: number;
  starts_at: string;
  ends_at: string;
  banner: string;
  status: CampaignStatus;
  is_live: boolean;
  occasion: string | null;
  approved_at: string | null;
  closed_at: string | null;
  stats: CampaignStats | null;
};

/** public.admin_campaign_occasions(). Days are dates in India (IST), both included. */
export type CampaignOccasion = {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  percent: number;
  note: string | null;
  is_active: boolean;
  campaign_status: string | null;
};

// ---------------------------------------------------------------------------
// Days (always India time)
// ---------------------------------------------------------------------------

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const time = (when: string | number | Date) => (when instanceof Date ? when.getTime() : typeof when === "number" ? when : Date.parse(when));

/** The calendar day in India as "YYYY-MM-DD". "" for a time that can't be read. */
/** The time now, in milliseconds. A page calls this, not Date.now(), so its render stays free of impure calls. */
export function currentTime(now = Date.now()): number {
  return now;
}

export function istDay(when: string | number | Date): string {
  const t = time(when);
  return Number.isFinite(t) ? new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10) : "";
}

/**
 * A campaign's ends_at is the first moment after its last day (00:00 IST of the next day), so the last day is the
 * day one second earlier. As "YYYY-MM-DD".
 */
export function lastDay(endsAt: string): string {
  const t = Date.parse(endsAt);
  return Number.isFinite(t) ? istDay(t - 1000) : "";
}

/** The last day of a campaign as people read it: "26 Jan". "" for a time that can't be read. */
export function lastDayLabel(endsAt: string): string {
  const t = Date.parse(endsAt);
  return Number.isFinite(t) ? formatDate(t - 1000, "short") : "";
}

/** How many days a campaign runs, both ends included: 1 to 7. */
export function campaignDays(startsAt: string, endsAt: string): number {
  const n = Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / DAY_MS);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/** The line checkout shows when the campaign's code is the one applied. */
export function offerAppliedLine(c: Pick<ActiveCampaign, "name" | "percent" | "ends_at">): string {
  return `${c.name} applied: ${c.percent}% off until ${lastDayLabel(c.ends_at)}.`;
}

// ---------------------------------------------------------------------------
// What the database answered, checked before the site shows it
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Z0-9]{5,20}$/;
const plainLine = (v: unknown, min: number, max: number): v is string =>
  typeof v === "string" && v.length >= min && v.length <= max && !/[<>]/.test(v);

/**
 * The answer of public.active_campaign() (no rows, one row, or a single object), or null when it is not exactly what
 * the site may show: a code people can type, 5 to 10 percent, a plain banner line and an end that is still ahead.
 * `now` is passed in so this stays pure.
 */
export function parseActiveCampaign(raw: unknown, now: number): ActiveCampaign | null {
  const row: unknown = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== "string" || !UUID.test(r.id)) return null;
  if (!plainLine(r.name, 3, 80)) return null;
  if (typeof r.code !== "string" || !CODE.test(r.code)) return null;
  if (typeof r.percent !== "number" || !Number.isInteger(r.percent) || r.percent < 5 || r.percent > 10) return null;
  if (!plainLine(r.banner, 10, 160)) return null;
  if (typeof r.ends_at !== "string") return null;
  const ends = Date.parse(r.ends_at);
  if (!Number.isFinite(ends) || ends <= now) return null;
  return { id: r.id.toLowerCase(), name: r.name, code: r.code, percent: r.percent, banner: r.banner, ends_at: r.ends_at };
}

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const rows = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);

/** A campaign's numbers with every missing or odd value read as 0, so an old saved result never breaks the page. */
export function parseCampaignStats(raw: unknown): CampaignStats | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  return {
    views: count(r.views),
    checkouts: count(r.checkouts),
    orders: count(r.orders),
    paid: count(r.paid),
    refunded: count(r.refunded),
    revenue_paise: count(r.revenue_paise),
    discount_paise: count(r.discount_paise),
    all_paid: count(r.all_paid),
    all_revenue_paise: count(r.all_revenue_paise),
    before_paid: count(r.before_paid),
    before_revenue_paise: count(r.before_revenue_paise),
    by_course: rows(r.by_course).slice(0, 10).map((c) => ({
      title: typeof c.title === "string" ? c.title.slice(0, 200) : "Course",
      paid: count(c.paid),
      revenue_paise: count(c.revenue_paise),
    })),
    by_day: rows(r.by_day)
      .filter((d) => typeof d.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.day))
      .slice(0, 7)
      .map((d) => ({ day: d.day as string, views: count(d.views), checkouts: count(d.checkouts), paid: count(d.paid) })),
  };
}

// ---------------------------------------------------------------------------
// Labels for Admin > Campaigns
// ---------------------------------------------------------------------------

export type StatusBadge = {
  /** "upcoming": approved, not started. "live": on the site now. "held": inside its days but not on the site. */
  kind: "proposed" | "upcoming" | "live" | "held" | "ended" | "stopped" | "rejected";
  label: string;
  variant: "default" | "secondary" | "outline" | "destructive";
};

/** Where a campaign stands, in the words the admin page uses. `now` is passed in so this stays pure. */
export function campaignStatusBadge(
  c: Pick<AdminCampaign, "status" | "is_live" | "starts_at" | "ends_at">,
  now: number,
): StatusBadge {
  switch (c.status) {
    case "proposed":
      return { kind: "proposed", label: "Waiting for approval", variant: "default" };
    case "approved": {
      if (c.is_live) return { kind: "live", label: "On now", variant: "default" };
      const starts = Date.parse(c.starts_at);
      if (Number.isFinite(starts) && now < starts) return { kind: "upcoming", label: `Approved, starts ${formatDate(starts, "short")}`, variant: "secondary" };
      // Past its last day: the hourly check closes it and saves its numbers.
      if (now >= Date.parse(c.ends_at)) return { kind: "ended", label: "Ended", variant: "outline" };
      // Inside its days but not on the site: its coupon was paused or changed on Billing.
      return { kind: "held", label: "Approved, not showing", variant: "destructive" };
    }
    case "ended":
      return { kind: "ended", label: "Ended", variant: "outline" };
    case "stopped":
      return { kind: "stopped", label: "Stopped early", variant: "outline" };
    default:
      return { kind: "rejected", label: "Rejected", variant: "outline" };
  }
}

/** The campaign made from an occasion, for the calendar list. `today` is the day in India as "YYYY-MM-DD". */
export function occasionCampaignLabel(o: Pick<CampaignOccasion, "campaign_status" | "ends_on" | "is_active">, today: string): string {
  switch (o.campaign_status) {
    case "proposed":
      return "Waiting for approval";
    case "approved":
      return "Approved";
    case "ended":
      return "Ended";
    case "stopped":
      return "Stopped early";
    case "rejected":
      return "Rejected";
    default:
      if (o.ends_on < today) return "Passed without a campaign";
      return o.is_active ? "Not proposed yet" : "Switched off";
  }
}
