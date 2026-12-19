"use server";
import { refresh } from "next/cache";
import { action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { claimCertificateSchema, submitAssignmentSchema } from "@/lib/validation/builder";
import { redirect } from "next/navigation";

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

/** Issue (or fetch) the learner's certificate, then open it. The RPC checks every rule. */
export const claimCertificate = action({ schema: claimCertificateSchema }, async (input) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("claim_certificate", { _course_id: input.courseId });
  if (error) return { status: "error", message: error.code === "42501" ? capital(error.message) : dbErrorMessage(error) };
  const code = (data as { code?: string } | null)?.code;
  if (!code) return { status: "error", message: "Something went wrong" };
  redirect(`/certificates/${code}`);
});
