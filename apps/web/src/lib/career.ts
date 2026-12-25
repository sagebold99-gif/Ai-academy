import "server-only";
import { getSessionUser } from "@/lib/auth/dal";
import type { CareerSkills, SkillCheckOpen, SkillCheckResult, SkillCheckTotals } from "@/lib/database.types";
import { getCourse } from "@/lib/lms/catalog";
import { getCourseProgress } from "@/lib/lms/learner";
import { createClient } from "@/lib/supabase/server";

/** Reads for the soft-skills track. A learner's results come only from functions that return the caller's own rows. */

const CLOSED: CareerSkills = { open: false, skills: [] };

/** Closed when the migration isn't there yet, so the career page never breaks. */
export async function getCareerSkills(): Promise<CareerSkills> {
  const { data, error } = await (await createClient()).rpc("career_skills_public");
  return error || !data ? CLOSED : (data as CareerSkills);
}

export async function getMySkillCheck(): Promise<{ open: SkillCheckOpen | null; result: SkillCheckResult | null }> {
  const supabase = await createClient();
  const [open, result] = await Promise.all([supabase.rpc("skill_check_open"), supabase.rpc("skill_check_result")]);
  if (open.error || result.error) throw new Error("Failed to load the skill check");
  return { open: open.data as SkillCheckOpen | null, result: result.data as SkillCheckResult | null };
}

export async function getSkillTotals(): Promise<SkillCheckTotals | null> {
  const { data, error } = await (await createClient()).rpc("skill_check_totals");
  return error ? null : (data as SkillCheckTotals);
}

export type SkillModule = { done: number; total: number; href: string };

/** Lessons finished in the module that each skill's first lesson belongs to, by skill slug. */
export async function getSkillModules(skills: { slug: string; course_slug: string | null; lesson_slug: string | null }[]): Promise<Map<string, SkillModule>> {
  const out = new Map<string, SkillModule>();
  for (const courseSlug of new Set(skills.map((s) => s.course_slug))) {
    const course = courseSlug ? await getCourse(courseSlug) : null;
    if (!course) continue;
    const { progress } = await getCourseProgress(course.id);
    for (const s of skills.filter((x) => x.course_slug === courseSlug)) {
      const mod = course.modules.find((m) => m.lessons.some((l) => l.slug === s.lesson_slug));
      if (!mod) continue;
      const next = mod.lessons.find((l) => !progress.get(l.id)?.completed_at) ?? mod.lessons[0];
      out.set(s.slug, {
        done: mod.lessons.filter((l) => progress.get(l.id)?.completed_at).length,
        total: mod.lessons.length,
        href: `/learn/${course.slug}/${next.slug}`,
      });
    }
  }
  return out;
}

/** 1:1 sessions belong to the live cohort, so the career page offers them only to people who can book one. */
export async function canBookSession(): Promise<boolean> {
  if (!(await getSessionUser())) return false;
  const { data, error } = await (await createClient()).rpc("session_request_mine");
  return !error && (data as { eligible?: boolean } | null)?.eligible === true;
}
