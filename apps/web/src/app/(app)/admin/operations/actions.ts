"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { autoMarkSchema, mailSwitchSchema, officeAutoSchema } from "@/lib/validation/ops";

// ops_owner_* re-check in SQL that the caller is the superadmin and write the audit row in the same transaction.
const message = (err: { code?: string; message?: string }) =>
  ["55000", "22023", "42501", "P0002"].includes(err.code ?? "") && err.message && err.message !== "forbidden" ? err.message : dbErrorMessage(err);

export const setOfficeAuto = action({ schema: officeAutoSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ action: kind, on }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_desk_auto", { _action: kind, _on: on === "yes" });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/operations");
  return { status: "ok", message: on === "yes" ? "On. Checked replies of this kind go out by themselves." : "Off. Every reply of this kind waits for you." };
});

export const setMailSwitch = action({ schema: mailSwitchSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ on }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_mail_switch", { _on: on === "yes" });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/operations");
  return { status: "ok", message: on === "yes" ? "On. Mail that arrives from now on is read." : "Off. No mail is read." };
});

export const markAuto = action({ schema: autoMarkSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ id, verdict }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_auto_mark", { _id: id, _verdict: verdict });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/operations");
  return { status: "ok", message: verdict === "right" ? "Marked right." : "Marked wrong. Replies of this kind wait for you again." };
});
