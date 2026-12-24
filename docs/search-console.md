# Getting shipaiacademy.com into Google search

Status on 2026-12-24: the site does not show in Google because it asks search engines to stay out.

## Why it doesn't show

- `/robots.txt` on production says `Disallow: /` for every crawler. That is on purpose while the academy is
  invite-only: `apps/web/src/app/robots.ts` closes the whole site unless the Vercel variable `ALLOW_INDEXING` is `true`.
- `/sitemap.xml` is empty for the same reason (`apps/web/src/app/sitemap.ts`).
- `ALLOW_INDEXING` is not set on the Vercel project `ai-academy-prod`, so both stay closed.
- Nothing else blocks Google: Cloudflare bot fight mode and AI-bot blocking are off, `www.shipaiacademy.com`
  redirects (308) to `shipaiacademy.com`, and `NEXT_PUBLIC_SITE_URL` is `https://shipaiacademy.com`.

## Opening the site to search engines (launch step)

1. Set `ALLOW_INDEXING=true` (Production) on the Vercel project `ai-academy-prod`.
2. Redeploy production, since robots.txt and the sitemap are built with the deploy. `ALLOW_INDEXING` is part of the Turborepo build hash (turbo.json), so the redeploy rebuilds instead of reusing the cached closed robots.txt.
3. Check https://shipaiacademy.com/robots.txt shows `Allow: /` and https://shipaiacademy.com/sitemap.xml lists pages.

Signed-in areas (`/admin`, `/dashboard`, `/learn`, `/checkout`, ...) stay closed in robots.txt either way, and test
courses carry `noindex`.

## Canonical address

The root layout sets `metadataBase` from `NEXT_PUBLIC_SITE_URL`, so canonical links on every copy of the site
(including the old `ai-academy-prod.vercel.app` address) point to `https://shipaiacademy.com`. The home page and
`/courses`, `/careers`, every course page and every learning path page set their own canonical.

## Google Search Console (Rishi signs in)

1. Open https://search.google.com/search-console and sign in with the Google account that should own the site.
2. Pick **Domain** as the property type, type `shipaiacademy.com`, press Continue.
3. Copy the `google-site-verification=...` TXT value Google shows. Claude can add it in Cloudflare DNS
   (zone shipaiacademy.com, name `@`, type TXT), or add it at https://dash.cloudflare.com under DNS > Records.
4. Back in Search Console press **Verify**.
5. Open Sitemaps (https://search.google.com/search-console/sitemaps), enter `sitemap.xml`, press Submit.
6. Open URL inspection, paste `https://shipaiacademy.com/`, press **Request indexing**.

A new site usually takes a few days to two weeks to appear. Search `site:shipaiacademy.com` in Google to check.

## Done on 2026-12-25 (IST)

- `ALLOW_INDEXING=true` on Vercel production; turbo.json passes it to the build (PR #111). robots.txt allows `/` and keeps the
  signed-in areas closed; `/sitemap.xml` lists 13 pages.
- Domain property shipaiacademy.com verified in Search Console (Google's TXT record is in Cloudflare DNS) and
  `https://shipaiacademy.com/sitemap.xml` submitted. A Domain property needs the full sitemap address, not `sitemap.xml`.

## Brand name and structured data (2026-12-25)

- Search engines and link previews use the name **Ship AI Academy** (`apps/web/src/lib/seo.tsx`), which matches the
  domain. Page text still says "AI Academy"; only titles and metadata changed.
- The home page carries `WebSite` and `Organization` JSON-LD with that name (alternate names: AI Academy, shipaiacademy).
- Each published course page carries `Course` JSON-LD (name, description, provider). No price is included, so
  test prices never reach Google. Test courses get none.
- `app/opengraph-image.tsx` (and `twitter-image.tsx`) give every page a 1200×630 preview image.
- Check with Google's Rich Results Test (https://search.google.com/test/rich-results) on a course page after deploy.
