"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import type { AgentTask, DeptAgent } from "@/lib/database.types";
import { persona } from "@academy/shared/personas";
import { decideTaskSchema, deskDecideSchema, routineAnswersSchema } from "@/lib/validation/ops";

// ops_owner_decide re-checks in SQL that the caller is the superadmin, carries out the approved effect and writes the
// audit row in the same transaction.
const message = (err: { code?: string; message?: string }) =>
  ["55000", "22023", "42501", "P0002"].includes(err.code ?? "") && err.message && err.message !== "forbidden" ? err.message : dbErrorMessage(err);

const DONE: Record<string, string> = {
  approved: "Approved. The reply is on the person's help page and an email tells them.",
  rejected: "Rejected. Nothing was sent.",
  sent_back: "Sent back. The Help desk redrafts it with your note at its next run.",
  queued: "Queued again. Its agent tries at its next run.",
};

// Step R4 types: what approving does depends on the type and is described on the card.
const GENERIC_DONE: Record<string, string> = {
  approved: "Approved and carried out.",
  rejected: "Rejected. Nothing was sent.",
  sent_back: "Sent back. The agent redrafts it with your note at its next run.",
  queued: "Queued again. Its agent tries at its next run.",
};

/** After "Try again": a stopped or switched-off agent takes no work, so say so instead of promising its next run. */
async function idleAgentNote(supabase: Awaited<ReturnType<typeof createClient>>, taskId: number): Promise<string> {
  const [open, team] = await Promise.all([supabase.rpc("ops_admin_tasks", { _view: "open", _limit: 100 }), supabase.rpc("ops_admin_agents")]);
  const key = ((open.data ?? []) as AgentTask[]).find((t) => t.id === taskId)?.agent;
  const agent = ((team.data ?? []) as DeptAgent[]).find((a) => a.key === key);
  if (!agent || (agent.enabled && !agent.stopped_at)) return "";
  const name = persona(agent.key)?.name ?? agent.name;
  return `Queued again, but ${name} (${agent.name}) is ${agent.stopped_at ? "stopped" : "switched off"} and takes no work. Switch the agent on at Agent team.`;
}

export const decideTask = action(
  { schema: decideTaskSchema, roles: ["admin"], rateLimit: LIMITS.submit },
  async ({ taskId, decision, note, reply, field, saveNote, noteKey }) => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("ops_owner_decide", {
      _task: taskId, _decision: decision, _note: note || null, _edited: decision === "approve" && reply ? { [field]: reply } : null,
    });
    if (error) return { status: "error", message: message(error) };
    let extra = "";
    const idle = data === "queued" ? await idleAgentNote(supabase, taskId) : "";
    if (idle) {
      revalidatePath("/admin/approvals");
      return { status: "ok", message: idle };
    }
    if (field === "draft") {
      revalidatePath("/admin/approvals");
      revalidatePath("/admin/inbox");
      return { status: "ok", message: GENERIC_DONE[String(data)] ?? "Done." };
    }
    if (decision === "approve" && saveNote && reply) {
      const saved = await supabase.rpc("ops_owner_save_memory", { _scope: "dept:student-success", _key: noteKey, _text: reply });
      extra = saved.error ? ` The help note was not saved: ${message(saved.error)}` : " Saved as a help note for next time.";
    }
    revalidatePath("/admin/approvals");
    revalidatePath("/admin/inbox");
    return { status: "ok", message: `${DONE[String(data)] ?? "Done."}${extra}` };
  },
);

// The one waiting list. ops_owner_desk_decide re-checks the superadmin and that the draft is still the one shown, then
// calls the same function as the item's own page.
export const decideWaiting = action(
  { schema: deskDecideSchema, roles: ["admin"], rateLimit: LIMITS.submit },
  async ({ kind, id, decision, stamp }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("ops_owner_desk_decide", { _kind: kind, _id: id, _decision: decision, _stamp: stamp });
    if (error) return { status: "error", message: message(error) };
    // Nothing is revalidated: that would refresh this page too, and the next draft would jump under the next tap.
    return { status: "ok", message: decision === "approve" ? "Approved." : "Rejected. Nothing goes out." };
  },
);

// The one switch for routine help replies. ops_owner_routine_answers re-checks the superadmin and writes the audit row.
export const setRoutineAnswers = action(
  { schema: routineAnswersSchema, roles: ["admin"], rateLimit: LIMITS.settings },
  async ({ on }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("ops_owner_routine_answers", { _on: on === "yes" });
    if (error) return { status: "error", message: message(error) };
    revalidatePath("/admin/approvals");
    return { status: "ok", message: on === "yes" ? "On. Routine replies go out by themselves." : "Off. Every reply waits for you." };
  },
);
