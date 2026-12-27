import { z } from "zod";

/** What ops.answer_facts returns for one task: public facts, and for a signed-in person's request their own records. */
const count = z.coerce.number().int();
const course = z.object({
  title: z.string(), slug: z.string(), level: z.string().nullable(), price_paise: count,
  cohort_price_paise: count.nullable(), cohort_starts_on: z.string().nullable(), lessons: count,
});
const order = z.object({
  ref: z.string(), id: z.string(), course: z.string(), tier: z.string(), total_paise: count,
  status: z.enum(["created", "expired", "paid", "cancelled", "refunded"]), placed_at: z.string(), paid_at: z.string().nullable(),
  refunded_at: z.string().nullable(), invoice: z.string().nullable(), opened: z.boolean(),
});
const myCourse = z.object({
  title: z.string(), slug: z.string(), tier: z.string(), live: z.boolean(), done: count.nullable(), total: count.nullable(),
  eligible: z.boolean().nullable(), missing: z.array(z.string()).nullable(), certificates_on: z.boolean().nullable(),
  next_lesson: z.object({ title: z.string(), slug: z.string() }).nullable(),
});
export const officeFacts = z.object({
  public: z.object({ gst_rate: z.coerce.number(), courses: z.array(course) }),
  me: z.object({
    first_name: z.string().nullable(), orders: z.array(order), courses: z.array(myCourse),
    certificates: z.array(z.object({ course: z.string(), code: z.string(), issued_at: z.string(), revoked: z.boolean() })),
    classes: z.array(z.object({ course: z.string(), title: z.string(), starts_at: z.string() })),
  }).nullable().optional(),
});
export type OfficeFacts = z.infer<typeof officeFacts>;
export type PublicCourse = z.infer<typeof course>;
export type MyOrder = z.infer<typeof order>;
export type MyCourse = z.infer<typeof myCourse>;

/** The facts with their fingerprint, and why the superadmin must read the request (ops.office_stop), or null. */
export const answerFacts = z.object({ facts: officeFacts, md5: z.string().length(32), stop: z.string().nullable() });
export type AnswerFacts = z.infer<typeof answerFacts>;

/** Task types whose agent reads the records. */
export const FACT_TYPES: ReadonlySet<string> = new Set(["payment.answer", "onboarding.answer", "mail.answer", "facts.check"]);
