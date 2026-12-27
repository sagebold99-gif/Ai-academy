"use server";
import { refresh } from "next/cache";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { getCodingProfile, refreshStats } from "@/lib/practice/profile";
import { createClient } from "@/lib/supabase/server";
import { codingProfileSchema, deleteCodingProfileSchema, practiceDoneSchema, refreshStatsSchema } from "@/lib/validation/practice";

// The coding_profile_* functions act on the signed-in learner only and check every value again (docs/coding-practice.md).

const LIMIT_READS = { bucket: "coding.refresh", max: 6, windowSeconds: 3600 } as const;

export const saveCodingProfile = action({ schema: codingProfileSchema, rateLimit: LIMITS.settings }, async (input, user) => {
  const { error } = await (await createClient()).rpc("coding_profile_save", {
    _codeforces: input.codeforces, _codewars: input.codewars, _hackerrank: input.hackerrank, _leetcode: input.leetcode,
    _certificates: input.certificates,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  // A new username has no totals yet, so only that site is read.
  const profile = await getCodingProfile();
  if (profile) await refreshStats(user!.id, profile);
  refresh();
  return { status: "ok", message: "Saved" };
});

export const updateTotals = action({ schema: refreshStatsSchema, rateLimit: LIMIT_READS }, async ({ force }, user) => {
  const profile = await getCodingProfile();
  if (!profile) return { status: "error", message: "Something went wrong" };
  await refreshStats(user!.id, profile, force);
  refresh();
  return { status: "ok", message: "Updated" };
});

export const setPracticeDone = action({ schema: practiceDoneSchema }, async ({ problem, done }) => {
  const { error } = await (await createClient()).rpc("practice_set_done", { _problem: problem, _done: done });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  return { status: "ok" };
});

export const deleteCodingProfile = action({ schema: deleteCodingProfileSchema, rateLimit: LIMITS.settings }, async () => {
  const { error } = await (await createClient()).rpc("coding_profile_delete");
  if (error) return { status: "error", message: dbErrorMessage(error) };
  refresh();
  return { status: "ok", message: "Deleted" };
});
