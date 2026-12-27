import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GUIDE_AUTHOR, NO_GUIDES_PARAM, getGuide, getGuides } from "@/lib/guides";
import { getCatalog } from "@/lib/lms/catalog";
import { formatDay } from "@/lib/locale";
import { FREE_COURSE_SLUG, JsonLd, OG_BASE, SITE_OG_IMAGE, articleLd } from "@/lib/seo";

/**
 * Every published guide is built ahead of time. Next.js needs at least one value here, so while there are no
 * guides it gets one that no guide can have, and the page answers "not found" for it.
 */
export function generateStaticParams() {
  const guides = getGuides();
  return guides.length > 0 ? guides.map((g) => ({ slug: g.slug })) : [{ slug: NO_GUIDES_PARAM }];
}

export async function generateMetadata({ params }: PageProps<"/guides/[slug]">): Promise<Metadata> {
  const guide = getGuide((await params).slug);
  if (!guide) return { title: "Guide not found" };
  const url = `/guides/${guide.slug}`;
  return {
    title: guide.title,
    description: guide.description,
    alternates: { canonical: url },
    authors: [{ name: GUIDE_AUTHOR }],
    openGraph: {
      ...OG_BASE,
      type: "article",
      title: guide.title,
      description: guide.description,
      url,
      publishedTime: guide.date,
      modifiedTime: guide.updated ?? guide.date,
      authors: [GUIDE_AUTHOR],
      images: [SITE_OG_IMAGE],
    },
  };
}

/**
 * Where to go next: the course the guide belongs to (front-matter `course`), then the free course. Titles and
 * "free" come from the catalogue, never from the guide, so a renamed, unpublished or repriced course is never
 * described wrongly. If the catalogue can't be read, only the link to all courses is shown.
 */
async function NextCourses({ course }: { course: string | null }) {
  const catalog = await getCatalog().catch(() => null);
  const find = (slug: string | null) => catalog?.courses.find((c) => c.slug === slug);
  const related = find(course);
  const starter = find(FREE_COURSE_SLUG);
  const links = [
    related && { slug: related.slug, label: "Related course", title: related.title },
    starter && starter.slug !== related?.slug && { slug: starter.slug, label: starter.price_paise === 0 ? "Free course" : "Start here", title: starter.title },
  ].filter((l): l is { slug: string; label: string; title: string } => !!l);
  return (
    <aside className="mt-12 rounded-2xl border border-border bg-card p-6">
      <h2 className="mb-3 text-lg font-semibold tracking-tight">Keep learning</h2>
      <ul className="flex flex-col gap-2">
        {links.map((l) => (
          <li key={l.slug}>
            <Link href={`/courses/${l.slug}`} className="group inline-flex flex-wrap items-center gap-x-2 text-sm">
              <span className="text-muted-foreground">{l.label}:</span>
              <span className="inline-flex items-center gap-1 font-medium text-primary group-hover:underline">{l.title} <ArrowRight className="size-4" /></span>
            </Link>
          </li>
        ))}
        <li>
          <Link href="/courses" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            All courses <ArrowRight className="size-4" />
          </Link>
        </li>
      </ul>
    </aside>
  );
}

export default async function GuidePage({ params }: PageProps<"/guides/[slug]">) {
  const guide = getGuide((await params).slug);
  if (!guide) notFound();
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <JsonLd data={articleLd(guide, GUIDE_AUTHOR)} />
      <Link href="/guides" className="text-sm font-medium text-primary hover:underline">Guides</Link>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{guide.title}</h1>
      <p className="mt-3 text-sm text-muted-foreground">
        By {GUIDE_AUTHOR} · <time dateTime={guide.date}>{formatDay(guide.date, "long")}</time>
        {guide.updated && guide.updated !== guide.date && (
          <> · Updated <time dateTime={guide.updated}>{formatDay(guide.updated, "long")}</time></>
        )}
      </p>
      <div className="mt-8">
        <Markdown>{guide.body}</Markdown>
      </div>
      <NextCourses course={guide.course} />
    </article>
  );
}
