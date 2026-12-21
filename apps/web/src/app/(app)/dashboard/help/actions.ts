"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { helpTicketSchema } from "@/lib/validation/ops";

// help_submit checks the sign-in, the lengths and the 5-a-day limit in SQL, and queues the ticket for the Dispatcher.
export const submitHelp = action({ schema: helpTicketSchema, roles: [] }, async ({ subject, body }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("help_submit", { _subject: subject, _body: body });
  if (error) {
    const own = ["22023", "55000"].includes(error.code ?? "") && error.message;
    return { status: "error", message: own ? error.message : dbErrorMessage(error) };
  }
  revalidatePath("/dashboard/help");
  return { status: "ok", message: "Sent. We'll reply here and by email." };
});
