"use server";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { askQuestionSchema, moderateSchema, replySchema } from "@/lib/validation/support";

// The discussion_* functions check enrollment, ownership and daily limits in SQL.
const message = (err: { code?: string; message?: string }) => {
  if (err.code === "PGRST202") return "The course discussion isn't switched on yet. Please try again later.";
  if (["42501", "22023", "54000", "P0002"].includes(err.code ?? "") && err.message) {
    return err.message.charAt(0).toUpperCase() + err.message.slice(1);
  }
  return dbErrorMessage(err);
};

export const askQuestion = action({ schema: askQuestionSchema, rateLimit: LIMITS.submit }, async (input) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("discussion_post", { _course_id: input.courseId, _title: input.title, _body: input.body });
  if (error || !data) return { status: "error", message: error ? message(error) : "Something went wrong" };
  revalidatePath("/admin/discussions");
  // The course's own list too, so going back after posting shows the new question (3-day test, Dec 27).
  revalidatePath(`/dashboard/courses/${input.courseSlug}/discussion`);
  redirect(`/dashboard/courses/${input.courseSlug}/discussion/${data}`);
});

export const postReply = action({ schema: replySchema, rateLimit: LIMITS.submit }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("discussion_reply", { _thread_id: input.threadId, _body: input.body });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/discussions");
  refresh();
  return { status: "ok", message: "Posted" };
});

export const moderate = action({ schema: moderateSchema, rateLimit: LIMITS.settings }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("discussion_moderate", {
    _thread_id: input.threadId ?? null,
    _reply_id: input.replyId ?? null,
    _action: input.action,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/discussions");
  refresh();
  return { status: "ok", message: "Done" };
});
