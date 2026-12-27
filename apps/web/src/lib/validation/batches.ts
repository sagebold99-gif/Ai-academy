import { z } from "zod";

// Admin > Student batches (docs/student-batches.md). The database checks the same limits again.

/** A field that may be missing or left empty: both read as null. Anything typed goes on to its own check. */
const blank = z.string().trim().optional().transform((v) => v || null);

export const batchSchema = z
  .object({
    /** Set when changing a batch, missing for a new one. */
    id: blank.pipe(z.uuid().nullable()),
    courseId: blank.pipe(z.uuid("Pick a course").nullable()),
    name: z.string().trim().min(2, "At least 2 characters").max(80, "At most 80 characters"),
    starts_on: z.iso.date("Pick the start date"),
    ends_on: blank.pipe(z.iso.date("Pick a date").nullable()),
    timing: blank.pipe(z.string().max(120, "At most 120 characters").nullable()),
    seats: blank
      .pipe(z.string().regex(/^\d{1,6}$/, "Enter a whole number").nullable())
      .transform((v) => (v === null ? null : Number(v)))
      .pipe(z.number().min(1, "At least 1 seat").max(500, "At most 500 seats").nullable()),
    instructor_id: blank.pipe(z.uuid().nullable()),
  })
  .superRefine((v, ctx) => {
    if (v.id === null && v.courseId === null) ctx.addIssue({ code: "custom", path: ["courseId"], message: "Pick a course" });
    if (v.ends_on !== null && v.ends_on < v.starts_on) {
      ctx.addIssue({ code: "custom", path: ["ends_on"], message: "The end can't be before the start" });
    }
  });

export const batchIdSchema = z.object({ id: z.uuid() });
export const batchMemberSchema = z.object({ batchId: z.uuid(), userId: z.uuid() });

/** A tick box per student, named "student:<their id>": a form keeps one value per name, so each needs its own. */
export const STUDENT_FIELD = "student:";
export const batchAddSchema = z
  .object({ batchId: z.uuid() })
  .catchall(z.unknown())
  .transform((v, ctx) => {
    const ids = Object.keys(v).filter((k) => k.startsWith(STUDENT_FIELD)).map((k) => k.slice(STUDENT_FIELD.length));
    if (ids.length === 0) ctx.addIssue({ code: "custom", path: ["students"], message: "Tick at least one student" });
    if (!ids.every((id) => z.uuid().safeParse(id).success)) ctx.addIssue({ code: "custom", path: ["students"], message: "One of the students is not valid" });
    return { batchId: v.batchId, userIds: ids };
  });
