import path from "node:path";
import type { NextConfig } from "next";

// The public site address is a build argument (apps/web/Dockerfile). Behind the Cloudflare Worker on the academy's
// own domain (docs/custom-domain.md), server actions arrive with that domain as their Origin while Cloud Run sees its
// own run.app host. The Worker forwards the domain in x-forwarded-host, which Next.js already checks; listing the
// site's host here as well keeps actions working if a proxy in between rewrites that header.
function siteHost(): string | undefined {
  try {
    return process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).host : undefined;
  } catch {
    return undefined;
  }
}
const actionOrigins = [siteHost()].filter((h): h is string => !!h && !h.startsWith("localhost"));

const nextConfig: NextConfig = {
  // Self-hostable: `node .next/standalone/apps/web/server.js` inside Docker (see apps/web/Dockerfile).
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../../"),
  // One package per line, so two PRs that each add one don't edit the same line.
  serverExternalPackages: [
    // The certificate PDF reads its fonts from disk at run time (src/lib/lms/certificate-pdf.ts).
    "pdfkit",
    "fontkit",
    // The sandbox client is only loaded when a coding answer is marked (src/lib/coding/sandbox.ts).
    "@vercel/sandbox",
  ],
  // Guides are markdown files read from disk (src/lib/guides.ts, docs/guides.md): by the two guide routes and the sitemap.
  outputFileTracingIncludes: {
    "/certificates/*": ["./src/assets/fonts/*.ttf"],
    "/certificates/*/pdf": ["./src/assets/fonts/*.ttf"],
    "/guides": ["./content/guides/*.md"],
    "/guides/*": ["./content/guides/*.md"],
    "/sitemap.xml": ["./content/guides/*.md"],
  },
  cacheComponents: true,
  poweredByHeader: false,
  ...(actionOrigins.length ? { experimental: { serverActions: { allowedOrigins: actionOrigins } } } : {}),
  // Safe defaults for every page. A full script CSP needs nonces (Razorpay checkout, YouTube embeds), so only the
  // directives that can't break the app are set here.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
