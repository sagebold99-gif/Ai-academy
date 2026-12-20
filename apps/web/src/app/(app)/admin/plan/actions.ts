"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { decidePlanSchema, makePlanSchema, updatePlanItemSchema } from "@/lib/validation/ops";

// ops_admin_plan_* re-check has_role('admin') in SQL and write the audit row in the same transaction.
const message = (err: { code?: string; message?: string }) =>
  (err.code === "55000" || err.code === "22023" || err.code === "23514" || err.code === "P0002") && err.message
    ? err.message
    : dbErrorMessage(err);

const done = () => {
  revalidatePath("/admin/plan");
  revalidatePath("/admin/inbox");
};

export const makePlan = action({ schema: makePlanSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ weekStart }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_admin_plan_make", { _week_start: weekStart });
  if (error) return { status: "error", message: message(error) };
  done();
  return { status: "ok", message: "Planned. Check it and approve when it looks right." };
});

export const decidePlan = action({ schema: decidePlanSchema, roles: ["admin"] }, async ({ planId, action: act }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_admin_plan_decide", { _plan: planId, _action: act });
  if (error) return { status: "error", message: message(error) };
  done();
  return { status: "ok", message: act === "approve" ? "Approved. The agents follow it from their next runs." : "Open for changes again" };
});

export const updatePlanItem = action({ schema: updatePlanItemSchema, roles: ["admin"] }, async ({ itemId, dropped, brief }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_admin_plan_item_update", { _item: itemId, _dropped: dropped, _brief: brief || null });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/plan");
  return { status: "ok", message: "Saved" };
});
