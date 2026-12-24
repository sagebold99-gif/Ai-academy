import { ROLE_LABEL, ROUTE_ACL, safeNextPath } from "@academy/shared/rbac";
import type { AppRole } from "@academy/shared/roles";

/** The roles a protected path asks for (longest matching prefix), or [] when none is set. */
export function rolesNeededFor(pathname: string): readonly AppRole[] {
  const prefix = Object.keys(ROUTE_ACL)
    .filter((p) => pathname === p || pathname.startsWith(p + "/"))
    .sort((a, b) => b.length - a.length)[0];
  return prefix ? (ROUTE_ACL[prefix] ?? []) : [];
}

function joinOr(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
}

export type ForbiddenCopy = {
  /** Where the person tried to go, kept on this site; null when unknown. */
  next: string | null;
  /** "You're signed in as x@y.com (Student)." or null when signed out. */
  signedInAs: string | null;
  /** "This page needs an Admin account." or a general line when the path is unknown. */
  needs: string;
};

/**
 * Text for the 403 page. Rishi hit "no access" on /admin while signed in with a student
 * account and read it as admin being broken (Dec 24), so the page now says which account
 * is signed in and what the page needs, with a way to switch accounts.
 */
export function forbiddenCopy(input: {
  next?: string | null;
  email?: string | null;
  roles?: readonly AppRole[];
}): ForbiddenCopy {
  const raw = typeof input.next === "string" ? input.next : null;
  const safe = raw ? safeNextPath(raw, "") : "";
  const next = safe && !safe.startsWith("/forbidden") && !safe.startsWith("/login") ? safe : null;

  const roles = input.roles ?? [];
  const labels = roles.length ? roles.map((r) => ROLE_LABEL[r] ?? r).join(", ") : "no role";
  const signedInAs = input.email ? `You're signed in as ${input.email} (${labels}).` : null;

  const needed = next ? rolesNeededFor(new URL(next, "http://x.invalid").pathname) : [];
  const neededLabels = needed.map((r) => ROLE_LABEL[r] ?? r);
  const article = /^[aeiou]/i.test(neededLabels[0] ?? "") ? "an" : "a";
  const needs = neededLabels.length
    ? `This page needs ${article} ${joinOr(neededLabels)} account.`
    : "This account can't open that page.";
  return { next, signedInAs, needs };
}
