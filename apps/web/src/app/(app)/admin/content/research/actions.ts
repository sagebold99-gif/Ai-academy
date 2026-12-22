"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { saveResearchSettingsSchema, saveResearchTopicSchema } from "@/lib/validation/research";

// content_admin_research_* re-check has_role('admin') in SQL and write the audit row in the same transaction.

export const saveResearchSettings = action({ schema: saveResearchSettingsSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_research_save_settings", {
    _enabled: v.enabled, _per_day: v.perDay, _max_age_days: v.maxAgeDays,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/content/research");
  return { status: "ok", message: v.enabled ? "Saved. The next daily run looks for papers." : "Saved. Research videos are off." };
});

export const saveResearchTopic = action({ schema: saveResearchTopicSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_research_save_topic", {
    _id: v.id, _label: v.label, _categories: v.categories, _keywords: v.keywords, _enabled: v.enabled,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/content/research");
  return { status: "ok", message: "Topic saved" };
});
