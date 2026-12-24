/**
 * Links and labels for sharing a certificate. Pure functions so they can be unit tested
 * (tests/certificate-share.test.ts) and used from server and client components alike.
 */

export const CERTIFICATE_ISSUER = "AI Academy";

/** Public verify page for a certificate code, e.g. https://shipaiacademy.com/certificates/AIA-XXXX-XXXX-XXXX. */
export function certificateUrl(siteUrl: string, code: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/certificates/${encodeURIComponent(code)}`;
}

/** The same address without the scheme, as printed on the certificate. */
export function certificateDisplayUrl(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

/** Year and month (1-12) of issue in India time, which is how the certificate prints its date. */
export function issueYearMonth(issuedAt: string): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-IN", { year: "numeric", month: "numeric", timeZone: "Asia/Kolkata" }).formatToParts(new Date(issuedAt));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month") };
}

/**
 * LinkedIn's "Add licence or certification" form, filled in. The learner checks it and saves it on LinkedIn.
 * Uses the organisation name; if AI Academy gets a LinkedIn company page later, organizationId can replace it.
 */
export function linkedInAddToProfileUrl(cert: { courseTitle: string; issuedAt: string; code: string; url: string }): string {
  const { year, month } = issueYearMonth(cert.issuedAt);
  const q = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: cert.courseTitle,
    organizationName: CERTIFICATE_ISSUER,
    issueYear: String(year),
    issueMonth: String(month),
    certUrl: cert.url,
    certId: cert.code,
  });
  return `https://www.linkedin.com/profile/add?${q.toString()}`;
}

/** LinkedIn's share box with the verify page attached. The page's preview image shows the certificate. */
export function linkedInShareUrl(url: string): string {
  return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
}

/** Type sizes step down for long names and titles so they stay on the certificate. Values are in cqw. */
export function nameSize(name: string): number {
  const n = name.trim().length;
  return n <= 22 ? 6.2 : n <= 32 ? 5 : n <= 44 ? 4 : 3.2;
}

export function courseTitleSize(title: string): number {
  const n = title.trim().length;
  return n <= 36 ? 2.85 : n <= 60 ? 2.3 : 1.9;
}
