"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { deleteMemorySchema, saveMemorySchema } from "@/lib/validation/ops";

// ops_owner_* re-check in SQL that the caller is the superadmin and write the audit row and the history.
const message = (err: { code?: string; message?: string }) =>
  ["22023", "42501"].includes(err.code ?? "") && err.message && err.message !== "forbidden" ? err.message : dbErrorMessage(err);

export const saveMemory = action({ schema: saveMemorySchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ scope, key, text }) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ops_owner_save_memory", { _scope: scope, _key: key, _text: text });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/memory");
  return { status: "ok", message: `Saved (version ${data}). Agents use it from their next task.` };
});

export const deleteMemory = action({ schema: deleteMemorySchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ scope, key }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_delete_memory", { _scope: scope, _key: key });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/memory");
  return { status: "ok", message: "Deleted." };
});
