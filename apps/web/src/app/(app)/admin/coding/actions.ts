"use server";
import { refresh } from "next/cache";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { codingMarkingSchema, codingTestStatusSchema } from "@/lib/validation/coding-tests";

// The database checks the admin role again and writes both changes to the audit log.

export const setCodingTestStatus = action({ schema: codingTestStatusSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ testId, status }) => {
  const { error } = await (await createClient()).rpc("coding_admin_set_status", { _test: testId, _status: status });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  refresh();
  return { status: "ok", message: "Saved" };
});

export const setCodingMarking = action({ schema: codingMarkingSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ enabled }) => {
  const { error } = await (await createClient()).rpc("coding_admin_set_marking", { _enabled: enabled });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  refresh();
  return { status: "ok", message: "Saved" };
});
