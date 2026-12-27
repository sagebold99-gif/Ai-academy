import { z } from "zod";
import { MAX_RESOURCES, parseLessonFileUrl } from "@/lib/lms/lesson-files";

/** Builder (instructor/admin) input schemas. The database re-checks every one of these. */

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "At least 2 characters")
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Lowercase letters, numbers and single dashes");
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));
const lines = (maxItems: number, maxLen: number) =>
  z
    .string()
    .max(maxItems * (maxLen + 1))
    .transform((v) => v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(maxLen)).max(maxItems));
const httpsUrl = z.string().trim().max(500).regex(/^https:\/\/\S+$/, "Must start with https://");
const optHttpsUrl = z
  .string()
  .trim()
  .max(500)
  .transform((v) => (v === "" ? null : v))
  .pipe(httpsUrl.nullable());
const bool = z
  .enum(["on", "true", "false", ""])
  .optional()
  .transform((v) => v === "on" || v === "true");
/** <input type="datetime-local"> plus the browser's offset in minutes (from a hidden field). */
const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick a date and time");
export const tzOffset = z.coerce.number().int().min(-840).max(840);
export function toIso(local: string, offsetMinutes: number): string {
  // offsetMinutes is Date#getTimezoneOffset(): minutes to ADD to local time to get UTC.
  const [d, t] = local.split("T");
  const [y, m, day] = d!.split("-").map(Number);
  const [hh, mm] = t!.split(":").map(Number);
  return new Date(Date.UTC(y!, m! - 1, day!, hh!, mm!) + offsetMinutes * 60_000).toISOString();
}

export const LEVELS = ["beginner", "intermediate", "advanced"] as const;
export const ACCENTS = ["indigo", "violet", "emerald", "amber", "rose", "sky"] as const;
export const LESSON_KINDS = ["video", "article", "quiz", "lab"] as const;
export const VIDEO_PROVIDERS = ["youtube", "url"] as const; // free options; paid hosts come later
export const LIVE_PROVIDERS = ["google_meet", "zoom", "youtube_live", "jitsi", "other"] as const;
export const SUBMISSION_KINDS = ["text", "link", "text_or_link"] as const;

export const createCourseSchema = z.object({
  title: z.string().trim().min(3, "At least 3 characters").max(120),
  slug,
});

export const courseDetailsSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(3, "At least 3 characters").max(120),
  slug,
  subtitle: optText(200),
  description: optText(8000),
  level: z.enum(LEVELS),
  accent: z.enum(ACCENTS),
  instructor_name: optText(120),
  tags: z
    .string()
    .max(400)
    .transform((v) => v.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))
    .pipe(z.array(z.string().max(30)).max(10)),
  outcomes: lines(12, 200),
  price_rupees: z.coerce
    .number()
    .min(0)
    .max(10_000_000)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "At most 2 decimals"),
});

export const courseIdOnly = z.object({ courseId: z.uuid() });

export const moduleCreateSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Required").max(160),
});
export const moduleUpdateSchema = z.object({
  moduleId: z.uuid(),
  title: z.string().trim().min(1, "Required").max(160),
  summary: optText(1000),
});
export const moduleIdSchema = z.object({ moduleId: z.uuid() });
export const moveSchema = z.object({ id: z.uuid(), direction: z.enum(["up", "down"]) });

export const lessonCreateSchema = z.object({
  moduleId: z.uuid(),
  title: z.string().trim().min(1, "Required").max(160),
  kind: z.enum(LESSON_KINDS),
});
export const lessonIdSchema = z.object({ lessonId: z.uuid() });

const resourcesSchema = lines(MAX_RESOURCES, 640).transform((rows, ctx) => {
  const out: { label: string; url: string }[] = [];
  for (const row of rows) {
    // "Label | https://…", "Label | /api/lesson-files/…" for an uploaded file, or just a URL
    const [a, b] = row.includes("|") ? row.split("|").map((x) => x.trim()) : [row, row];
    if (!b || !(/^https:\/\/\S+$/.test(b) || parseLessonFileUrl(b)) || b.length > 500) {
      ctx.addIssue({ code: "custom", message: `Not an https link: ${row.slice(0, 60)}` });
      return z.NEVER;
    }
    out.push({ label: (a || b).slice(0, 120), url: b });
  }
  return out;
});

