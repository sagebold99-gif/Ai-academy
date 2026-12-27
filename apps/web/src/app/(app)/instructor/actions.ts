"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { refresh, updateTag } from "next/cache";
import { action, dbErrorMessage } from "@/lib/action";
import type { ActionState } from "@/lib/action-state";
import { createClient } from "@/lib/supabase/server";
import { CATALOG_TAG } from "@/lib/lms/catalog";
import type { Json } from "@/lib/database.types";
import { LESSON_FILES_BUCKET, unusedLessonFiles } from "@/lib/lms/lesson-files";
import { LIVE_FILES_BUCKET } from "@/lib/lms/live-materials";
import {
  assignmentIdSchema,
  assignmentSchema,
  assignmentStatusSchema,
  audienceBatch,
  cohortTierSchema,
  courseDetailsSchema,
  courseIdOnly,
  createCourseSchema,
  examCreateSchema,
  examIdSchema,
  examSaveSchema,
  examStatusSchema,
  examUpdateSchema,
  gradingSchema,
  leaderboardToggleSchema,
  revokeCertificateSchema,
  gradeSchema,
  instructorProfileSchema,
  lessonCreateSchema,
  lessonIdSchema,
  lessonUpdateSchema,
  liveClassPrepSchema,
  liveIdSchema,
  liveMaterialAudienceSchema,
  liveMaterialFileSchema,
  liveMaterialIdSchema,
  liveMaterialLinkSchema,
  liveMaterialMoveSchema,
  liveRecordingSchema,
  liveSessionSchema,
  liveSessionUpdateSchema,
  liveStatusSchema,
  moduleCreateSchema,
  moduleIdSchema,
  moduleUpdateSchema,
  moveSchema,
  quizSaveSchema,
  toIso,
} from "@/lib/validation/builder";

/**
 * Builder actions. Every one runs through action(): signed in, instructor or admin, Zod-checked.
 * Ownership ("can this person edit this course?") is enforced by RLS and the staff_* RPCs,
 * so an instructor can never touch another instructor's course even with a forged form.
 */
const STAFF = ["instructor", "admin"] as const;

function changed(): void {
  updateTag(CATALOG_TAG); // public catalog pages are cached
  refresh();
}

function fail(error: { code?: string; message?: string } | null): ActionState<never> {
  return { status: "error", message: dbErrorMessage(error) };
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "") || "lesson"
  );
}

// ---------------------------------------------------------------- courses

export const createCourse = action({ schema: createCourseSchema, roles: STAFF }, async (input, user) => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("courses")
    .insert({ title: input.title, slug: input.slug, instructor_id: user!.id, instructor_name: user!.profile.full_name })
    .select("id")
    .single();
  if (error) return error.code === "23505" ? { status: "error", message: "That slug is taken", fieldErrors: { slug: ["That slug is taken"] } } : fail(error);
  redirect(`/instructor/courses/${data.id}`);
});

export const updateCourseDetails = action({ schema: courseDetailsSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { courseId, price_rupees, ...rest } = input;
  const { error, count } = await supabase
    .from("courses")
    .update({ ...rest, price_paise: Math.round(price_rupees * 100) }, { count: "exact" })
    .eq("id", courseId);
  if (error) return error.code === "23505" ? { status: "error", message: "That slug is taken", fieldErrors: { slug: ["That slug is taken"] } } : fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  changed();
  return { status: "ok", message: "Saved" };
});

/** "About the instructor" on the public course page. Separate from the details form, so the main save never depends on it. */
export const saveInstructorProfile = action({ schema: instructorProfileSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("staff_save_instructor_profile", {
    _course_id: input.courseId,
    _headline: input.headline,
    _bio: input.bio,
    _link_url: input.link_url,
  });
  if (error) {
    if (error.code === "PGRST202") return { status: "error", message: "The database update for instructor profiles isn't applied yet" };
    return fail(error);
  }
  changed();
  return { status: "ok", message: input.headline || input.bio || input.link_url ? "Saved. It shows on the course page." : "Cleared. Nothing shows on the course page." };
});

