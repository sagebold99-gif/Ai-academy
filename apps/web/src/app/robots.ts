import type { MetadataRoute } from "next";

/** Signed-in areas, sign-in plumbing and the API: never worth crawling. */
const PRIVATE_PATHS = ["/admin", "/affiliate", "/api/", "/auth/", "/checkout", "/dashboard", "/instructor", "/learn", "/login", "/profile"];

/**
 * robots.txt. The academy runs invite-only for now, so search engines are asked to stay out of the whole site
 * unless ALLOW_INDEXING is "true" (set it in Vercel when the public launch comes). Private paths stay closed either way.
 */
export default function robots(): MetadataRoute.Robots {
  if (process.env.ALLOW_INDEXING !== "true") {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return { rules: { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS } };
}
