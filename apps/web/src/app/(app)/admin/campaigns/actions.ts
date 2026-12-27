"use server";
import { revalidatePath, updateTag } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { CAMPAIGN_TAG, campaignRpc, isMissingFunction } from "@/lib/campaigns";
import { createClient } from "@/lib/supabase/server";
import { campaignIdSchema, campaignTermsSchema, occasionIdSchema, occasionSchema } from "@/lib/validation/campaigns";

// admin_campaign_* re-check in SQL that the caller is the superadmin, keep the 5 to 10 percent and 7 day limits and
// write the audit row in the same transaction. Their own messages (22023, 55000, 42501, P0002) are written for people.
const message = (err: { code?: string; message?: string }) =>
  isMissingFunction(err)
    ? "The campaigns update isn't on this database yet."
    : ["55000", "22023", "42501", "P0002"].includes(err.code ?? "") && err.message && err.message !== "forbidden" ? err.message : dbErrorMessage(err);

export const saveCampaignTerms = action(
  { schema: campaignTermsSchema, roles: ["admin"], rateLimit: LIMITS.settings },
  async ({ id, percent, starts_on, ends_on }) => {
    const supabase = await createClient();
    const { error } = await campaignRpc(supabase, "admin_campaign_save", { _id: id, _percent: percent, _starts_on: starts_on, _ends_on: ends_on });
    if (error) return { status: "error", message: message(error) };
    revalidatePath("/admin/campaigns");
    revalidatePath("/admin/approvals");
    return { status: "ok", message: "Saved. The drafts on Approvals were withdrawn; the agent writes new ones for these terms." };
  },
);

export const stopCampaign = action({ schema: campaignIdSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ id }) => {
  const supabase = await createClient();
  const { error } = await campaignRpc(supabase, "admin_campaign_stop", { _id: id });
  if (error) return { status: "error", message: message(error) };
  // The strip comes off the site now instead of within five minutes.
  updateTag(CAMPAIGN_TAG);
  revalidatePath("/admin/campaigns");
  return { status: "ok", message: "Stopped. The code no longer works." };
});

export const saveOccasion = action({ schema: occasionSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async (v) => {
  const supabase = await createClient();
  const { error } = await campaignRpc(supabase, "admin_campaign_occasion_save", {
    _id: v.id, _name: v.name, _starts_on: v.starts_on, _ends_on: v.ends_on, _percent: v.percent, _note: v.note, _is_active: v.is_active,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/campaigns");
  return { status: "ok", message: v.id ? "Saved." : `${v.name} is on the calendar.` };
});

export const deleteOccasion = action({ schema: occasionIdSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ id }) => {
  const supabase = await createClient();
  const { error } = await campaignRpc(supabase, "admin_campaign_occasion_delete", { _id: id });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/campaigns");
  return { status: "ok", message: "Deleted." };
});
