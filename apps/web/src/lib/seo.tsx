/**
 * The name search engines and link previews show for the site. Pages keep "AI Academy" in their own text;
 * this is the brand that matches the domain (shipaiacademy.com), so a search for it finds the site.
 * See docs/search-console.md.
 */
export const SITE_NAME = "Ship AI Academy";
export const SITE_ALT_NAMES = ["AI Academy", "shipaiacademy"];

/** Absolute site address, the same one metadataBase uses. */
export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");
}

/**
 * Structured data for Google (schema.org JSON-LD). `<` is escaped so text from the database can't close the
 * script tag early (Next.js JSON-LD guide).
 */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

/** The academy as an organization, used inside other structured data. */
export function organizationLd() {
  return { "@type": "Organization", name: SITE_NAME, alternateName: SITE_ALT_NAMES, url: siteUrl(), logo: `${siteUrl()}/brand/prompt-sail-tile-512.png` };
}
