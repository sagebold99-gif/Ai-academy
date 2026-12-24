import { z } from "zod";
import type { SessionKind } from "@/lib/database.types";

/** Learner support input schemas (course discussion, 1:1 sessions). The database re-checks every one. */

export const SESSION_KINDS = ["capstone_review", "mock_interview", "resume_review", "career_chat", "doubt_session"] as const satisfies readonly SessionKind[];
export const SESSION_LABEL: Record<SessionKind, string> = {
  capstone_review: "Capstone review",
  mock_interview: "Mock interview",
  resume_review: "Resume review",
  career_chat: "Career chat",
  doubt_session: "Doubt session",
};

const optText = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v));

export const askQuestionSchema = z.object({
  courseId: z.uuid(),
  courseSlug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: z.string().trim().min(5, "At least 5 characters").max(160, "Keep the title to 160 characters"),
  body: z.string().trim().min(10, "Add a little more detail").max(4000, "Keep it to 4,000 characters"),
});

export const replySchema = z.object({
  threadId: z.uuid(),
  body: z.string().trim().min(2, "Write a reply").max(4000, "Keep it to 4,000 characters"),
});

export const moderateSchema = z.object({
  threadId: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  replyId: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  action: z.enum(["pin", "unpin", "hide", "show", "reopen", "answered"]),
}).refine((v) => v.threadId || v.replyId, { message: "Nothing to moderate" });

export const sessionRequestSchema = z.object({
  kind: z.enum(SESSION_KINDS),
  courseId: z.union([z.uuid(), z.literal("").transform(() => null)]),
  note: z.string().trim().min(10, "Tell us a bit more (at least 10 characters)").max(1500, "Keep it to 1,500 characters"),
  preferred_times: optText(300),
});

export const sessionCancelSchema = z.object({ requestId: z.uuid() });

export const sessionStatusQuerySchema = z.object({
  status: z.enum(["requested", "scheduled", "done", "declined", "cancelled", "all"]).catch("requested").default("requested"),
});

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick a date and time");
export const sessionUpdateSchema = z
  .object({
    requestId: z.uuid(),
    status: z.enum(["scheduled", "done", "declined"]),
    scheduled_local: z.union([localDateTime, z.literal("")]).optional().transform((v) => v || null),
    tz: z.coerce.number().int().min(-840).max(840).default(-330),
    meeting_url: z.string().trim().max(500).transform((v) => (v === "" ? null : v))
      .pipe(z.string().regex(/^https:\/\/\S+$/, "Must start with https://").nullable()),
    staff_note: optText(1000),
  })
  .refine((v) => v.status !== "scheduled" || v.scheduled_local, { path: ["scheduled_local"], message: "Pick a date and time" });
