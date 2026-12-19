"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { addStorySchema, saveSourceSchema, setStoryStatusSchema } from "@/lib/validation/content";

// Every content_admin_* RPC re-checks has_role('admin') in SQL and writes the audit row in the same
// transaction, so these checks are a second line, not the only one.

export const setStoryStatus = action({ schema: setStoryStatusSchema, roles: ["admin"] }, async ({ storyId, status }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_set_story_status", { _story: storyId, _status: status });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/content");
  return { status: "ok", message: status === "picked" ? "Picked" : status === "dropped" ? "Dropped" : "Moved back" };
});

export const addStory = action({ schema: addStorySchema, roles: ["admin"] }, async ({ title, urls }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_add_story", { _title: title, _urls: urls });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/content");
  return { status: "ok", message: "Story added. The next run writes its summary." };
});

export const saveSource = action({ schema: saveSourceSchema, roles: ["admin"] }, async ({ id, name, url, kind, weight, enabled }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_save_source", {
    _id: id ?? null, _name: name, _url: url, _kind: kind, _weight: weight, _enabled: enabled,
  });
  if (error) return { status: "error", message: error.code === "23505" ? "That feed is already listed" : dbErrorMessage(error) };
  revalidatePath("/admin/content/sources");
  return { status: "ok", message: id ? "Source saved" : "Source added" };
});
