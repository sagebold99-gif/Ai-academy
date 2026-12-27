import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { PostgrestClient } from "@supabase/postgrest-js";
import { publicEnv } from "@/lib/env";
import { isTestCourse } from "@/lib/lms/format";
import type { Course, CourseModule, CoursePublicExtras, Database, LearningPath, Lesson, SiteLiveSummary } from "@/lib/database.types";

/**
 * Public catalog reads. Session-less (anon key) so results are identical for every visitor and can be
 * shared through the Next cache ("use cache"); RLS still limits anon to published rows.
 * Invalidate with updateTag(CATALOG_TAG) after any catalog mutation.
 */
export const CATALOG_TAG = "catalog";

/**
 * Bare PostgREST client: no auth module, so no session timers / Date.now() during prerender,
 * and nothing user-specific can leak into a shared cache entry.
 */
function anon() {
  const key = publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return new PostgrestClient<Database>(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/rest/v1`, {
    headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) },
  });
}

export type CourseCard = Course & { lesson_count: number; total_minutes: number; module_count: number };
export type LessonMeta = Pick<Lesson, "id" | "slug" | "title" | "kind" | "duration_minutes" | "is_preview" | "position" | "module_id" | "pass_pct"> & {
  /** The lesson has a video on top of its text (set from course_video_lessons; false when that is unavailable). */
  has_video?: boolean;
};
export type CurriculumModule = CourseModule & { lessons: LessonMeta[] };
export type CourseDetail = CourseCard & { modules: CurriculumModule[]; paths: Pick<LearningPath, "slug" | "title">[] };
export type PathDetail = LearningPath & { courses: CourseCard[] };

function unwrap<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(`catalog query failed: ${r.error.message}`);
  return r.data as T;
}

async function withStats(courses: Course[]): Promise<CourseCard[]> {
  if (courses.length === 0) return [];
  const stats = unwrap(await anon().from("course_stats").select("*").in("course_id", courses.map((c) => c.id)));
  const byId = new Map(stats.map((s) => [s.course_id, s]));
  return courses.map((c) => ({
    ...c,
    lesson_count: byId.get(c.id)?.lesson_count ?? 0,
    total_minutes: byId.get(c.id)?.total_minutes ?? 0,
    module_count: byId.get(c.id)?.module_count ?? 0,
  }));
}

export { isTestCourse };

export async function getCatalog(): Promise<{ paths: PathDetail[]; courses: CourseCard[] }> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_TAG);
  const db = anon();
  const [paths, courses, links] = await Promise.all([
    db.from("learning_paths").select("*").order("position").then(unwrap),
    db.from("courses").select("*").order("published_at", { ascending: true }).then(unwrap),
    db.from("learning_path_courses").select("*").order("position").then(unwrap),
  ]);
  const cards = await withStats(courses.filter((c) => !isTestCourse(c)));
  const byId = new Map(cards.map((c) => [c.id, c]));
  return {
    courses: cards,
    paths: paths.map((p) => ({
      ...p,
      courses: links.filter((l) => l.path_id === p.id).map((l) => byId.get(l.course_id)).filter((c): c is CourseCard => !!c),
    })),
  };
}

export async function getPath(slug: string): Promise<PathDetail | null> {
  const { paths } = await getCatalog();
  return paths.find((p) => p.slug === slug) ?? null;
}

export async function getCourse(slug: string): Promise<CourseDetail | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_TAG);
  const db = anon();
  const { data: course, error } = await db.from("courses").select("*").eq("slug", slug).maybeSingle();
  if (error) throw new Error(`catalog query failed: ${error.message}`);
  if (!course) return null;
  const [modules, lessons, links, [card], videoIds] = await Promise.all([
    db.from("course_modules").select("*").eq("course_id", course.id).order("position").then(unwrap),
    db.from("lessons").select("id, slug, title, kind, duration_minutes, is_preview, position, module_id, pass_pct")
      .eq("course_id", course.id).order("position").then(unwrap),
    db.from("learning_path_courses").select("learning_paths(slug, title)").eq("course_id", course.id).then(unwrap),
    withStats([course]),
    lessonsWithVideo(course.id),
  ]);
  return {
    ...card,
    modules: modules.map((m) => ({
      ...m,
      lessons: lessons.filter((l) => l.module_id === m.id).map((l) => ({ ...l, has_video: l.kind === "video" || videoIds.has(l.id) })),
    })),
    paths: links.flatMap((l) => (l.learning_paths ? [l.learning_paths] : [])),
  };
}

/** Ids of lessons that carry a video. Empty (labels fall back to the lesson kind) if the function is missing or fails. */
async function lessonsWithVideo(courseId: string): Promise<Set<string>> {
  const { data, error } = await anon().rpc("course_video_lessons", { _course_id: courseId });
  if (error || !Array.isArray(data)) return new Set();
  return new Set((data as unknown[]).map(String));
}

const NO_EXTRAS: CoursePublicExtras = { instructor: null, review_count: 0, rating_avg: null, reviews: [], next_live: null };

/**
 * Instructor profile, approved reviews and the next live class for a course page. Shows nothing (rather than
 * failing the page) when the database doesn't have migration 20261224600000 yet or the read fails.
 */
export async function getCourseExtras(courseId: string): Promise<CoursePublicExtras> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_TAG);
  const { data, error } = await anon().rpc("course_public_extras", { _course_id: courseId });
  if (error || !data) return NO_EXTRAS;
  const x = data as Partial<CoursePublicExtras>;
  return {
    instructor: x.instructor ?? null,
    review_count: Number(x.review_count ?? 0),
    rating_avg: x.rating_avg == null ? null : Number(x.rating_avg),
    reviews: Array.isArray(x.reviews) ? x.reviews : [],
    next_live: x.next_live ?? null,
  };
}

/** Live classes scheduled soon, so marketing copy mentions them only while one exists. Zero on any failure. */
export async function getSiteLive(): Promise<SiteLiveSummary> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOG_TAG);
  const { data, error } = await anon().rpc("site_live_summary");
  if (error || !data) return { upcoming: 0, next_starts_at: null };
  const x = data as Partial<SiteLiveSummary>;
  return { upcoming: Number(x.upcoming ?? 0), next_starts_at: x.next_starts_at ?? null };
}

/** Flattened lesson order across modules: drives prev/next and "continue". */
export function lessonOrder(course: CourseDetail): (LessonMeta & { moduleTitle: string })[] {
  return course.modules.flatMap((m) => m.lessons.map((l) => ({ ...l, moduleTitle: m.title })));
}
