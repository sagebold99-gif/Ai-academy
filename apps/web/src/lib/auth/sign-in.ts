/**
 * Pure helpers for the sign-in screens. No env or network here, so tests can import them.
 */

/** Keys the /login page understands in ?error=. Anything else shows nothing. */
export const LOGIN_ERRORS = {
  auth: "That sign-in link didn't work. Ask for a new one below.",
  expired: "That sign-in link has expired or was already used. Ask for a new one below.",
  other_browser:
    "Open the sign-in link in the same browser where you asked for it. Ask for a new link below and open it on this device.",
  google_off: "Google sign-in isn't set up yet. Use the email link below.",
  suspended: "Your account is suspended. Contact support.",
} as const;

export type LoginErrorKey = keyof typeof LOGIN_ERRORS;

export function loginErrorMessage(key: unknown): string | undefined {
  return typeof key === "string" && Object.hasOwn(LOGIN_ERRORS, key) ? LOGIN_ERRORS[key as LoginErrorKey] : undefined;
}

/**
 * Supabase's public /auth/v1/settings answer lists each external provider as true or false.
 * Returns null when the answer doesn't say, so callers can fall back to trying.
 */
export function providerEnabledFromSettings(body: unknown, provider: string): boolean | null {
  if (!body || typeof body !== "object") return null;
  const external = (body as { external?: unknown }).external;
  if (!external || typeof external !== "object") return null;
  const value = (external as Record<string, unknown>)[provider];
  return typeof value === "boolean" ? value : null;
}

/**
 * Picks the /login error key for a failed email-link or OAuth return.
 * - Supabase sends ?error_code=otp_expired when the link is old or was already used.
 * - A PKCE code opened in another browser has no matching verifier cookie, so the exchange fails with
 *   bad_code_verifier (or the SDK reports the verifier missing). Phone mail apps often open links in their own browser.
 */
export function linkErrorKey(input: { errorCode?: string | null; message?: string | null }): LoginErrorKey {
  const code = (input.errorCode ?? "").toLowerCase();
  const msg = (input.message ?? "").toLowerCase();
  if (code === "otp_expired" || msg.includes("expired")) return "expired";
  if (code === "bad_code_verifier" || code === "flow_state_not_found" || msg.includes("code verifier")) return "other_browser";
  return "auth";
}
