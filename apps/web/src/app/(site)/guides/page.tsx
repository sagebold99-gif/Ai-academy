import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getGuides } from "@/lib/guides";
import { formatDay } from "@/lib/locale";
import { JsonLd, OG_BASE, SITE_OG_IMAGE, breadcrumbLd } from "@/lib/seo";

const DESCRIPTION = "Long-form guides on building AI systems, written from first-hand work by the Ship AI Academy instructor.";

export const metadata: Metadata = {
  title: "Guides",
  description: DESCRIPTION,
  alternates: { canonical: "/guides" },
  openGraph: { ...OG_BASE, title: "Guides", description: DESCRIPTION, url: "/guides", images: [SITE_OG_IMAGE] },
};

/**
 * The list of guides, newest first (docs/guides.md). Until the first guide is published this page does not
 * exist: it answers 404, the sitemap leaves it out and nothing links here.
 */
export default function GuidesPage() {
  const guides = getGuides();
  if (guides.length === 0) notFound();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Guides", path: "/guides" }])} />
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Guides</h1>
        <p className="mt-1 text-muted-foreground">Longer articles on building AI systems, written from first-hand work.</p>
      </div>
      <ul className="flex flex-col gap-4">
        {guides.map((g) => (
          <li key={g.slug}>
            <Link href={`/guides/${encodeURIComponent(g.slug)}`}
              className="group flex flex-col gap-2 rounded-xl border border-border bg-card p-5 shadow-xs transition-all hover:shadow-lg hover:shadow-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <h2 className="text-lg font-semibold leading-snug tracking-tight group-hover:text-primary">{g.title}</h2>
              <p className="text-sm text-muted-foreground">{g.description}</p>
              <p className="text-xs text-muted-foreground"><time dateTime={g.date}>{formatDay(g.date, "long")}</time></p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
