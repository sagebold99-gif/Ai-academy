import { SOCIAL_LINKS } from "@/lib/social";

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
  return {
    "@type": "Organization",
    name: SITE_NAME,
    alternateName: SITE_ALT_NAMES,
    url: siteUrl(),
    logo: `${siteUrl()}/brand/prompt-sail-tile-512.png`,
    sameAs: SOCIAL_LINKS.map((s) => s.url),
  };
}

/**
 * Link preview basics. A page that sets its own `openGraph` replaces the root layout's whole object (Next.js merges
 * metadata one level deep), so every such page spreads this in to keep the site name, type and locale.
 */
export const OG_BASE = { siteName: SITE_NAME, type: "website", locale: "en_IN" } as const;

/** Alt text of the site-wide preview image (app/opengraph-image.tsx). */
export const SITE_OG_ALT = `${SITE_NAME}: applied AI engineering courses`;

/**
 * The site-wide preview image, for pages that set their own `openGraph` and have no image file of their own.
 * Without it those pages lose `og:image` for the same reason as above. Relative, so metadataBase makes it absolute.
 */
export const SITE_OG_IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: SITE_OG_ALT, type: "image/png" } as const;

/** The course that is free to start. Its search title says "Free", so that title is used only while its price is 0. */
export const FREE_COURSE_SLUG = "intro-to-llm-engineering";

/**
 * Titles for search results, by course slug. They say what the course is in the words people search for.
 * Only the page's <title> uses them; the course keeps its own name in the heading and everywhere else.
 */
export const COURSE_SEO_TITLES: Record<string, string> = {
  [FREE_COURSE_SLUG]: "Free LLM Engineering Course for Developers",
  "shipping-rag-to-production": "Production RAG Course: Shipping RAG to Production",
  "agentic-system-design": "Agentic AI System Design Course for Engineers",
  "forward-deployed-ai-engineer": "Forward Deployed AI Engineer Course (FDE)",
  "data-science": "Data Science Course with Real Projects",
  "machine-learning": "Machine Learning Course for Engineers",
};

/** The <title> of a course page: the search title above, or the course's own title when there is none. */
export function courseSeoTitle(course: { slug: string; title: string; price_paise: number }): string {
  if (course.slug === FREE_COURSE_SLUG && course.price_paise !== 0) return course.title;
  return COURSE_SEO_TITLES[course.slug] ?? course.title;
}

/** Search engines show about this many characters of a description. */
export const META_DESCRIPTION_MAX = 160;

type DescribedCourse = {
  title: string;
  subtitle: string | null;
  level: "beginner" | "intermediate" | "advanced";
  lesson_count: number;
  module_count: number;
  total_minutes: number;
};

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "about 14 hours", "45 minutes". Null when the course has no timed lessons yet. */
function lengthPhrase(minutes: number): string | null {
  if (minutes <= 0) return null;
  if (minutes < 60) return count(minutes, "minute");
  return `about ${count(Math.round(minutes / 60), "hour")}`;
}

/** Cuts at a word boundary and ends with "…"; text that already fits comes back unchanged. */
function clipWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/**
 * Meta description of a course page, built only from the course's own data: its subtitle, then one sentence of
 * facts the page also shows (self-paced, level, lessons, modules, length). It picks the fullest sentence that keeps
 * the whole text within 160 characters, so nothing is cut mid-word. Every course has a self-paced plan
 * (src/lib/lms/tiers.ts), so "self-paced" is always true.
 */
export function courseMetaDescription(course: DescribedCourse): string {
  const lead = sentence((course.subtitle ?? "").trim() || course.title.trim());
  const level = course.level;
  const lessons = course.lesson_count > 0 ? count(course.lesson_count, "lesson") : null;
  const modules = course.module_count > 0 ? count(course.module_count, "module") : null;
  const length = lengthPhrase(course.total_minutes);
  // Fullest first. A sentence is offered only when the course has every number it mentions.
  const facts = [
    lessons && modules && length && `A self-paced ${level} course: ${lessons} in ${modules}, ${length} in total.`,
    lessons && modules && length && `A self-paced ${level} course: ${lessons} in ${modules}, ${length}.`,
    lessons && length && `A self-paced ${level} course: ${lessons}, ${length} in total.`,
    lessons && length && `Self-paced ${level} course: ${lessons}, ${length}.`,
    lessons && `A self-paced ${level} course with ${lessons}.`,
    lessons && `Self-paced ${level} course, ${lessons}.`,
    `A self-paced ${level} course.`,
    `Self-paced ${level} course.`,
  ].filter((s): s is string => typeof s === "string");
  for (const fact of facts) {
    const text = `${lead} ${fact}`;
    if (text.length <= META_DESCRIPTION_MAX) return text;
  }
  return clipWords(lead, META_DESCRIPTION_MAX);
}

/** Breadcrumb trail for search results. Paths are site paths ("/" for home); the last one is the page itself. */
export function breadcrumbLd(trail: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((step, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: step.name,
      item: `${siteUrl()}${step.path === "/" ? "" : step.path}`,
    })),
  };
}

/** A person (course instructor, guide author). Only what is passed in: a name, and a headline or profile link if saved. */
export function personLd(person: { name: string; headline?: string | null; link?: string | null }) {
  return {
    "@type": "Person",
    name: person.name,
    ...(person.headline ? { description: person.headline } : {}),
    ...(person.link ? { sameAs: [person.link] } : {}),
  };
}

/** A guide as an article. `dateModified` is the day it was last updated, or the publishing day. */
export function articleLd(guide: { slug: string; title: string; description: string; date: string; updated: string | null }, author: string) {
  const url = `${siteUrl()}/guides/${guide.slug}`;
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    datePublished: guide.date,
    dateModified: guide.updated ?? guide.date,
    url,
    mainEntityOfPage: url,
    author: personLd({ name: author }),
    publisher: organizationLd(),
  };
}
