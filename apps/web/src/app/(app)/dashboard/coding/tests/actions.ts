"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { markAnswers } from "@/lib/coding/mark";
import { createClient } from "@/lib/supabase/server";
import { finishCodingTestSchema, startCodingTestSchema, submitCodeSchema } from "@/lib/validation/coding-tests";

// The database owns the clock, the limits and the questions (docs/coding-tests.md). These check who is asking.

export const startCodingTest = action({ schema: startCodingTestSchema, rateLimit: LIMITS.submit }, async ({ testId }) => {
  const { data, error } = await (await createClient()).rpc("coding_test_start", { _test: testId });
  if (error || !data) return { status: "error", message: dbErrorMessage(error) };
  redirect(`/dashboard/coding/tests/${data}`);
});

/** Saves the answer, then marks it once the reply is on its way. The page checks back for the result. */
export const submitCode = action({ schema: submitCodeSchema, rateLimit: LIMITS.submit }, async ({ attemptId, questionId, code }) => {
  const { data, error } = await (await createClient()).rpc("coding_submit", { _attempt: attemptId, _question: questionId, _code: code });
  if (error || !data) return { status: "error", message: dbErrorMessage(error) };
  after(() => markAnswers({ submission: data }));
  refresh();
  return { status: "ok" };
});

export const finishCodingTest = action({ schema: finishCodingTestSchema, rateLimit: LIMITS.submit }, async ({ attemptId }) => {
  const { error } = await (await createClient()).rpc("coding_attempt_finish", { _attempt: attemptId });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  refresh();
  return { status: "ok" };
});
