import type { MetadataRoute } from "next";
import { publicEnv } from "@/lib/env";
import { getGuides } from "@/lib/guides";
import { getCatalog } from "@/lib/lms/catalog";

/** Public pages that never change address. Signed-in areas stay out, as in robots.ts. */
const STATIC_PATHS = ["/", "/courses", "/news", "/careers", "/playground", "/practice", "/contact", "/newsletter", "/privacy", "/terms", "/refunds"];

/**
 * /sitemap.xml (docs/automation/live-ops.md, item A2). Lists the public pages, every published course, every
 * learning path and every published guide, so search engines find new pages without anyone submitting them.
 * While the site is invite-only (ALLOW_INDEXING is not "true", robots.txt closes the site) it lists nothing, so it
 * never advertises the site early. Test courses are left out, as in the catalogue.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (process.env.ALLOW_INDEXING !== "true") return [];
  const base = publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
  const pages: MetadataRoute.Sitemap = STATIC_PATHS.map((path) => ({
    url: `${base}${path === "/" ? "" : path}`,
    changeFrequency: path === "/news" ? "daily" : "weekly",
    priority: path === "/" ? 1 : 0.6,
  }));
  try {
    const { courses, paths } = await getCatalog();
    for (const c of courses) {
      pages.push({
        url: `${base}/courses/${c.slug}`,
        lastModified: c.updated_at ? new Date(c.updated_at) : undefined,
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }
    for (const p of paths) pages.push({ url: `${base}/paths/${p.slug}`, changeFrequency: "monthly", priority: 0.5 });
  } catch {
    // The database being away must not break the sitemap; the fixed pages are still worth listing.
  }
  try {
    // Guides (docs/guides.md): the list page and each published guide, only once there is at least one. Drafts never.
    const guides = getGuides();
    if (guides.length > 0) pages.push({ url: `${base}/guides`, changeFrequency: "weekly", priority: 0.6 });
    for (const g of guides) {
      pages.push({ url: `${base}/guides/${g.slug}`, lastModified: new Date(`${g.updated ?? g.date}T00:00:00Z`), changeFrequency: "monthly", priority: 0.7 });
    }
  } catch {
    // A guide file that can't be read fails the tests and the build first; it must not take the sitemap down.
  }
  return pages;
}
