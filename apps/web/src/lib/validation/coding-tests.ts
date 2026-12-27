import { z } from "zod";

export const startCodingTestSchema = z.object({ testId: z.uuid() });
export const submitCodeSchema = z.object({
  attemptId: z.uuid(),
  questionId: z.uuid(),
  // A browser sends a form's line ends as \r\n.
  code: z.string().transform((c) => c.replace(/\r\n/g, "\n")).pipe(z.string().max(20_000, "That answer is too long (20,000 characters at most)").refine((c) => c.trim() !== "", "Write some code first")),
});
export const finishCodingTestSchema = z.object({ attemptId: z.uuid() });

export const codingTestStatusSchema = z.object({ testId: z.uuid(), status: z.enum(["draft", "trial", "open"]) });
export const codingMarkingSchema = z.object({ enabled: z.enum(["true", "false"]).transform((v) => v === "true") });
