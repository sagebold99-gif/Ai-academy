"use server";
import { revalidatePath } from "next/cache";
import { composeTicket } from "@academy/shared/ticket";
import { ADA_LOOKED_AT } from "@/lib/ada/looked-at";
import { action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { raiseTicketSchema, reopenTicketSchema } from "@/lib/validation/ops";

// Ada's card and the Help page both send here, and only when the person presses Send. help_submit checks the sign-in, the
// lengths and the 5-a-day limit in SQL, and queues the ticket for the Dispatcher. Passwords, codes and card numbers are
// taken out first (docs/ticket-handover.md).
export const raiseTicket = action({ schema: raiseTicketSchema, roles: [] }, async (t) => {
  const checked = t.checked.split(",").flatMap((k) => (k in ADA_LOOKED_AT ? [ADA_LOOKED_AT[k as keyof typeof ADA_LOOKED_AT]] : []));
  const ticket = composeTicket({
    kind: t.kind, subject: t.subject, summary: t.body, details: t.details,
    ...(t.from === "ada" ? { unknown: t.unknown, said: t.said, checked, tried: t.tried, page: t.page } : {}),
  });
  if (ticket.over > 0) {
    const text = `Please shorten this by ${ticket.over} characters, so that your details fit too.`;
    return { status: "error", message: "Please fix the highlighted fields", fieldErrors: { body: [text] } };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("help_submit", { _subject: ticket.subject, _body: ticket.body });
  if (error) {
    const own = ["22023", "55000"].includes(error.code ?? "") && error.message;
    return { status: "error", message: own ? error.message : dbErrorMessage(error) };
  }
  revalidatePath("/dashboard/help");
  return { status: "ok", message: "Sent. We'll reply here and by email." };
});

// "This didn't help": help_reopen checks in SQL that it is the person's own request, answered by the help desk, once.
export const reopenHelp = action({ schema: reopenTicketSchema, roles: [] }, async ({ ticketId, note }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("help_reopen", { _ticket: ticketId, _note: note || null });
  if (error) {
    const own = ["22023", "55000"].includes(error.code ?? "") && error.message;
    return { status: "error", message: own ? error.message : dbErrorMessage(error) };
  }
  revalidatePath("/dashboard/help");
  return { status: "ok", message: "Thank you. A person on our team will read this and reply." };
});
