/**
 * Cookie that remembers which campaign link a visitor first arrived with (utm_source, utm_medium, utm_campaign and
 * the landing page), so a later sign-up can be credited to it. First touch, first-party, httpOnly, never shared
 * with an ad network. No imports: the proxy uses it. Docs: docs/marketing-tracking.md.
 */
export const SRC_COOKIE = "aia_src";
export const SRC_COOKIE_DAYS = 30;

export type SignupSource = { source: string; medium: string | null; campaign: string | null; landing: string | null };

const VALUE = /^[a-z0-9_.-]{1,40}$/;
const LANDING = /^\/[a-zA-Z0-9/_-]*$/;
const LANDING_MAX = 120;

/** A utm value, lower-cased. Anything outside a-z, 0-9, "_", "." and "-", or longer than 40, is dropped. */
export function cleanUtm(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().toLowerCase();
  return VALUE.test(v) ? v : null;
}

/** The landing path, without its query string. Dropped when it has unusual characters or is over 120 long. */
export function cleanLanding(raw: string | null | undefined): string | null {
  const v = raw ?? "";
  return v.length <= LANDING_MAX && LANDING.test(v) ? v : null;
}

/** Builds the source from a request's query and path. Null unless there is a usable utm_source. */
export function sourceFromVisit(param: (name: string) => string | null, pathname: string): SignupSource | null {
  const source = cleanUtm(param("utm_source"));
  if (!source) return null;
  return { source, medium: cleanUtm(param("utm_medium")), campaign: cleanUtm(param("utm_campaign")), landing: cleanLanding(pathname) };
}

/** "source|medium|campaign|/path", with empty parts for what is missing. */
export function formatSource(s: SignupSource): string {
  return [s.source, s.medium ?? "", s.campaign ?? "", s.landing ?? ""].join("|");
}

/** Reads a cookie value back. The cookie can be edited by its holder, so every part is checked again. */
export function parseSource(raw: string | null | undefined): SignupSource | null {
  const parts = (raw ?? "").split("|");
  if (parts.length !== 4) return null;
  const [source, medium, campaign, landing] = parts as [string, string, string, string];
  // Stored values are already lower case; an upper-case letter means the cookie was not written by us.
  const exact = (v: string) => (VALUE.test(v) ? v : null);
  const s = exact(source);
  if (!s) return null;
  if ((medium && !exact(medium)) || (campaign && !exact(campaign)) || (landing && !cleanLanding(landing))) return null;
  return { source: s, medium: medium || null, campaign: campaign || null, landing: landing || null };
}
