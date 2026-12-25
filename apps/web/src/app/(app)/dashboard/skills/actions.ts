"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { deleteChecksSchema, startCheckSchema, submitCheckSchema } from "@/lib/validation/career";

// The skill_check_* functions act on the signed-in learner only, and check consent and every answer again.

export const startCheck = action({ schema: startCheckSchema, rateLimit: LIMITS.submit }, async () => {
  const { error } = await (await createClient()).rpc("skill_check_start", { _consent: true, _adult: true });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  redirect("/dashboard/skills?view=check");
});

export const submitCheck = action({ schema: submitCheckSchema, rateLimit: LIMITS.submit }, async (input) => {
  const { error } = await (await createClient()).rpc("skill_check_submit", { _check_id: input.checkId, _answers: input.answers });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  redirect("/dashboard/skills");
});

export const deleteChecks = action({ schema: deleteChecksSchema, rateLimit: LIMITS.submit }, async () => {
  const { error } = await (await createClient()).rpc("skill_check_delete_mine");
  if (error) return { status: "error", message: dbErrorMessage(error) };
  refresh();
  return { status: "ok", message: "Deleted" };
});
