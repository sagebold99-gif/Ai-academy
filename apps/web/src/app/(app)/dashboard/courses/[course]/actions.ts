"use server";
import { refresh } from "next/cache";
import { action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { submitAssignmentSchema } from "@/lib/validation/builder";

/** Learner submits (or resubmits after a return). The RPC checks enrollment, kind, lock after grading. */
export const submitAssignment = action({ schema: submitAssignmentSchema }, async (input) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_assignment", {
    _assignment_id: input.assignmentId,
    _body_text: input.body_text,
    _link_url: input.link_url,
  });
  if (error) return { status: "error", message: error.code === "42501" ? capital(error.message) : dbErrorMessage(error) };
  refresh();
  return { status: "ok", message: "Submitted. Your instructor will grade it." };
});

const capital = (s: string) => (s === "forbidden" ? "Forbidden" : s.charAt(0).toUpperCase() + s.slice(1));
