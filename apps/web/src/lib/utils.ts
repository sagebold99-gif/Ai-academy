import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** "1 module", "2 modules". */
export const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

// Money and date formatters live in src/lib/locale.ts (en-IN, Asia/Kolkata); re-exported so older imports keep working.
export {
  formatDate,
  formatDateTime,
  formatDay,
  formatINR,
  formatNumber,
  formatRupees,
  formatShortDateTime,
  formatTime,
} from "@/lib/locale";
