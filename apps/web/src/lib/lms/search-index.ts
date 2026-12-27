import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { CATALOG_TAG, getCatalog, getCourse } from "@/lib/lms/catalog";
import type { SearchIndex } from "@/lib/command-palette";

/**
 * The command palette's index: published, non-test courses with module and lesson titles and slugs. Built from the
 * public catalog reads (anon key, RLS limits them to published rows), so it holds nothing a visitor can't already see
 * on a course page. No lesson content, video links or anything per user.
 */
export async function getSearchIndex(): Promise<SearchIndex> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_TAG);
  const { courses } = await getCatalog();
  const details = await Promise.all(courses.map((c) => getCourse(c.slug)));
  return {
    courses: details.flatMap((d) => (d ? [{
      slug: d.slug,
      title: d.title,
      modules: d.modules.map((m) => ({ title: m.title, lessons: m.lessons.map((l) => ({ slug: l.slug, title: l.title })) })),
    }] : [])),
  };
}
