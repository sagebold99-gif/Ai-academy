import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import type { Course, CourseModule, Lesson } from "@/lib/database.types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

export type BuilderLesson = Pick<Lesson, "id" | "slug" | "title" | "kind" | "duration_minutes" | "is_preview" | "position" | "module_id">;
export type BuilderModule = CourseModule & { lessons: BuilderLesson[] };
export type BuilderCourse = Course & { modules: BuilderModule[]; lessonCount: number; hasEnrollments: boolean };

/**
 * Loads a course for the builder. Signed-in instructor/admin only, and only a course this
 * person may edit (admin, or the course's own instructor). Everything else is /forbidden.
 */
export const getEditableCourse = cache(async (id: string): Promise<BuilderCourse> => {
  await requireRole(["instructor", "admin"], `/instructor/courses/${id}`);
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const [{ data: course }, { data: canEdit }] = await Promise.all([
    supabase.from("courses").select("*").eq("id", id).maybeSingle(),
    supabase.rpc("can_edit_course", { _course_id: id }),
  ]);
  if (!course) notFound();
  if (!canEdit) redirect("/forbidden");
  const [{ data: modules }, { data: lessons }, { data: hasEnrollments }] = await Promise.all([
    supabase.from("course_modules").select("*").eq("course_id", id).order("position"),
    supabase
      .from("lessons")
      .select("id, slug, title, kind, duration_minutes, is_preview, position, module_id")
      .eq("course_id", id)
      .order("position"),
    supabase.rpc("course_has_enrollments", { _course_id: id }),
  ]);
  const byModule = new Map<string, BuilderLesson[]>();
  for (const l of lessons ?? []) byModule.set(l.module_id, [...(byModule.get(l.module_id) ?? []), l]);
  return {
    ...course,
    modules: (modules ?? []).map((m) => ({ ...m, lessons: byModule.get(m.id) ?? [] })),
    lessonCount: (lessons ?? []).length,
    hasEnrollments: !!hasEnrollments,
  };
});
