"use server";
import { redirect } from "next/navigation";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { getSessionUser } from "@/lib/auth/dal";
import type { Json } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { examAnswerSchema, examSubmitSchema, startExamSchema } from "@/lib/validation/builder";

/**
 * Learner exam actions. The database owns the clock, the question set and grading;
 * these only check the caller is signed in and the input is well formed.
 */

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const message = (error: { code?: string; message?: string }) =>
  error.code === "42501" && error.message ? capital(error.message) : dbErrorMessage(error);

/** Start (or resume) an attempt, then open it. */
export const startExam = action({ schema: startExamSchema, rateLimit: LIMITS.submit }, async (input) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_exam", { _exam_id: input.examId });
  if (error) return { status: "error", message: message(error) };
  const attemptId = (data as { attempt_id?: string } | null)?.attempt_id;
  if (!attemptId) return { status: "error", message: "Something went wrong" };
  redirect(`/dashboard/exams/${attemptId}`);
});

export type SaveResult = { ok: true; savedAt: string } | { ok: false; closed?: boolean; message: string };

async function signedIn(): Promise<boolean> {
  const user = await getSessionUser();
  return !!user && !user.profile.is_suspended;
}

/** Autosave one answer. Called from the exam runner, not a form. */
export async function saveExamAnswer(input: { attemptId: string; questionId: string; optionIds: string[] }): Promise<SaveResult> {
  if (!(await signedIn())) return { ok: false, message: "Not signed in" };
  const parsed = examAnswerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That answer could not be saved" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_exam_answer", {
    _attempt_id: parsed.data.attemptId,
    _question_id: parsed.data.questionId,
    _option_ids: parsed.data.optionIds,
  });
  if (error) return { ok: false, message: message(error) };
  const res = data as { ok: boolean; saved_at?: string; status?: string } | null;
  if (!res?.ok) return { ok: false, closed: true, message: res?.status === "timed_out" ? "Time is up" : "This attempt is closed" };
  return { ok: true, savedAt: res.saved_at ?? "" };
}

/** Hand in early or at time-out. Sends every answer once more, so nothing typed in the last seconds is lost. */
export async function submitExam(input: { attemptId: string; answers?: Record<string, string[]> }): Promise<{ ok: boolean; message?: string }> {
  if (!(await signedIn())) return { ok: false, message: "Not signed in" };
  const parsed = examSubmitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Your answers could not be sent" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_exam", {
    _attempt_id: parsed.data.attemptId,
    _answers: (parsed.data.answers ?? null) as Json,
  });
  if (error) return { ok: false, message: message(error) };
  return { ok: true };
}