export const lessonUpdateSchema = z
  .object({
    lessonId: z.uuid(),
    title: z.string().trim().min(1, "Required").max(160),
    slug,
    kind: z.enum(LESSON_KINDS),
    duration_minutes: z.coerce.number().int().min(1).max(600),
    pass_pct: z.coerce.number().int().min(1).max(100),
    is_preview: bool,
    video_provider: z.enum(["", ...VIDEO_PROVIDERS]).transform((v) => (v === "" ? null : v)),
    video_ref: optText(500),
    body_md: optText(100_000),
    resources: resourcesSchema,
  })
  .superRefine((v, ctx) => {
    if (v.resources.some((r) => { const f = parseLessonFileUrl(r.url); return f && f.lessonId !== v.lessonId; }))
      ctx.addIssue({ code: "custom", path: ["resources"], message: "A file here belongs to another lesson. Upload it to this one." });
    if (v.video_provider && !v.video_ref) ctx.addIssue({ code: "custom", path: ["video_ref"], message: "Add the video link or ID" });
    if (!v.video_provider && v.video_ref) ctx.addIssue({ code: "custom", path: ["video_provider"], message: "Pick where the video is hosted" });
    if (v.video_provider === "url" && v.video_ref && !/^https:\/\/\S+$/.test(v.video_ref))
      ctx.addIssue({ code: "custom", path: ["video_ref"], message: "Must be an https link to a video file" });
  })
  .transform((v) => {
    if (v.video_provider === "youtube" && v.video_ref) v.video_ref = youtubeId(v.video_ref) ?? v.video_ref;
    return v;
  })
  .refine((v) => v.video_provider !== "youtube" || /^[A-Za-z0-9_-]{11}$/.test(v.video_ref ?? ""), {
    path: ["video_ref"],
    message: "Paste a YouTube link or 11-character video ID",
  });

/** Accepts a bare id or any common YouTube URL form. */
export function youtubeId(input: string): string | null {
  const s = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return u.pathname.slice(1, 12) || null;
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      const v = u.searchParams.get("v");
      if (v) return v.slice(0, 11);
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
      if (m) return m[1]!;
    }
  } catch {
    /* not a URL */
  }
  return null;
}

export const quizQuestionSchema = z.object({
  prompt: z.string().trim().min(1, "Question text is required").max(2000),
  multi: z.boolean(),
  options: z
    .array(z.object({ id: z.string().regex(/^[a-z0-9]{1,8}$/), text: z.string().trim().min(1, "Option text is required").max(500) }))
    .min(2, "At least 2 options")
    .max(8, "At most 8 options"),
  correct_option_ids: z.array(z.string().regex(/^[a-z0-9]{1,8}$/)).min(1, "Mark the correct answer"),
  explanation: z.string().trim().max(2000).optional().default(""),
});
export type QuizQuestionInput = z.input<typeof quizQuestionSchema>;

type QuestionShape = { options: { id: string }[]; correct_option_ids: string[]; multi: boolean };

/** Same checks the database makes on every question. */
function checkQuestions(qs: QuestionShape[], ctx: z.RefinementCtx) {
  qs.forEach((q, i) => {
    const ids = new Set(q.options.map((o) => o.id));
    if (ids.size !== q.options.length) ctx.addIssue({ code: "custom", message: `Question ${i + 1}: duplicate options` });
    if (!q.correct_option_ids.every((c) => ids.has(c))) ctx.addIssue({ code: "custom", message: `Question ${i + 1}: mark a listed option` });
    if (!q.multi && q.correct_option_ids.length !== 1)
      ctx.addIssue({ code: "custom", message: `Question ${i + 1}: single-answer questions need exactly one correct option` });
  });
}

/** Question list arrives as a JSON string in one hidden form field. */
const jsonField = z
  .string()
  .max(1_000_000)
  .transform((s, ctx) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid question data" });
      return z.NEVER;
    }
  });

export const quizSaveSchema = z.object({
  lessonId: z.uuid(),
  questions: jsonField.pipe(z.array(quizQuestionSchema).max(50, "At most 50 questions")).superRefine(checkQuestions),
});

/** The batch in a class's "who can join" choice, or null when it isn't one batch. */
export const audienceBatch = (audience: string): string | null => (audience.startsWith("batch:") ? audience.slice("batch:".length) : null);

