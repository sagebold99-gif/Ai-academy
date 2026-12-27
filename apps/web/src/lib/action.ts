import "server-only";
import type { z } from "zod";
import { getSessionUser, type SessionUser } from "@/lib/auth/dal";
import { hasAnyRole } from "@academy/shared/rbac";
import type { AppRole } from "@/lib/database.types";

import type { ActionState } from "@/lib/action-state";
export type { ActionState } from "@/lib/action-state";

import { createClient } from "@/lib/supabase/server";
import { limitConfig, retryAfterSeconds, tryAgainIn } from "@/lib/limits";

/** At most `max` calls per signed-in user every `windowSeconds`, counted in the database (check_rate_limit). */
export type RateLimit = { bucket: string; max: number; windowSeconds: number };
type Opts<S extends z.ZodType> = { schema: S; roles?: readonly AppRole[] | "public"; rateLimit?: RateLimit | readonly RateLimit[] };

export const TOO_MANY = "Too many tries in a short time. Please wait a few minutes and try again.";

/** Common limits, so the same kind of action gets the same allowance. */
export const LIMITS = {
  money: { bucket: "money", max: 20, windowSeconds: 600 },
  submit: { bucket: "submit", max: 30, windowSeconds: 600 },
  settings: { bucket: "settings", max: 30, windowSeconds: 600 },
  share: { bucket: "share", max: 20, windowSeconds: 600 },
} as const satisfies Record<string, RateLimit>;

/**
 * Seconds to wait when the user is over any of the limits, else 0. Every signed-in action also counts against the
 * general per-minute allowance (LIMIT_API_PER_USER_PER_MINUTE, default 120). Fails open if the counter can't be
 * reached, so a database hiccup never locks people out.
 */
async function overLimit(limits: readonly RateLimit[]): Promise<number> {
  const supabase = await createClient();
  const all = [{ bucket: "api.minute", ...limitConfig().apiPerMinute }, ...limits];
  const results = await Promise.all(all.map(async (limit) => {
    const { data, error } = await supabase.rpc("check_rate_limit", {
      _bucket: limit.bucket,
      _max: limit.max,
      _window_seconds: limit.windowSeconds,
    });
    return !error && data === false ? retryAfterSeconds(limit.windowSeconds) : 0;
  }));
  return Math.max(0, ...results);
}

/**
 * Wraps a server action with: auth (unless "public"), role check, optional per-user rate limit, Zod parsing of FormData.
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
      const limits: readonly RateLimit[] = opts.rateLimit ? (Array.isArray(opts.rateLimit) ? opts.rateLimit : [opts.rateLimit as RateLimit]) : [];
      const wait = await overLimit(limits);
      if (wait) return { status: "error", message: wait > 600 ? `You've reached the limit for this for now. ${tryAgainIn(wait)}` : TOO_MANY };
    }
    const parsed = opts.schema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const k = String(issue.path[0] ?? "_");
        // A problem inside a list item names its item, e.g. "Question 3: Option text is required" (bug B33).
        const at = issue.path[1];
        const msg = k === "questions" && typeof at === "number" && !/^Question \d+:/.test(issue.message)
          ? `Question ${at + 1}: ${issue.message}` : issue.message;
        (fieldErrors[k] ??= []).push(msg);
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
