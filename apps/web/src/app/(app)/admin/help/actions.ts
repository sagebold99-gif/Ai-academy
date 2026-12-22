"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { answerTicketSchema, closeTicketSchema } from "@/lib/validation/ops";

// help_admin_* re-check has_role('admin') in SQL and write the audit row in the same transaction.
const message = (err: { code?: string; message?: string }) =>
  ["55000", "22023", "P0002"].includes(err.code ?? "") && err.message ? err.message : dbErrorMessage(err);

const done = () => {
  revalidatePath("/admin/help");
  revalidatePath("/admin/inbox");
  revalidatePath("/admin");
};

export const answerTicket = action(
  { schema: answerTicketSchema, roles: ["admin"], rateLimit: LIMITS.submit },
  async ({ ticketId, answer }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("help_admin_answer", { _ticket: ticketId, _answer: answer });
    if (error) return { status: "error", message: message(error) };
    done();
    return { status: "ok", message: "Answered. It's on their help page, and an email is queued." };
  },
);

export const closeTicket = action(
  { schema: closeTicketSchema, roles: ["admin"], rateLimit: LIMITS.submit },
  async ({ ticketId }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("help_admin_close", { _ticket: ticketId });
    if (error) return { status: "error", message: message(error) };
    done();
    return { status: "ok", message: "Closed." };
  },
);
