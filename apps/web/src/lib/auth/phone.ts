/**
 * Pure helpers for mobile number sign-in with a one-time SMS code. No env or network here, so tests can import them.
 */

/** Country codes offered next to the mobile box. India first: most learners are there. */
export const COUNTRY_CODES = [
  { code: "91", label: "India +91" },
  { code: "971", label: "UAE +971" },
  { code: "1", label: "US / Canada +1" },
  { code: "44", label: "UK +44" },
  { code: "65", label: "Singapore +65" },
  { code: "61", label: "Australia +61" },
  { code: "49", label: "Germany +49" },
  { code: "353", label: "Ireland +353" },
  { code: "352", label: "Luxembourg +352" },
] as const;

export type CountryCode = (typeof COUNTRY_CODES)[number]["code"];
export const COUNTRY_CODE_VALUES = COUNTRY_CODES.map((c) => c.code) as unknown as readonly [CountryCode, ...CountryCode[]];

/**
 * Builds an E.164 number ("+919876543210") from the country code picked and what the person typed.
 * Accepts spaces, dashes, brackets and a leading 0. A number typed with its own "+" wins over the picked code.
 * Indian mobiles must be 10 digits starting 6 to 9. Returns null when it can't be a mobile number.
 */
export function toE164(countryCode: string, typed: string): string | null {
  const raw = typed.replace(/[\s\-().]/g, "");
  if (!raw) return null;
  if (raw.startsWith("+")) return validE164(raw) ? indianOk(raw) : null;
  if (!/^\d+$/.test(raw) || !/^[1-9]\d{0,2}$/.test(countryCode)) return null;
  let national = raw.replace(/^0+/, "");
  // Someone picked +91 and also typed 91 in front of a 10-digit Indian number.
  if (countryCode === "91" && /^91[6-9]\d{9}$/.test(national)) national = national.slice(2);
  const full = `+${countryCode}${national}`;
  return validE164(full) ? indianOk(full) : null;
}

function validE164(n: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(n);
}

function indianOk(n: string): string | null {
  if (!n.startsWith("+91")) return n;
  return /^\+91[6-9]\d{9}$/.test(n) ? n : null;
}

/** "+919876543210" -> "+91 ••••• •3210". Shows only the last 4 digits on screen. */
export function maskPhone(phone: string): string {
  const e164 = phone.startsWith("+") ? phone : `+${phone}`;
  const cc = COUNTRY_CODES.map((c) => c.code)
    .sort((a, b) => b.length - a.length)
    .find((c) => e164.startsWith(`+${c}`));
  const rest = cc ? e164.slice(cc.length + 1) : e164.slice(1);
  const hidden = "•".repeat(Math.max(0, rest.length - 4));
  return `${cc ? `+${cc} ` : "+"}${hidden}${rest.slice(-4)}`;
}

/**
 * Supabase's public /auth/v1/settings answer has external.phone: true once phone sign-in is switched on.
 * Returns null when the answer doesn't say.
 */
export function phoneEnabledFromSettings(body: unknown): boolean | null {
  if (!body || typeof body !== "object") return null;
  const external = (body as { external?: unknown }).external;
  if (!external || typeof external !== "object") return null;
  const value = (external as Record<string, unknown>).phone;
  return typeof value === "boolean" ? value : null;
}

/** Digits only, the way Supabase stores auth.users.phone and the way Indian SMS gateways want it. */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}
