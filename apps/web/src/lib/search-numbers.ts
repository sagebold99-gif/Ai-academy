import { z } from "zod";

/**
 * Admin > Search numbers: the weekly Google Search Console read (supabase/migrations/20270109000000_search_console.sql,
 * docs/search-numbers.md). Pure and client-safe so it is tested on its own (tests/search-numbers.test.ts).
 * The numbers are Google's totals for the site. Nothing here is about a person.
 */
const num = z.coerce.number().int().min(0);
const place = z.coerce.number().min(1).nullable();
export const SEARCH_KINDS = ["query", "page", "country", "device"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

const weekSchema = z.object({ week_start: z.iso.date(), clicks: num, impressions: num, position: place });
const rowSchema = z.object({ kind: z.enum(SEARCH_KINDS), key: z.string().min(1).max(300), clicks: num, impressions: num, position: place });
export const searchNumbersSchema = z.object({
  state: z.object({ last_run_at: z.string().nullable(), last_ok_at: z.string().nullable(), last_error: z.string().nullable() })
    .nullable().transform((s) => s ?? { last_run_at: null, last_ok_at: null, last_error: null }),
  weeks: z.array(weekSchema),
  latest: z.iso.date().nullable(),
  rows: z.array(rowSchema),
});
export type SearchNumbers = z.infer<typeof searchNumbersSchema>;
export type SearchWeek = z.infer<typeof weekSchema>;
export type SearchRow = z.infer<typeof rowSchema>;

/** The database's answer, or null when it isn't what this page expects. */
export function parseSearchNumbers(data: unknown): SearchNumbers | null {
  const r = searchNumbersSchema.safeParse(data);
  return r.success ? r.data : null;
}

/** Clicks out of impressions as a percentage with one decimal, or a dash when the site was never shown. */
export function clickRate(clicks: number, impressions: number): string {
  if (impressions <= 0) return "–";
  return `${(Math.round((clicks / impressions) * 1000) / 10).toFixed(1)}%`;
}

/** Average position with one decimal, or a dash. */
export const positionText = (p: number | null): string => (p === null ? "–" : p.toFixed(1));

const DAY_MS = 86_400_000;
const dayMonth = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const dayMonthYear = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "14 Dec to 20 Dec 2026" for the week that starts on that Monday. */
export function weekLabel(weekStart: string): string {
  const start = Date.parse(`${weekStart}T00:00:00Z`);
  if (Number.isNaN(start)) return weekStart;
  return `${dayMonth.format(start)} to ${dayMonthYear.format(start + 6 * DAY_MS)}`;
}

const DEVICES: Record<string, string> = { DESKTOP: "Computer", MOBILE: "Phone", TABLET: "Tablet" };
// Google gives countries as three-letter codes. The ones the academy is most likely to see get a name; the rest show the code.
const COUNTRIES: Record<string, string> = {
  ind: "India", usa: "United States", gbr: "United Kingdom", can: "Canada", aus: "Australia", deu: "Germany", sgp: "Singapore",
  are: "United Arab Emirates", nld: "Netherlands", irl: "Ireland", fra: "France", pak: "Pakistan", bgd: "Bangladesh", npl: "Nepal",
  lka: "Sri Lanka", idn: "Indonesia", phl: "Philippines", nga: "Nigeria", bra: "Brazil", jpn: "Japan",
};

/** How a row's key reads on the page: a page as its path on the site, a country by name, a device in plain words. */
export function rowLabel(kind: SearchKind, key: string): string {
  if (kind === "device") return DEVICES[key.toUpperCase()] ?? key;
  if (kind === "country") return COUNTRIES[key.toLowerCase()] ?? key.toUpperCase();
  if (kind === "page") {
    try {
      const u = new URL(key);
      return `${u.pathname}${u.search}` || "/";
    } catch {
      return key;
    }
  }
  return key;
}

/** The newest week's rows of one kind, most clicked first, then most shown. */
export function rowsOf(n: SearchNumbers, kind: SearchKind, limit = 25): SearchRow[] {
  return n.rows
    .filter((r) => r.kind === kind)
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/** The change from the week before, as "+3" or "-2", or null when there is no earlier week or no change. */
export function change(now: number, before: number | undefined): string | null {
  if (before === undefined || now === before) return null;
  return now > before ? `+${now - before}` : `-${before - now}`;
}
