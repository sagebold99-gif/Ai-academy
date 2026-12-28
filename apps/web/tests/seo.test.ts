import { afterEach, describe, expect, it } from "vitest";
import {
  COURSE_SEO_TITLES,
  META_DESCRIPTION_MAX,
  OG_BASE,
  SITE_OG_IMAGE,
  articleLd,
  breadcrumbLd,
  courseMetaDescription,
  courseSeoTitle,
  organizationLd,
  personLd,
} from "@/lib/seo";
import { SOCIAL_LINKS } from "@/lib/social";

const course = {
  title: "Shipping RAG to Production",
  subtitle: "Build, evaluate and run retrieval-augmented generation that holds up with real users and real data",
  level: "intermediate" as const,
  lesson_count: 20,
  module_count: 5,
  total_minutes: 14 * 60 + 20,
};

describe("course search titles", () => {
  it("uses the search title for a known course and keeps the course's own title for any other", () => {
    expect(courseSeoTitle({ slug: "machine-learning", title: "Machine Learning in Practice", price_paise: 3499900 })).toBe("Machine Learning Course for Engineers");
    expect(courseSeoTitle({ slug: "data-science", title: "Data Science", price_paise: 2499900 })).toBe("Data Science Course with Real Projects");
    expect(courseSeoTitle({ slug: "computer-vision", title: "Computer Vision in Practice", price_paise: 3999900 })).toBe("Computer Vision in Practice");
  });

  it("says Free only while the intro course costs nothing", () => {
    const intro = { slug: "intro-to-llm-engineering", title: "Intro to LLM Engineering" };
    expect(courseSeoTitle({ ...intro, price_paise: 0 })).toBe("Free LLM Engineering Course for Developers");
    expect(courseSeoTitle({ ...intro, price_paise: 49900 })).toBe("Intro to LLM Engineering");
  });

  it("names no price and stays short enough for a search result with the brand added", () => {
    for (const title of Object.values(COURSE_SEO_TITLES)) {
      expect(title).not.toMatch(/₹|rs\.?\s?\d|\d{4,}/i);
      expect(`${title} · Ship AI Academy`.length).toBeLessThanOrEqual(70);
    }
  });
});

describe("course meta description", () => {
  it("is the subtitle plus one sentence of facts from the course's own numbers", () => {
    const text = courseMetaDescription(course);
    expect(text).toBe(`${course.subtitle}. Self-paced intermediate course: 20 lessons, about 14 hours.`);
    expect(text.length).toBeGreaterThanOrEqual(140);
    expect(text.length).toBeLessThanOrEqual(META_DESCRIPTION_MAX);
  });

  it("uses the fullest sentence that fits", () => {
    const short = { ...course, subtitle: "Retrieval that holds up with real users." };
    expect(courseMetaDescription(short)).toBe(
      "Retrieval that holds up with real users. A self-paced intermediate course: 20 lessons in 5 modules, about 14 hours in total.",
    );
  });

  it("does not double the full stop and handles one lesson, one module and short courses", () => {
    const tiny = { ...course, subtitle: "A first look at agents.", level: "beginner" as const, lesson_count: 1, module_count: 1, total_minutes: 45 };
    expect(courseMetaDescription(tiny)).toBe("A first look at agents. A self-paced beginner course: 1 lesson in 1 module, 45 minutes in total.");
  });

  it("leaves out numbers the course doesn't have", () => {
    const empty = { ...course, subtitle: "Planned course", lesson_count: 0, module_count: 0, total_minutes: 0 };
    expect(courseMetaDescription(empty)).toBe("Planned course. A self-paced intermediate course.");
    const untimed = { ...empty, lesson_count: 12 };
    expect(courseMetaDescription(untimed)).toBe("Planned course. A self-paced intermediate course with 12 lessons.");
  });

  it("falls back to the title when there is no subtitle", () => {
    expect(courseMetaDescription({ ...course, subtitle: null })).toMatch(/^Shipping RAG to Production\. A self-paced intermediate course: 20 lessons/);
    expect(courseMetaDescription({ ...course, subtitle: "   " })).toMatch(/^Shipping RAG to Production\. /);
  });

  it("never goes over the limit and never cuts a word or a sentence of facts in half", () => {
    const words = "production retrieval evaluation agents pipelines monitoring".split(" ");
    for (let n = 1; n <= 60; n++) {
      const subtitle = Array.from({ length: n }, (_, i) => words[i % words.length]).join(" ");
      const text = courseMetaDescription({ ...course, subtitle });
      expect(text.length).toBeLessThanOrEqual(META_DESCRIPTION_MAX);
      if (text.endsWith("…")) {
        // Clipped: only whole words of the subtitle, nothing else.
        const kept = text.slice(0, -1).split(" ");
        expect(subtitle.split(" ").slice(0, kept.length)).toEqual(kept);
      } else {
        expect(text.startsWith(`${subtitle}.`)).toBe(true);
        expect(text).toMatch(/\.$/);
      }
    }
  });

  it("states no price", () => {
    expect(courseMetaDescription(course)).not.toMatch(/₹|free|price/i);
  });
});

