"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { claimSuperadminSchema, saveOpsSettingsSchema, setAgentSchema } from "@/lib/validation/ops";

// ops_admin_* re-check has_role('admin') in SQL and write the audit row in the same transaction.
const message = (err: { code?: string; message?: string }) =>
  (err.code === "55000" || err.code === "P0002") && err.message ? err.message : dbErrorMessage(err);

export const setAgent = action({ schema: setAgentSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ key, enabled }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_admin_set_agent", { _key: key, _enabled: enabled });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/team");
  revalidatePath("/admin/inbox");
  return { status: "ok", message: enabled ? "On. It runs at its next scheduled time." : "Paused. Its runs are skipped until you turn it on." };
});

export const saveOpsSettings = action(
  { schema: saveOpsSettingsSchema, roles: ["admin"], rateLimit: LIMITS.settings },
  async ({ digestEnabled, replaceReviewMail }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("ops_admin_save_settings", { _digest_enabled: digestEnabled, _replace_review_mail: replaceReviewMail });
    if (error) return { status: "error", message: message(error) };
    revalidatePath("/admin/team");
    return { status: "ok", message: "Saved" };
  },
);

// Version 2: the first admin who asks becomes the superadmin while there is none (ops_admin_claim_superadmin re-checks).
export const claimSuperadmin = action({ schema: claimSuperadminSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async () => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_admin_claim_superadmin");
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/team");
  revalidatePath("/admin/approvals");
  return { status: "ok", message: "You are the superadmin. Agent work now waits for your approval on Approvals." };
});