/** The live cohort tier: price, start date, seats and what's included. Separate from the details form on purpose. */
export const saveCohortTier = action({ schema: cohortTierSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("staff_save_cohort_tier", {
    _course_id: input.courseId,
    _price_paise: input.cohort_price_rupees == null ? null : Math.round(input.cohort_price_rupees * 100),
    _starts_on: input.cohort_starts_on,
    _seats: input.cohort_seats,
    _details: input.cohort_details,
  });
  if (error) {
    if (error.code === "PGRST202") return { status: "error", message: "The database update for course tiers isn't applied yet" };
    return fail(error);
  }
  changed();
  return { status: "ok", message: input.cohort_price_rupees == null ? "Cohort tier removed. Only the self-paced price shows." : "Saved. The course page shows both tiers." };
});

export const deleteCourse = action({ schema: courseIdOnly, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase.from("courses").delete({ count: "exact" }).eq("id", input.courseId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Only unpublished courses with no learners can be deleted" };
  changed();
  redirect("/instructor");
});

// ---------------------------------------------------------------- modules

export const addModule = action({ schema: moduleCreateSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.from("course_modules").insert({ course_id: input.courseId, title: input.title });
  if (error) return fail(error);
  changed();
  return { status: "ok", message: "Module added" };
});

export const updateModule = action({ schema: moduleUpdateSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("course_modules")
    .update({ title: input.title, summary: input.summary }, { count: "exact" })
    .eq("id", input.moduleId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  changed();
  return { status: "ok", message: "Saved" };
});

export const deleteModule = action({ schema: moduleIdSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase.from("course_modules").delete({ count: "exact" }).eq("id", input.moduleId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Unpublish the course before deleting modules" };
  changed();
  return { status: "ok", message: "Module deleted" };
});

export const moveModule = action({ schema: moveSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { data: mod } = await supabase.from("course_modules").select("course_id").eq("id", input.id).maybeSingle();
  if (!mod) return { status: "error", message: "Not found" };
  const { data: all } = await supabase.from("course_modules").select("id").eq("course_id", mod.course_id).order("position");
  const ids = (all ?? []).map((m) => m.id);
  const i = ids.indexOf(input.id);
  const j = input.direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return { status: "ok" };
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  const { error } = await supabase.rpc("staff_reorder_modules", { _course_id: mod.course_id, _module_ids: ids });
  if (error) return fail(error);
  changed();
  return { status: "ok" };
});

// ---------------------------------------------------------------- lessons

export const addLesson = action({ schema: lessonCreateSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { data: mod } = await supabase.from("course_modules").select("course_id").eq("id", input.moduleId).maybeSingle();
  if (!mod) return { status: "error", message: "Not found" };
  const base = slugify(input.title);
  for (let attempt = 0; attempt < 4; attempt++) {
    const slug = attempt === 0 ? base : `${base.slice(0, 54)}-${crypto.randomUUID().slice(0, 4)}`;
    const { data, error } = await supabase
      .from("lessons")
      .insert({ course_id: mod.course_id, module_id: input.moduleId, title: input.title, kind: input.kind, slug })
      .select("id")
      .single();
    if (!error) {
      changed();
      redirect(`/instructor/courses/${mod.course_id}/lessons/${data.id}`);
    }
    if (error.code !== "23505") return fail(error);
  }
  return { status: "error", message: "Could not pick a unique slug. Try another title." };
});

export const updateLesson = action({ schema: lessonUpdateSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { lessonId, video_provider, video_ref, body_md, resources, ...meta } = input;
  const { error, count } = await supabase.from("lessons").update(meta, { count: "exact" }).eq("id", lessonId);
  if (error) return error.code === "23505" ? { status: "error", message: "Another lesson in this course uses that slug", fieldErrors: { slug: ["Already used in this course"] } } : fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  const { error: cErr } = await supabase
    .from("lesson_content")
    .upsert({ lesson_id: lessonId, video_provider, video_ref, body_md, resources: resources as unknown as Json[], updated_at: new Date().toISOString() });
  if (cErr) return fail(cErr);
  // Uploads this lesson no longer lists. The save is done either way, so a problem here is left for the next save.
  const files = supabase.storage.from(LESSON_FILES_BUCKET);
  const { data: stored } = await files.list(lessonId, { limit: 200 });
  const unused = unusedLessonFiles(stored ?? [], resources, lessonId, Date.now());
  if (unused.length) await files.remove(unused);
  changed();
  return { status: "ok", message: "Lesson saved" };
});

export const deleteLesson = action({ schema: lessonIdSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { data: l } = await supabase.from("lessons").select("course_id").eq("id", input.lessonId).maybeSingle();
  // Files first (once the lesson is gone the storage rules let nobody delete them), but only when the lesson can go.
  const { data: allowed } = l ? await supabase.rpc("can_restructure_course", { _course_id: l.course_id }) : { data: false };
  if (allowed) {
    const files = supabase.storage.from(LESSON_FILES_BUCKET);
    const { data: stored } = await files.list(input.lessonId, { limit: 200 });
    if (stored?.length) {
      const { error: filesError } = await files.remove(stored.map((f) => `${input.lessonId}/${f.name}`));
      if (filesError) return { status: "error", message: "The lesson's files could not be deleted, so nothing else was. Try again." };
    }
  }
  const { error, count } = await supabase.from("lessons").delete({ count: "exact" }).eq("id", input.lessonId);
  if (error) return fail(error);
  if (!count || !l) return { status: "error", message: "Unpublish the course before deleting lessons" };
  changed();
  redirect(`/instructor/courses/${l.course_id}`);
});

export const moveLesson = action({ schema: moveSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { data: lesson } = await supabase.from("lessons").select("module_id").eq("id", input.id).maybeSingle();
  if (!lesson) return { status: "error", message: "Not found" };
  const { data: all } = await supabase.from("lessons").select("id").eq("module_id", lesson.module_id).order("position");
  const ids = (all ?? []).map((l) => l.id);
  const i = ids.indexOf(input.id);
  const j = input.direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return { status: "ok" };
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  const { error } = await supabase.rpc("staff_reorder_lessons", { _module_id: lesson.module_id, _lesson_ids: ids });
  if (error) return fail(error);
  changed();
  return { status: "ok" };
});

export const saveQuiz = action({ schema: quizSaveSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_save_quiz", {
    _lesson_id: input.lessonId,
    _questions: input.questions as unknown as Json,
  });
  if (error) return fail(error);
  changed();
  return { status: "ok", message: `Saved ${data} question${data === 1 ? "" : "s"}` };
});

// ---------------------------------------------------------------- live sessions

export const createLiveSession = action({ schema: liveSessionSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const batchId = audienceBatch(input.audience);
  const { error } = await supabase.from("live_sessions").insert({
    course_id: input.courseId,
    title: input.title,
    description: input.description,
    starts_at: toIso(input.starts_at, input.tz),
    duration_minutes: input.duration_minutes,
    provider: input.provider,
    join_url: input.join_url,
    // Sent only when it differs from the default, so scheduling keeps working before migration 20261226300000.
    ...(input.audience === "cohort" ? { audience: "cohort" } : {}),
    ...(batchId ? { batch_id: batchId } : {}),
    ...(input.topic ? { topic: input.topic } : {}),
  });
  if (error) return fail(error);
  refresh();
  return { status: "ok", message: "Session scheduled" };
});

/** Changes a class's title, time, meeting or agenda. Its notes and files stay. */
export const updateLiveSession = action({ schema: liveSessionUpdateSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("live_sessions")
    .update(
      {
        title: input.title,
        description: input.description,
        starts_at: toIso(input.starts_at, input.tz),
        duration_minutes: input.duration_minutes,
        provider: input.provider,
        join_url: input.join_url,
      },
      { count: "exact" },
    )
    .eq("id", input.sessionId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  refresh();
  return { status: "ok", message: "Class updated" };
});

export const setLiveRecording = action({ schema: liveRecordingSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("live_sessions")
    .update({ recording_url: input.recording_url }, { count: "exact" })
    .eq("id", input.sessionId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  refresh();
  return { status: "ok", message: "Recording saved" };
});

export const setLiveStatus = action({ schema: liveStatusSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase.from("live_sessions").update({ status: input.status }, { count: "exact" }).eq("id", input.sessionId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  refresh();
  return { status: "ok", message: input.status === "cancelled" ? "Session cancelled" : "Session restored" };
});

export const deleteLiveSession = action({ schema: liveIdSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  // Files first: once the class is gone, the storage rules no longer let anyone delete them. Someone who may not
  // manage the class deletes nothing here (the same rules), and the delete below answers "Forbidden".
  const { data: files } = await supabase.from("live_session_materials").select("storage_path").eq("session_id", input.sessionId);
  const paths = (files ?? []).map((f) => f.storage_path).filter((p): p is string => !!p);
  if (paths.length) {
    const { error: filesError } = await supabase.storage.from(LIVE_FILES_BUCKET).remove(paths);
    if (filesError) return { status: "error", message: "The class's files could not be deleted, so nothing else was. Try again." };
  }
  const { error, count } = await supabase.from("live_sessions").delete({ count: "exact" }).eq("id", input.sessionId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  refresh();
  return { status: "ok", message: "Session deleted" };
});

// ---------------------------------------------------------------- live class toolkit (migration 20261226900000)

export const saveLiveClassPrep = action({ schema: liveClassPrepSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("live_sessions")
    .update(
      {
        topic: input.topic,
        speaker_notes_md: input.speaker_notes_md,
        learner_notes_md: input.learner_notes_md,
        starter_code: input.starter_code,
      },
      { count: "exact" },
    )
    .eq("id", input.sessionId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  refresh();
  return { status: "ok", message: "Class plan saved" };
});

export const addLiveMaterialLink = action({ schema: liveMaterialLinkSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.from("live_session_materials").insert({
    session_id: input.sessionId,
    kind: input.kind,
    title: input.title,
    url: input.url,
    audience: input.audience,
  });
  if (error) return fail(error);
  refresh();
  return { status: "ok", message: "Added" };
});

/** Records a file the browser has just uploaded to the class's folder (storage policies checked the upload). */
export const addLiveMaterialFile = action({ schema: liveMaterialFileSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.from("live_session_materials").insert({
    session_id: input.sessionId,
    kind: input.kind,
    title: input.title,
    storage_path: input.storage_path,
    file_name: input.file_name,
    mime_type: input.mime_type,
    size_bytes: input.size_bytes,
    audience: input.audience,
  });
  if (error) {
    await supabase.storage.from(LIVE_FILES_BUCKET).remove([input.storage_path]);
    return fail(error);
  }
  refresh();
  return { status: "ok", message: "Uploaded" };
});

export const setLiveMaterialAudience = action({ schema: liveMaterialAudienceSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("live_session_materials")
    .update({ audience: input.audience }, { count: "exact" })
    .eq("id", input.materialId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  refresh();
  return { status: "ok", message: input.audience === "learners" ? "Learners can see it" : "Only instructors can see it" };
});

export const moveLiveMaterial = action({ schema: liveMaterialMoveSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { data: me } = await supabase.from("live_session_materials").select("id, session_id, position").eq("id", input.materialId).maybeSingle();
  if (!me) return { status: "error", message: "Forbidden" };
  const { data: all } = await supabase
    .from("live_session_materials")
    .select("id, position")
    .eq("session_id", me.session_id)
    .order("position")
    .order("created_at");
  const list = all ?? [];
  const i = list.findIndex((m) => m.id === me.id);
  const j = input.direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return { status: "ok", message: "" };
  [list[i], list[j]] = [list[j]!, list[i]!];
  for (const [pos, m] of list.entries()) {
    if (m.position === pos) continue;
    const { error } = await supabase.from("live_session_materials").update({ position: pos }).eq("id", m.id);
    if (error) return fail(error);
  }
  refresh();
  return { status: "ok", message: "Moved" };
});

export const deleteLiveMaterial = action({ schema: liveMaterialIdSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { data: m } = await supabase.from("live_session_materials").select("id, storage_path").eq("id", input.materialId).maybeSingle();
  if (!m) return { status: "error", message: "Forbidden" };
  const { error, count } = await supabase.from("live_session_materials").delete({ count: "exact" }).eq("id", m.id);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  if (m.storage_path) await supabase.storage.from(LIVE_FILES_BUCKET).remove([m.storage_path]);
  refresh();
  return { status: "ok", message: "Removed" };
});

// ---------------------------------------------------------------- assignments

export const createAssignment = action({ schema: assignmentSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.from("assignments").insert({
    course_id: input.courseId,
    title: input.title,
    instructions_md: input.instructions_md,
    lesson_id: input.lesson_id,
    due_at: input.due_at ? toIso(input.due_at, input.tz) : null,
    max_points: input.max_points,
    submission_kind: input.submission_kind,
  });
  if (error) return fail(error);
  refresh();
  return { status: "ok", message: "Assignment created as a draft" };
});

export const setAssignmentStatus = action({ schema: assignmentStatusSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase.from("assignments").update({ status: input.status }, { count: "exact" }).eq("id", input.assignmentId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  refresh();
  return { status: "ok", message: `Assignment ${input.status}` };
});

export const deleteAssignment = action({ schema: assignmentIdSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase.from("assignments").delete({ count: "exact" }).eq("id", input.assignmentId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Assignments with submissions can be archived, not deleted" };
  refresh();
  return { status: "ok", message: "Assignment deleted" };
});

export const gradeSubmission = action({ schema: gradeSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("grade_submission", {
    _submission_id: input.submissionId,
    _points: input.points,
    _feedback: input.feedback,
    _return_for_revision: input.return_for_revision,
  });
  if (error) return fail(error);
  refresh();
  return { status: "ok", message: input.return_for_revision ? "Returned for revision" : "Graded" };
});

// ---------------------------------------------------------------- exams (Phase 4)

type ExamSettings = Omit<z.output<typeof examUpdateSchema>, "examId" | "tz" | "opens_at" | "closes_at"> & {
  opens_at: string | null;
  closes_at: string | null;
};

function examSettings(input: z.output<typeof examUpdateSchema> | z.output<typeof examCreateSchema>): ExamSettings {
  return {
    title: input.title,
    instructions_md: input.instructions_md,
    duration_minutes: input.duration_minutes,
    pass_pct: input.pass_pct,
    max_attempts: input.max_attempts,
    questions_per_attempt: input.questions_per_attempt,
    shuffle_questions: input.shuffle_questions,
    shuffle_options: input.shuffle_options,
    show_answers: input.show_answers,
    opens_at: input.opens_at ? toIso(input.opens_at, input.tz) : null,
    closes_at: input.closes_at ? toIso(input.closes_at, input.tz) : null,
  };
}

export const createExam = action({ schema: examCreateSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("exams")
    .insert({ course_id: input.courseId, ...examSettings(input) })
    .select("id")
    .single();
  if (error) return fail(error);
  redirect(`/instructor/courses/${input.courseId}/exams/${data.id}`);
});

export const updateExam = action({ schema: examUpdateSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase.from("exams").update(examSettings(input), { count: "exact" }).eq("id", input.examId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  refresh();
  return { status: "ok", message: "Exam settings saved" };
});

export const saveExamQuestions = action({ schema: examSaveSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_save_exam", {
    _exam_id: input.examId,
    _questions: input.questions as unknown as Json,
  });
  if (error) return fail(error);
  refresh();
  return { status: "ok", message: `Saved ${data} question${data === 1 ? "" : "s"}` };
});

export const setExamStatus = action({ schema: examStatusSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase.from("exams").update({ status: input.status }, { count: "exact" }).eq("id", input.examId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Forbidden" };
  refresh();
  return { status: "ok", message: `Exam ${input.status}` };
});

export const deleteExam = action({ schema: examIdSchema.extend({ courseId: z.uuid() }), roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error, count } = await supabase.from("exams").delete({ count: "exact" }).eq("id", input.examId);
  if (error) return fail(error);
  if (!count) return { status: "error", message: "Exams that learners have taken can be archived, not deleted" };
  redirect(`/instructor/courses/${input.courseId}/exams`);
});

// ---------------------------------------------------------------- grading and certificates (Phase 5)

export const saveGrading = action({ schema: gradingSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("staff_save_grading", {
    _course_id: input.courseId,
    _weight_quizzes: input.weight_quizzes,
    _weight_assignments: input.weight_assignments,
    _weight_exams: input.weight_exams,
    _pass_pct: input.pass_pct,
    _require_all_lessons: input.require_all_lessons,
    _require_exams_passed: input.require_exams_passed,
    _certificates_enabled: input.certificates_enabled,
  });
  if (error) return fail(error);
  refresh();
  return { status: "ok", message: "Grading rules saved" };
});

/** Admins only (the RPC checks again). */
export const setCertificateRevoked = action({ schema: revokeCertificateSchema, roles: ["admin"] }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_certificate_revoked", {
    _certificate_id: input.certificateId,
    _revoked: input.revoked,
    _reason: input.reason,
  });
  if (error) return fail(error);
  refresh();
  return { status: "ok", message: input.revoked ? "Certificate revoked" : "Certificate restored" };
});

/** Turn the course leaderboard on or off (the RPC checks the editor again). */
export const setLeaderboard = action({ schema: leaderboardToggleSchema, roles: STAFF }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("staff_set_leaderboard", { _course_id: input.courseId, _enabled: input.enabled });
  if (error) return fail(error);
  refresh();
  return { status: "ok", message: input.enabled ? "Leaderboard turned on" : "Leaderboard turned off" };
});
