// The visitor's answer to the cookie notice (docs/marketing-tracking.md). Kept in a first-party cookie that the
// browser code reads, so it is not httpOnly. No imports: plain text in, plain text out, so every rule here is
// covered by tests/tracking.test.ts.

export const CONSENT_COOKIE = "aia_consent";
export const CONSENT_DAYS = 180;

/** "ads": Google and Meta tags may load. "none": they never load. */
export type ConsentChoice = "ads" | "none";
/** What the page acts on: no answer yet, an answer, or the browser's Global Privacy Control signal. */
export type ConsentState = "unset" | ConsentChoice | "gpc";

/** Reads the choice out of a Cookie header or document.cookie. Anything but the two exact values is no answer. */
export function parseConsent(cookieHeader: string | null | undefined): ConsentChoice | null {
  let found: ConsentChoice | null = null;
  for (const part of (cookieHeader ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at < 0 || part.slice(0, at).trim() !== CONSENT_COOKIE) continue;
    const value = part.slice(at + 1).trim();
    // If the cookie is somehow there twice, "none" wins.
    if (value === "none") return "none";
    if (value === "ads") found = "ads";
  }
  return found;
}

/** The text to assign to document.cookie: 180 days, whole site, SameSite=Lax, Secure on https. */
export function consentCookie(choice: ConsentChoice, secure: boolean): string {
  return `${CONSENT_COOKIE}=${choice}; Max-Age=${CONSENT_DAYS * 24 * 60 * 60}; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/**
 * A browser that sends Global Privacy Control has already said no, so the answer is "no" and no notice is shown.
 * The signal wins over a stored "ads" as well: the two can't be put in order, so the stricter one counts.
 */
export function consentState(cookieHeader: string | null | undefined, gpc: boolean): ConsentState {
  if (gpc) return "gpc";
  return parseConsent(cookieHeader) ?? "unset";
}

const AD_COOKIE = /^(?:_ga|_ga_[A-Za-z0-9]+|_gid|_gat(?:_[A-Za-z0-9_-]+)?|_gcl_[A-Za-z0-9_]+|_fbp|_fbc)$/;

/** Names of the Google and Meta first-party cookies present in document.cookie, to delete after "No thanks". */
export function adCookieNames(cookieHeader: string | null | undefined): string[] {
  const names = new Set<string>();
  for (const part of (cookieHeader ?? "").split(";")) {
    const at = part.indexOf("=");
    const name = (at < 0 ? part : part.slice(0, at)).trim();
    if (AD_COOKIE.test(name)) names.add(name);
  }
  return [...names];
}

/**
 * The Domain values a tag may have used for its cookie on this host: none (host only), the host itself and each
 * parent down to two labels, so "www.shipaiacademy.com" gives the host and ".shipaiacademy.com".
 */
export function cookieDomains(hostname: string): (string | null)[] {
  const host = hostname.toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(host) || !host.includes(".") || /^[0-9.]+$/.test(host)) return [null];
  const labels = host.split(".");
  const out: (string | null)[] = [null];
  for (let i = 0; i <= labels.length - 2; i++) out.push("." + labels.slice(i).join("."));
  return out;
}

/** The text to assign to document.cookie to remove one cookie. */
export function expiredCookie(name: string, domain: string | null): string {
  return `${name}=; Max-Age=0; Path=/${domain ? `; Domain=${domain}` : ""}`;
}
