"use server";
import { refresh, revalidatePath } from "next/cache";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { sessionCancelSchema, sessionRequestSchema } from "@/lib/validation/support";

// session_request_* check eligibility, enrollment and the two-open-requests limit in SQL.
const message = (err: { code?: string; message?: string }) => {
  if (err.code === "PGRST202") return "1:1 sessions aren't switched on yet. Please try again later.";
  if (["42501", "22023", "54000", "P0002"].includes(err.code ?? "") && err.message) {
    return err.message.charAt(0).toUpperCase() + err.message.slice(1);
  }
  return dbErrorMessage(err);
};

export const requestSession = action({ schema: sessionRequestSchema, rateLimit: LIMITS.submit }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("session_request_submit", {
    _kind: input.kind,
    _course_id: input.courseId,
    _note: input.note,
    _preferred_times: input.preferred_times,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/sessions");
  refresh();
  return { status: "ok", message: "Sent. You'll get an email once a time is set." };
});

export const cancelSession = action({ schema: sessionCancelSchema, rateLimit: LIMITS.submit }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("session_request_cancel", { _id: input.requestId });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/sessions");
  refresh();
  return { status: "ok", message: "Cancelled" };
});
