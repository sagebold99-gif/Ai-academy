import "server-only";
import type { z } from "zod";
import { getSessionUser, type SessionUser } from "@/lib/auth/dal";
import { hasAnyRole } from "@academy/shared/rbac";
import type { AppRole } from "@/lib/database.types";

import type { ActionState } from "@/lib/action-state";
export type { ActionState } from "@/lib/action-state";

type Opts<S extends z.ZodType> = { schema: S; roles?: readonly AppRole[] | "public" };

/**
 * Wraps a server action with: auth (unless "public"), role check, Zod parsing of FormData.
 * Every mutation in the app goes through this, so none can forget a check.
 */
export function action<S extends z.ZodType, R>(
  opts: Opts<S>,
  handler: (input: z.output<S>, user: SessionUser | null) => Promise<ActionState<R>>,
) {
  // `_prev` is typed loosely so every action fits the shared form components.
  return async (_prev: ActionState, formData: FormData): Promise<ActionState<R>> => {
    let user: SessionUser | null = null;
    if (opts.roles !== "public") {
      user = await getSessionUser();
      if (!user || user.profile.is_suspended) return { status: "error", message: "Not signed in" };
      if (!hasAnyRole(user.roles, opts.roles ?? [])) return { status: "error", message: "Forbidden" };
    }
    const parsed = opts.schema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const k = String(issue.path[0] ?? "_");
        (fieldErrors[k] ??= []).push(issue.message);
      }
      return { status: "error", message: "Please fix the highlighted fields", fieldErrors };
    }
    return handler(parsed.data, user);
  };
}

/** Map Postgres/PostgREST errors to safe user-facing messages (never leak SQL). */
export function dbErrorMessage(err: { code?: string; message?: string } | null): string {
  if (!err) return "Something went wrong";
  if (err.code === "42501") return err.message === "forbidden" ? "Forbidden" : err.message ?? "Not allowed";
  if (err.code === "P0002") return "Not found";
  // Our own RPCs raise 22023/23514 with short, user-facing messages; constraint
  // violations raised by Postgres itself ("new row … violates …") stay generic.
  const own = err.message && !/violates|relation|constraint|column/i.test(err.message);
  if (err.code === "22023") return own ? capitalise(err.message!) : "One of the values is not valid";
  if (err.code === "23514") return own ? capitalise(err.message!) : "One of the values is not in the allowed format";
  if (err.code === "23505") return "That already exists. Try a different slug or name.";
  if (err.code === "23503") return "A linked item no longer exists or is still in use";
  if (err.code === "40001") return "Something changed while you were working. Please try again.";
  return "Something went wrong";
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
