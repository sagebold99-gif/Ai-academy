"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { autoMarkSchema, handOverSchema } from "@/lib/validation/ops";

// Both re-check in SQL that the caller is the superadmin and write the audit row in the same transaction.
const message = (err: { code?: string; message?: string }) =>
  ["55000", "22023", "42501", "P0002"].includes(err.code ?? "") && err.message && err.message !== "forbidden" ? err.message : dbErrorMessage(err);
const PAGE = "/admin/approvals/handed-over";

export const setHandOver = action({ schema: handOverSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ action: kind, on }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_hand_over", { _action: kind, _on: on === "yes" });
  if (error) return { status: "error", message: message(error) };
  revalidatePath(PAGE);
  return { status: "ok", message: on === "yes" ? "On, for new work from now on. What waits already still waits for you." : "Off. This waits for you again." };
});

export const markHandOver = action({ schema: autoMarkSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ id, verdict }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_auto_mark", { _id: id, _verdict: verdict });
  if (error) return { status: "error", message: message(error) };
  revalidatePath(PAGE);
  return { status: "ok", message: verdict === "right" ? "Marked right." : "Marked wrong. This kind waits for you again." };
});