export const liveSessionSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(3, "At least 3 characters").max(160),
  description: optText(2000),
  starts_at: localDateTime,
  tz: tzOffset,
  duration_minutes: z.coerce.number().int().min(5).max(600),
  provider: z.enum(LIVE_PROVIDERS),
  join_url: httpsUrl,
  /** Everyone enrolled ("all"), the live cohort ("cohort"), or one batch ("batch:<id>", docs/student-batches.md). */
  audience: z
    .string()
    .refine((v) => v === "all" || v === "cohort" || z.uuid().safeParse(audienceBatch(v)).success, "Pick who can join")
    .default("all"),
  topic: optText(200).optional(),
});
/** Changing a scheduled class. Who can join is set when it is scheduled; the topic is on the class plan form. */
export const liveSessionUpdateSchema = liveSessionSchema.omit({ courseId: true, audience: true, topic: true }).extend({ sessionId: z.uuid() });
/** Live class toolkit: the class plan (topic, speaker notes, class notes, starter code). */
const optCode = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => (v.trim() === "" ? null : v.replace(/\r\n/g, "\n")));
export const liveClassPrepSchema = z.object({
  sessionId: z.uuid(),
  topic: optText(200),
  speaker_notes_md: optText(50_000),
  learner_notes_md: optText(50_000),
  starter_code: optCode(20_000),
});
export const LIVE_MATERIAL_KINDS = ["deck", "notebook", "notes", "link"] as const;
export const LIVE_MATERIAL_AUDIENCES = ["learners", "instructor"] as const;
export const liveMaterialLinkSchema = z.object({
  sessionId: z.uuid(),
  kind: z.enum(LIVE_MATERIAL_KINDS),
  title: z.string().trim().min(2, "At least 2 characters").max(160),
  url: z.string().trim().max(1000).regex(/^https:\/\/\S+$/, "Must start with https://"),
  audience: z.enum(LIVE_MATERIAL_AUDIENCES).default("learners"),
});
export const liveMaterialFileSchema = z.object({
  sessionId: z.uuid(),
  kind: z.enum(LIVE_MATERIAL_KINDS),
  title: z.string().trim().min(2, "At least 2 characters").max(160),
  storage_path: z.string().max(500).regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[a-z0-9][a-z0-9._-]*$/, "Bad file path"),
  file_name: z.string().trim().min(1).max(200),
  mime_type: z.string().max(120),
  size_bytes: z.coerce.number().int().min(0).max(26_214_400),
  audience: z.enum(LIVE_MATERIAL_AUDIENCES).default("learners"),
});
export const liveMaterialAudienceSchema = z.object({ materialId: z.uuid(), audience: z.enum(LIVE_MATERIAL_AUDIENCES) });
export const liveMaterialIdSchema = z.object({ materialId: z.uuid() });
export const liveMaterialMoveSchema = z.object({ materialId: z.uuid(), direction: z.enum(["up", "down"]) });
export const liveRecordingSchema = z.object({ sessionId: z.uuid(), recording_url: optHttpsUrl });
export const liveStatusSchema = z.object({ sessionId: z.uuid(), status: z.enum(["scheduled", "cancelled"]) });
export const liveIdSchema = z.object({ sessionId: z.uuid() });

export const assignmentSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(3, "At least 3 characters").max(160),
  instructions_md: optText(20_000),
  lesson_id: z.union([z.literal(""), z.uuid()]).transform((v) => (v === "" ? null : v)),
  due_at: z.union([z.literal(""), localDateTime]),
  tz: tzOffset,
  max_points: z.coerce.number().int().min(1).max(1000),
  submission_kind: z.enum(SUBMISSION_KINDS),
});
export const assignmentStatusSchema = z.object({ assignmentId: z.uuid(), status: z.enum(["draft", "published", "archived"]) });
export const assignmentIdSchema = z.object({ assignmentId: z.uuid() });

export const gradeSchema = z.object({
  submissionId: z.uuid(),
  points: z.coerce.number().int().min(0).max(1000),
  feedback: z.string().trim().max(5000),
  return_for_revision: bool,
});

/** Learner side */
export const submitAssignmentSchema = z
  .object({
    assignmentId: z.uuid(),
    body_text: optText(20_000),
    link_url: optHttpsUrl,
  })
  .refine((v) => v.body_text || v.link_url, { path: ["body_text"], message: "Add your answer or a link" });
export const liveJoinSchema = z.object({ sessionId: z.uuid() });

// ---------------------------------------------------------------- Phase 4: timed exams

export const SHOW_ANSWERS = ["after_submit", "after_close", "never"] as const;
const optLocal = z.union([z.literal(""), localDateTime]);
const examFields = {
  title: z.string().trim().min(3, "At least 3 characters").max(160),
  instructions_md: optText(20_000),
  duration_minutes: z.coerce.number().int().min(1, "At least 1 minute").max(600, "At most 600 minutes"),
  pass_pct: z.coerce.number().int().min(0).max(100),
  max_attempts: z.coerce.number().int().min(1).max(20),
  questions_per_attempt: z
    .union([z.literal(""), z.coerce.number().int().min(1).max(200)])
    .transform((v) => (v === "" ? null : v)),
  shuffle_questions: bool,
  shuffle_options: bool,
  show_answers: z.enum(SHOW_ANSWERS),
  opens_at: optLocal,
  closes_at: optLocal,
  tz: tzOffset,
};
const windowOk = (v: { opens_at: string; closes_at: string }) => !v.opens_at || !v.closes_at || v.closes_at > v.opens_at;
const windowMsg = { message: "Must be after the opening time", path: ["closes_at"] };
export const examCreateSchema = z.object({ courseId: z.uuid(), ...examFields }).refine(windowOk, windowMsg);
export const examUpdateSchema = z.object({ examId: z.uuid(), ...examFields }).refine(windowOk, windowMsg);
export const examIdSchema = z.object({ examId: z.uuid() });
export const examStatusSchema = z.object({ examId: z.uuid(), status: z.enum(["draft", "published", "archived"]) });

