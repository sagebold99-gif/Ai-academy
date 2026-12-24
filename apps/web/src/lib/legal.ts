import "server-only";

/**
 * Business details shown on the terms, privacy, refund and contact pages.
 *
 * They come from server env vars set in Vercel (not secrets), so Rishi can fill or change them without a code change.
 * The pages read them at request time (await connection()), so new values show after a redeploy without a rebuild of
 * the page HTML. Anything left unset is simply not shown, so no page ever prints a placeholder.
 *
 *   LEGAL_NAME              Business or seller name as registered (default "AI Academy")
 *   LEGAL_ADDRESS           Postal address for notices
 *   SUPPORT_EMAIL           Support and grievance email
 *   SUPPORT_PHONE           Support phone number
 *   GRIEVANCE_OFFICER       Name of the person who handles complaints (privacy and consumer law)
 *   JURISDICTION_CITY       City whose courts hear disputes (default: courts in India)
 */
export type LegalDetails = {
  name: string;
  address: string | null;
  email: string | null;
  phone: string | null;
  grievanceOfficer: string | null;
  jurisdiction: string;
};

/** The date shown as "last updated" on every policy page. Change it whenever the wording changes. */
export const POLICIES_UPDATED = "25 December 2026";

const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/;
const PHONE = /^\+?[0-9 ()-]{8,20}$/;

function text(v: string | undefined, max: number): string | null {
  const s = (v ?? "").trim().replace(/\s+/g, " ");
  return s && s.length <= max && !/[<>]/.test(s) ? s : null;
}

export function legalDetails(env: Record<string, string | undefined> = process.env): LegalDetails {
  const email = text(env.SUPPORT_EMAIL, 200);
  const phone = text(env.SUPPORT_PHONE, 20);
  const city = text(env.JURISDICTION_CITY, 60);
  return {
    name: text(env.LEGAL_NAME, 160) ?? "AI Academy",
    address: text(env.LEGAL_ADDRESS, 300),
    email: email && EMAIL.test(email) ? email : null,
    phone: phone && PHONE.test(phone) ? phone : null,
    grievanceOfficer: text(env.GRIEVANCE_OFFICER, 100),
    jurisdiction: city ? `the courts at ${city}, India` : "the courts in India",
  };
}
