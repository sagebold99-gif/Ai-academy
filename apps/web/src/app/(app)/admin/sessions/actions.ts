"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { toIso } from "@/lib/validation/builder";
import { sessionUpdateSchema } from "@/lib/validation/support";

// session_admin_update re-checks has_role('admin'), queues the learner's email and writes the audit row in SQL.
export const updateSession = action(
  { schema: sessionUpdateSchema, roles: ["admin"], rateLimit: LIMITS.submit },
  async (v) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("session_admin_update", {
      _id: v.requestId,
      _status: v.status,
      _scheduled_at: v.scheduled_local ? toIso(v.scheduled_local, v.tz) : null,
      _meeting_url: v.meeting_url,
      _staff_note: v.staff_note,
    });
    if (error) {
      return { status: "error", message: ["55000", "22023", "P0002"].includes(error.code ?? "") && error.message ? error.message : dbErrorMessage(error) };
    }
    revalidatePath("/admin/sessions");
    revalidatePath("/admin/inbox");
    revalidatePath("/admin");
    return {
      status: "ok",
      message: v.status === "scheduled" ? "Booked. The learner sees it on their page and an email is queued."
        : v.status === "declined" ? "Declined. The learner sees your note and an email is queued." : "Marked done.",
    };
  },
);