describe("structured data and link preview helpers", () => {
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
  });

  it("builds a breadcrumb trail with absolute addresses in order", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://shipaiacademy.com/";
    const ld = breadcrumbLd([{ name: "Home", path: "/" }, { name: "Courses", path: "/courses" }, { name: "Data Science", path: "/courses/data-science" }]);
    expect(ld["@type"]).toBe("BreadcrumbList");
    expect(ld.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Home", item: "https://shipaiacademy.com" },
      { "@type": "ListItem", position: 2, name: "Courses", item: "https://shipaiacademy.com/courses" },
      { "@type": "ListItem", position: 3, name: "Data Science", item: "https://shipaiacademy.com/courses/data-science" },
    ]);
  });

  it("describes a person with only what was saved", () => {
    expect(personLd({ name: "Asha Rao" })).toEqual({ "@type": "Person", name: "Asha Rao" });
    expect(personLd({ name: "Asha Rao", headline: null, link: null })).toEqual({ "@type": "Person", name: "Asha Rao" });
    expect(personLd({ name: "Asha Rao", headline: "AI engineer", link: "https://example.org/asha" })).toEqual({
      "@type": "Person", name: "Asha Rao", description: "AI engineer", sameAs: ["https://example.org/asha"],
    });
  });

  it("marks a guide up as an article with its dates, author and publisher", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://shipaiacademy.com";
    const guide = { slug: "evaluating-rag-answers", title: "Evaluating RAG answers", description: "How to tell a good answer from a lucky one.", date: "2027-01-15", updated: null };
    const ld = articleLd(guide, "Asha Rao");
    expect(ld).toMatchObject({
      "@type": "Article",
      headline: "Evaluating RAG answers",
      datePublished: "2027-01-15",
      dateModified: "2027-01-15",
      url: "https://shipaiacademy.com/guides/evaluating-rag-answers",
      author: { "@type": "Person", name: "Asha Rao" },
      publisher: { "@type": "Organization", name: "Ship AI Academy" },
    });
    expect(articleLd({ ...guide, updated: "2027-02-01" }, "Asha Rao").dateModified).toBe("2027-02-01");
  });

  it("keeps the site name, type, locale and a sized preview image for pages that set their own Open Graph tags", () => {
    expect(OG_BASE).toEqual({ siteName: "Ship AI Academy", type: "website", locale: "en_IN" });
    expect(SITE_OG_IMAGE).toMatchObject({ url: "/opengraph-image", width: 1200, height: 630 });
    expect(SITE_OG_IMAGE.alt).toContain("Ship AI Academy");
  });
});

describe("social accounts", () => {
  it("tells Google which accounts are the academy's, the same ones the site links to", () => {
    expect(organizationLd().sameAs).toEqual(SOCIAL_LINKS.map((s) => s.url));
    expect(organizationLd().sameAs).toContain("https://www.youtube.com/@shipaiacademy");
  });

  it("lists each account once, as a plain https address that ends in its handle", () => {
    expect(new Set(SOCIAL_LINKS.map((s) => s.url)).size).toBe(SOCIAL_LINKS.length);
    for (const { url, handle } of SOCIAL_LINKS) {
      expect(url).toMatch(/^https:\/\/[^?#]+$/);
      expect(url.replace(/\/$/, "").endsWith(handle.replace(/^@/, ""))).toBe(true);
    }
  });
});
