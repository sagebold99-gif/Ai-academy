"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { batchesNotReady, batchRpc } from "@/lib/lms/batches";
import { plural } from "@/lib/utils";
import { batchAddSchema, batchIdSchema, batchMemberSchema, batchSchema } from "@/lib/validation/batches";

// Every function re-checks in SQL that the caller is an admin, keeps the seat limit under a lock and writes the audit
// row in the same transaction.
const OPTS = { roles: ["admin"], rateLimit: LIMITS.settings } as const;
const message = (err: { code?: string; message?: string }) =>
  batchesNotReady(err) ? "The batches update isn't on this database yet." : dbErrorMessage(err);

const changed = () => {
  revalidatePath("/admin/batches", "layout");
  revalidatePath("/instructor/batches", "layout");
};

export const saveBatch = action({ schema: batchSchema, ...OPTS }, async (v) => {
  const { data, error } = await batchRpc("admin_batch_save", {
    _id: v.id, _course_id: v.courseId, _name: v.name, _starts_on: v.starts_on, _ends_on: v.ends_on, _timing: v.timing,
    _seats: v.seats, _instructor_id: v.instructor_id,
  });
  if (error) return { status: "error", message: message(error) };
  changed();
  if (v.id === null) redirect(`/admin/batches/${data}`);
  return { status: "ok", message: "Saved." };
});

export const addStudents = action({ schema: batchAddSchema, ...OPTS }, async ({ batchId, userIds }) => {
  const { data, error } = await batchRpc("admin_batch_add", { _batch_id: batchId, _user_ids: userIds });
  if (error) return { status: "error", message: message(error) };
  changed();
  return { status: "ok", message: `Added ${plural(data ?? userIds.length, "student")}.` };
});

export const removeStudent = action({ schema: batchMemberSchema, ...OPTS }, async ({ batchId, userId }) => {
  const { error } = await batchRpc("admin_batch_remove", { _batch_id: batchId, _user_id: userId });
  if (error) return { status: "error", message: message(error) };
  changed();
  return { status: "ok", message: "Taken out of the batch." };
});

export const deleteBatch = action({ schema: batchIdSchema, ...OPTS }, async ({ id }) => {
  const { error } = await batchRpc("admin_batch_delete", { _id: id });
  if (error) return { status: "error", message: message(error) };
  changed();
  redirect("/admin/batches");
});
