"use server";
import { redirect } from "next/navigation";
import { refresh, updateTag } from "next/cache";
import { z } from "zod";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { tutorHourLimit } from "@/lib/ada/limits";
import { EXAM_PAUSE_TEXT, testInProgress } from "@/lib/ada/exam-lock";
import { createClient } from "@/lib/supabase/server";
import { CATALOG_TAG } from "@/lib/lms/catalog";
import {
  courseStatusSchema,
  hideResourceSchema,
  lessonCompleteSchema,
  lessonResourcesSchema,
  lessonViewSchema,
  quizSubmitSchema,
} from "@/lib/validation/lms";
import { askTutorSchema } from "@/lib/validation/ops";
import type { LessonResource } from "@/lib/database.types";
import { lessonResources, searchNow } from "@/lib/learn-more";
import { answerNow } from "@/lib/tutor-instant";
import { shareAnswerUrl } from "@/lib/share-links";

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120);

/** Free self-enrollment, then straight into the course. Paid courses are rejected by the RPC and go through /checkout. */
export const enrollCourse = action({ schema: z.object({ courseId: z.uuid(), courseSlug: slug }) }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("enroll_free", { _course_id: input.courseId });
  if (error) return { status: "error", message: error.message === "payment required" ? "This course needs a purchase. Use Buy now on the course page." : dbErrorMessage(error) };
  redirect(`/learn/${input.courseSlug}`);
});

export const enrollPath = action({ schema: z.object({ pathId: z.uuid(), firstCourseSlug: slug }) }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("enroll_path_free", { _path_id: input.pathId });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  redirect(`/learn/${input.firstCourseSlug}`);
});

export const setLessonComplete = action({ schema: lessonCompleteSchema }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_lesson_complete", { _lesson_id: input.lessonId, _completed: input.completed });
  if (error) return { status: "error", message: error.code === "42501" ? error.message : dbErrorMessage(error) };
  refresh();
  return { status: "ok", message: input.completed ? "Marked complete" : "Marked incomplete" };
});

/** Fire-and-forget from the player: last viewed + video resume position. Never refreshes the page. */
export const recordLessonView = action({ schema: lessonViewSchema }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_lesson_view", { _lesson_id: input.lessonId, _position_seconds: input.position });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  return { status: "ok" };
});

export type QuizResult = {
  score: number;
  max_score: number;
  passed: boolean;
  pass_pct: number;
  replayed: boolean;
  results: { question_id: string; correct: boolean; selected: string[]; correct_option_ids: string[]; explanation: string | null }[];
};

export const submitQuiz = action({ schema: quizSubmitSchema, rateLimit: LIMITS.submit }, async (input) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_quiz", {
    _lesson_id: input.lessonId,
    _answers: input.answers,
    _idempotency_key: input.idempotencyKey,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  refresh();
  return { status: "ok", data: data as unknown as QuizResult };
});

export const setCourseStatus = action({ schema: courseStatusSchema, roles: ["admin", "instructor"] }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("staff_set_course_status", { _course_id: input.courseId, _status: input.status });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  updateTag(CATALOG_TAG);
  return { status: "ok", message: `Course ${input.status}` };
});

/** Agent team S4: a learner's question for the tutor. The RPC checks enrollment, the daily limit and that the tutor is on. */
export const askTutor = action({ schema: askTutorSchema, rateLimit: [LIMITS.submit, tutorHourLimit()] }, async ({ lessonId, question }, user) => {
  // The lesson tutor is Ada too, so she is off here during the learner's own exam or timed coding test.
  if (user && (await testInProgress(user.id))) return { status: "error", message: EXAM_PAUSE_TEXT };
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("learn_ask", { _lesson: lessonId, _question: question });
  if (error) {
    const known = ["42501", "55000", "54000", "23514"].includes(error.code ?? "");
    return { status: "error", message: known ? error.message : dbErrorMessage(error) };
  }
  // Instant tutor: answers now through the LLM hub's private route when it is set up; otherwise the worker answers.
  const instant = typeof id === "string" ? await answerNow(id) : "queued";
  refresh();
  if (instant === "answered") return { status: "ok", message: "Answered below." };
  if (instant === "review") return { status: "ok", message: "A teacher will check the answer first. You'll get an email when it's ready." };
  return { status: "ok", message: "Sent. You'll get an email when the answer is ready." };
});

export type LearnMoreResult = { items: LessonResource[]; state: string };

/**
 * "More ways to learn this": saves how they like to learn, and finds web resources of that kind for the lesson. The
 * RPC checks they may open the lesson and the daily limit; the first ask runs the search now, later ones read the list.
 */
export const findLessonResources = action<typeof lessonResourcesSchema, LearnMoreResult>(
  { schema: lessonResourcesSchema, rateLimit: LIMITS.submit },
  async ({ lessonId, kind }) => {
    const supabase = await createClient();
    const args = { _lesson: lessonId, _kind: kind };
    let { data: state, error } = await supabase.rpc("learn_find_resources", args);
    if (error) return { status: "error", message: ["42501", "55000", "22023"].includes(error.code) ? error.message : dbErrorMessage(error) };
    await supabase.rpc("learn_set_style", { _style: kind });
    if (state === "looking") {
      await searchNow();
      ({ data: state, error } = await supabase.rpc("learn_find_resources", args));
    }
    const items = ((await lessonResources(supabase, lessonId)) ?? []).filter((r) => r.kind === kind);
    return { status: "ok", data: { items, state: items.length ? "ready" : error || !state ? "none" : state } };
  },
);

/** Takes one web resource off a lesson for everyone. It is never added again. */
export const hideLessonResource = action({ schema: hideResourceSchema, roles: ["admin"] }, async ({ resourceId }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("learn_hide_resource", { _id: resourceId });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  refresh();
  return { status: "ok", message: "Removed" };
});

const shareTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * A link to one of the learner's own tutor answers (migration 20270101000000). The database copies the question and
 * answer, so the shared text is always what the tutor wrote. Sharing the same answer again gives back the same link.
 */
export const shareTutorAnswer = action(
  { schema: z.object({ questionId: z.uuid() }), rateLimit: LIMITS.share },
  async ({ questionId }) => {
    const supabase = await createClient();
    const { data: token, error } = await supabase.rpc("learn_share_answer", { _question: questionId });
    if (error || !shareTokenSchema.safeParse(token).success) {
      return { status: "error", message: error?.code === "P0002" ? "Only your own answered questions can be shared." : dbErrorMessage(error) };
    }
    return { status: "ok", message: "Link copied", data: { url: shareAnswerUrl(token!), token: token! } };
  },
);

/** Stops a shared link working. */
export const stopSharingAnswer = action(
  { schema: z.object({ token: shareTokenSchema }), rateLimit: LIMITS.share },
  async ({ token }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("learn_revoke_shared_answer", { _token: token });
    if (error) return { status: "error", message: dbErrorMessage(error) };
    return { status: "ok", message: "Link turned off" };
  },
);
