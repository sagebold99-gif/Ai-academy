import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
/** Amounts are stored as integer paise everywhere (Razorpay convention). */
export const formatINR = (paise: number) => inr.format(paise / 100);

const dt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
export const formatDateTime = (iso: string) => dt.format(new Date(iso));

/** "1 module", "2 modules". */
export const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

const dOnly = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
/** "2026-12-24" (a date with no time) as "24 Dec 2026". Read as UTC so the day never shifts. */
export const formatDay = (ymd: string) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? dOnly.format(new Date(`${ymd}T00:00:00Z`)) : ymd);
