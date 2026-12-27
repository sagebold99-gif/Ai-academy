import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatDateTime,
  formatDay,
  formatINR,
  formatNumber,
  formatRupees,
  formatShortDateTime,
  formatTime,
} from "@/lib/locale";
import * as utils from "@/lib/utils";

// Intl output uses a narrow no-break space in some engines; compare with plain spaces.
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

describe("money", () => {
  it("formats paise with Indian grouping and keeps the paise digits, as before", () => {
    // What Intl gives for en-IN INR: two decimals stay, so receipts line up.
    expect(formatINR(10000000)).toBe("₹1,00,000.00");
    expect(formatINR(14999900)).toBe("₹1,49,999.00");
    expect(formatINR(149950)).toBe("₹1,499.50");
    expect(formatINR(0)).toBe("₹0.00");
  });
  it("formats whole rupees without decimals", () => {
    expect(formatRupees(100000)).toBe("₹1,00,000");
    expect(formatRupees(10000000 / 100)).toBe("₹1,00,000");
    expect(formatRupees(1499.5)).toBe("₹1,499.50");
  });
  it("groups plain numbers the Indian way", () => {
    expect(formatNumber(1234567)).toBe("12,34,567");
    expect(formatNumber(1234.5678, 2)).toBe("1,234.57");
    expect(formatNumber(1234.5678, 0)).toBe("1,235");
  });
});

describe("dates in IST", () => {
  // 18:45 UTC on 31 Dec is 00:15 on 1 Jan in India, so the day and the year both move.
  const iso = "2026-12-31T18:45:00Z";
  it("shows the Indian calendar day", () => {
    expect(formatDate(iso)).toBe("1 Jan 2027");
    expect(formatDate(iso, "long")).toBe("1 January 2027");
    expect(formatDate(iso, "short")).toBe("1 Jan");
    expect(formatDate(new Date(iso), "weekday")).toBe("Friday, 1 Jan");
  });
  it("shows the Indian time", () => {
    expect(plain(formatTime(iso))).toBe("12:15 am");
    expect(plain(formatDateTime(iso))).toBe("1 Jan 2027, 12:15 am");
    expect(plain(formatShortDateTime(iso))).toBe("1 Jan, 12:15 am");
  });
  it("keeps a bare date on its own day", () => {
    expect(formatDay("2026-12-24")).toBe("24 Dec 2026");
    expect(formatDay("2026-12-24", "short")).toBe("24 Dec");
    expect(formatDay("not a date")).toBe("not a date");
  });
  it("is re-exported from utils for older imports", () => {
    expect(utils.formatINR).toBe(formatINR);
    expect(utils.formatDateTime).toBe(formatDateTime);
    expect(utils.formatDay).toBe(formatDay);
  });
});
