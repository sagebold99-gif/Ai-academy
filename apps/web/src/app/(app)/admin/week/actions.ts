"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { sampleMarkSchema } from "@/lib/validation/ops";

// ops_owner_sample_mark re-checks the superadmin, writes the audit row and lowers the level in the same transaction.
export const markSample = action({ schema: sampleMarkSchema, roles: ["admin"], rateLimit: LIMITS.submit }, async ({ kind, id, verdict }) => {
  const supabase = await createClient();
  const { data: level, error } = await supabase.rpc("ops_owner_sample_mark", { _kind: kind, _id: id, _verdict: verdict });
  if (error) return { status: "error", message: error.code === "P0002" && error.message ? error.message : dbErrorMessage(error) };
  revalidatePath("/admin/week");
  revalidatePath("/admin/help");
  revalidatePath("/admin/team");
  const now = level === "ask" ? " This kind asks you every time now." : level === "delayed" ? " This kind now waits 2 hours for you first." : "";
  return { status: "ok", message: verdict === "good" ? "Marked right." : `Marked.${now}` };
});
