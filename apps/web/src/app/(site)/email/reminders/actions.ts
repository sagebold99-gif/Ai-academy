"use server";
import { action, dbErrorMessage } from "@/lib/action";
import type { ActionState } from "@/lib/action-state";
import { createClient } from "@/lib/supabase/server";
import { newsletterTokenSchema } from "@/lib/validation/newsletter";

// Public on purpose: an unsubscribe link must work without signing in. The 64-character token in the email is the
// permission, and all it can do is switch that person's reminder emails off or on.
async function setReminders(token: string, on: boolean): Promise<ActionState> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("learn_set_reminders", { _token: token, _on: on });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  if (!data) return { status: "error", message: "This link isn't valid. Open it again from the email." };
  return {
    status: "ok",
    message: on ? "Reminders are back on." : "Done. You won't get reminder emails from us. You can turn them back on from this page.",
  };
}

export const stopReminders = action({ schema: newsletterTokenSchema, roles: "public" }, async ({ token }) => setReminders(token, false));
export const startReminders = action({ schema: newsletterTokenSchema, roles: "public" }, async ({ token }) => setReminders(token, true));
