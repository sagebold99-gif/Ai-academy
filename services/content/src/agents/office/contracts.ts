import { z } from "zod";
import { routedFields } from "../contracts.js";
import { ASKS } from "./intents.js";

const asks = z.array(z.enum(ASKS)).min(1).max(3);

/** payment.answer and onboarding.answer: a screened help request. */
export const officeInput = routedFields;
export type OfficeInput = z.infer<typeof officeInput>;

/** mail.answer: an email from someone with no account. */
export const mailInput = z.object({
  mail_id: z.coerce.number().int().positive(),
  subject: z.string().min(3).max(200),
  body: z.string().min(10).max(2000),
  from_name: z.string().max(80).nullable().optional(),
  from_email: z.string().max(254).nullable().optional(),
});
export type MailInput = z.infer<typeof mailInput>;

/** facts.check: the request again, what it asks for, and the reply the agent filled in. */
export const factsCheckInput = z.union([
  officeInput.extend({ asks, reply: z.string().min(20).max(2000) }),
  mailInput.extend({ asks, reply: z.string().min(20).max(2000) }),
]);
export type FactsCheckInput = z.infer<typeof factsCheckInput>;