export const examQuestionSchema = quizQuestionSchema.extend({
  points: z.coerce.number().int().min(1, "Points: 1 to 100").max(100, "Points: 1 to 100").default(1),
});
export const examSaveSchema = z.object({
  examId: z.uuid(),
  questions: jsonField.pipe(z.array(examQuestionSchema).max(200, "At most 200 questions")).superRefine(checkQuestions),
});

/** Learner side */
const optionId = z.string().regex(/^[a-z0-9]{1,8}$/);
export const startExamSchema = z.object({ examId: z.uuid() });
export const examAnswerSchema = z.object({
  attemptId: z.uuid(),
  questionId: z.uuid(),
  optionIds: z.array(optionId).max(8),
});
export const examSubmitSchema = z.object({
  attemptId: z.uuid(),
  answers: z.record(z.uuid(), z.array(optionId).max(8)).optional(),
});

// ---------------------------------------------------------------- Phase 5: scoring and certificates

const weight = z.coerce.number().int().min(0, "0 to 100").max(100, "0 to 100");
export const gradingSchema = z
  .object({
    courseId: z.uuid(),
    weight_quizzes: weight,
    weight_assignments: weight,
    weight_exams: weight,
    pass_pct: z.coerce.number().int().min(0).max(100),
    require_all_lessons: bool,
    require_exams_passed: bool,
    certificates_enabled: bool,
  })
  .refine((v) => v.weight_quizzes + v.weight_assignments + v.weight_exams === 100, {
    path: ["weight_exams"],
    message: "The three weights must add up to 100",
  });
export const claimCertificateSchema = z.object({ courseId: z.uuid() });
const onOff = z.enum(["true", "false"]).transform((v) => v === "true");
/** Learner: show or hide themselves on course leaderboards. */
export const leaderboardOptInSchema = z.object({ show: onOff });
/** Course editor: turn a course's leaderboard on or off. */
export const leaderboardToggleSchema = z.object({ courseId: z.uuid(), enabled: onOff });
export const certificateCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^AIA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/, "Codes look like AIA-XXXX-XXXX-XXXX");
export const revokeCertificateSchema = z
  .object({
    certificateId: z.uuid(),
    revoked: z.enum(["true", "false"]).transform((v) => v === "true"),
    reason: z.string().trim().max(500).optional().default(""),
  })
  .refine((v) => !v.revoked || v.reason.length > 0, { path: ["reason"], message: "Give a reason" });

/** Course editor: "About the instructor" on the course page. Empty fields clear it; nothing shows until saved. */
export const instructorProfileSchema = z.object({
  courseId: z.uuid(),
  headline: z.string().trim().max(160).transform((v) => (v === "" ? null : v))
    .pipe(z.string().min(3, "At least 3 characters").nullable()),
  bio: z.string().trim().max(2000).transform((v) => (v === "" ? null : v))
    .pipe(z.string().min(20, "At least 20 characters").nullable()),
  link_url: z.string().trim().max(300).transform((v) => (v === "" ? null : v)).pipe(httpsUrl.nullable()),
});

/** Learner: one rating and review per course. Approved by an admin before it shows. */
export const reviewSubmitSchema = z.object({
  courseId: z.uuid(),
  rating: z.coerce.number().int().min(1, "Pick 1 to 5 stars").max(5, "Pick 1 to 5 stars"),
  body: z.string().trim().min(20, "Write at least 20 characters").max(1500, "Keep it to 1,500 characters"),
});

/** Course editor: the live cohort tier. An empty price removes the tier; the self-paced price stays in the main form. */
export const cohortTierSchema = z
  .object({
    courseId: z.uuid(),
    cohort_price_rupees: z.string().trim().max(12).transform((v) => (v === "" ? null : Number(v)))
      .pipe(z.number().positive("More than zero, or leave it empty").max(10_000_000)
        .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "At most 2 decimals").nullable()),
    cohort_starts_on: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"), z.literal("")]).transform((v) => v || null),
    cohort_seats: z.string().trim().transform((v) => (v === "" ? null : Number(v)))
      .pipe(z.number().int("Whole number").min(1).max(500).nullable()),
    cohort_details: z.string().trim().max(1000).transform((v) => (v === "" ? null : v)),
  });
