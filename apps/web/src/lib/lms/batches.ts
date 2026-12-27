import "server-only";
import { cache } from "react";
import { isUuid } from "@/lib/lms/builder";
import type { Batch, BatchCandidate, BatchDetail, BatchOptions, MyBatch } from "@/lib/lms/batch-view";
import { createClient } from "@/lib/supabase/server";

/**
 * Student batches (supabase/migrations/20270107000000_student_batches.sql, docs/student-batches.md). The database
 * decides who may see or change a batch: admins manage them, a batch's instructor and its course's instructor see
 * them. The website deploys before that migration reaches a database, so a missing function reads as "not ready" and
 * the pages say so. The functions are typed here, on top of the generated types, until `supabase gen types` lists them.
 */
type RpcError = { code?: string; message?: string };
type BatchFunctions = {
  staff_batches: { args: Record<string, never>; returns: Batch[] };
  staff_batch: { args: { _batch_id: string }; returns: BatchDetail };
  my_batch: { args: { _course_id: string }; returns: MyBatch };
  admin_batch_options: { args: Record<string, never>; returns: BatchOptions };
  admin_batch_candidates: { args: { _batch_id: string }; returns: BatchCandidate[] };
  admin_batch_save: {
    args: {
      _id: string | null; _course_id: string | null; _name: string; _starts_on: string; _ends_on: string | null;
      _timing: string | null; _seats: number | null; _instructor_id: string | null;
    };
    returns: string;
  };
  admin_batch_add: { args: { _batch_id: string; _user_ids: string[] }; returns: number };
  admin_batch_remove: { args: { _batch_id: string; _user_id: string }; returns: null };
  admin_batch_delete: { args: { _id: string }; returns: null };
};
type RpcClient = { rpc: (fn: string, args: object) => PromiseLike<{ data: unknown; error: RpcError | null }> };

/** Calls one of the functions above with its own argument and result types, as the signed-in person. */
export async function batchRpc<K extends keyof BatchFunctions>(
  fn: K,
  args: BatchFunctions[K]["args"],
): Promise<{ data: BatchFunctions[K]["returns"] | null; error: RpcError | null }> {
  const { data, error } = await ((await createClient()) as unknown as RpcClient).rpc(fn, args);
  return { data: (data ?? null) as BatchFunctions[K]["returns"] | null, error };
}

/** True when the database doesn't have the function yet: the migration isn't applied. */
export const batchesNotReady = (error: RpcError | null): boolean => error?.code === "PGRST202" || error?.code === "42883";

/** Every batch the signed-in admin or instructor may see. Null while the database update is missing. */
export const getBatches = cache(async (): Promise<Batch[] | null> => {
  const { data, error } = await batchRpc("staff_batches", {});
  if (batchesNotReady(error)) return null;
  if (error) throw new Error("Failed to load batches");
  return data ?? [];
});

/** One batch with its students and classes, or null when there is none or this person may not see it. */
export const getBatch = cache(async (id: string): Promise<BatchDetail | null> => {
  if (!isUuid(id)) return null;
  const { data, error } = await batchRpc("staff_batch", { _batch_id: id });
  if (error && !batchesNotReady(error)) throw new Error("Failed to load the batch");
  return data;
});

/** The signed-in student's own batch of a course. Null when they are in none, or on any error: the page works without it. */
export async function getMyBatch(courseId: string): Promise<MyBatch | null> {
  const { data, error } = await batchRpc("my_batch", { _course_id: courseId });
  return error ? null : data;
}
