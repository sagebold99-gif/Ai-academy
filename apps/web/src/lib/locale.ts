// Money, numbers and dates for India: en-IN grouping (1,00,000), rupees, and Asia/Kolkata (IST) for every time.
// Client-safe (no server-only imports), so server pages, client components and tests share one set of formatters.
// src/lib/utils.ts re-exports these, so `import { formatINR } from "@/lib/utils"` keeps working.

export const LOCALE = "en-IN";
export const TIME_ZONE = "Asia/Kolkata";

type When = string | number | Date;
const toDate = (w: When) => (w instanceof Date ? w : new Date(w));

// ---------------------------------------------------------------------------
// Money and numbers
// ---------------------------------------------------------------------------

const inr = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 0 });

/** Amounts are stored as integer paise everywhere (Razorpay convention). 10000000 paise reads "₹1,00,000.00". */
export const formatINR = (paise: number) => inr.format(paise / 100);

/**
 * A rupee amount (not paise). Whole rupees drop the ".00" ("₹1,00,000"); anything with paise keeps two decimals
 * ("₹1,499.50"). For prices in running text; receipts and invoices keep formatINR so every line has paise.
 */
export const formatRupees = (rupees: number) => (Number.isInteger(rupees) ? inrWhole.format(rupees) : inr.format(rupees));

const numberFormats = new Map<number | undefined, Intl.NumberFormat>();
/** A plain count or measure with Indian grouping: 1234567 reads "12,34,567". */
export function formatNumber(n: number, maximumFractionDigits?: number): string {
  let f = numberFormats.get(maximumFractionDigits);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE, maximumFractionDigits === undefined ? undefined : { maximumFractionDigits });
    numberFormats.set(maximumFractionDigits, f);
  }
  return f.format(n);
}

// ---------------------------------------------------------------------------
// Dates and times (always IST)
// ---------------------------------------------------------------------------

/** Date styles used across the site. */
export type DateStyle = "medium" | "long" | "short" | "weekday" | "dayOfWeek";
const DATE_OPTIONS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  medium: { dateStyle: "medium" }, // 27 Dec 2026
  long: { day: "numeric", month: "long", year: "numeric" }, // 27 December 2026
  short: { day: "numeric", month: "short" }, // 27 Dec
  weekday: { weekday: "long", day: "numeric", month: "short" }, // Sunday 27 Dec
  dayOfWeek: { weekday: "short", day: "numeric" }, // Sun 27, inside a week that is already named
};

const ist = Object.fromEntries(
  Object.entries(DATE_OPTIONS).map(([k, o]) => [k, new Intl.DateTimeFormat(LOCALE, { ...o, timeZone: TIME_ZONE })]),
) as Record<DateStyle, Intl.DateTimeFormat>;
const utc = Object.fromEntries(
  Object.entries(DATE_OPTIONS).map(([k, o]) => [k, new Intl.DateTimeFormat(LOCALE, { ...o, timeZone: "UTC" })]),
) as Record<DateStyle, Intl.DateTimeFormat>;

const dateTime = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });
const shortDateTime = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE });
const time = new Intl.DateTimeFormat(LOCALE, { hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE });

/** The calendar day in IST: "27 Dec 2026" (medium), "27 December 2026" (long), "27 Dec" (short). */
export const formatDate = (when: When, style: DateStyle = "medium") => ist[style].format(toDate(when));

/** "27 Dec 2026, 5:30 am" in IST. */
export const formatDateTime = (when: When) => dateTime.format(toDate(when));

/** "27 Dec, 5:30 am" in IST, for lists where the year is obvious. */
export const formatShortDateTime = (when: When) => shortDateTime.format(toDate(when));

/** "5:30 am" in IST. */
export const formatTime = (when: When) => time.format(toDate(when));

/**
 * "2026-12-24" (a date with no time) as "24 Dec 2026". Read as UTC so the day never shifts, whatever the zone.
 * Anything that isn't a bare date comes back unchanged.
 */
export const formatDay = (ymd: string, style: DateStyle = "medium") =>
  /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? utc[style].format(new Date(`${ymd}T00:00:00Z`)) : ymd;
