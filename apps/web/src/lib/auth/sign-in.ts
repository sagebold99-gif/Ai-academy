/**
 * Pure helpers for the sign-in screens. No env or network here, so tests can import them.
 */

/**
 * Social sign-in providers the login page can show, in button order.
 * The ids are Supabase's own provider names: LinkedIn is "linkedin_oidc" (the old "linkedin" provider was retired).
 */
export const OAUTH_PROVIDERS = ["google", "github", "linkedin_oidc"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const OAUTH_PROVIDER_LABELS: Record<OAuthProvider, string> = {
  google: "Google",
  github: "GitHub",
  linkedin_oidc: "LinkedIn",
};

/** Keys the /login page understands in ?error=. Anything else shows nothing. */
export const LOGIN_ERRORS = {
  auth: "That sign-in link didn't work. Ask for a new one below.",
  expired: "That sign-in link has expired or was already used. Ask for a new one below.",
  other_browser:
    "Open the sign-in link in the same browser where you asked for it. Ask for a new link below and open it on this device.",
  google_off: "Google sign-in isn't set up yet. Use the email link below.",
  provider_off: "That sign-in option isn't set up yet. Use the email link below.",
  cancelled: "Sign-in was cancelled. Try again, or use the email link below.",
  no_email:
    "We couldn't get a verified email address from that account. Verify an email there first, or use the email link below.",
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

/** Which providers Supabase's public settings show as on. Null when the answer doesn't say for a provider. */
export function providersFromSettings(body: unknown): Record<OAuthProvider, boolean | null> {
  return Object.fromEntries(OAUTH_PROVIDERS.map((p) => [p, providerEnabledFromSettings(body, p)])) as Record<
    OAuthProvider,
    boolean | null
  >;
}

/** The line above the sign-in form: names each switched-on provider, e.g. "Google, GitHub or LinkedIn". */
export function signInIntro(enabled: readonly OAuthProvider[]): string {
  const names = enabled.map((p) => OAUTH_PROVIDER_LABELS[p]);
  if (names.length === 0) return "We email you a sign-in link.";
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
  return `Continue with ${list}, or get an email sign-in link.`;
}

/**
 * Picks the /login error key for a failed email-link or OAuth return.
 * - Supabase sends ?error_code=otp_expired when the link is old or was already used.
 * - GitHub or LinkedIn send ?error=access_denied when the person cancels; Supabase reports an account with no
 *   verified email as "Error getting user email from external provider".
 * - A PKCE code opened in another browser has no matching verifier cookie, so the exchange fails with
 *   bad_code_verifier (or the SDK reports the verifier missing). Phone mail apps often open links in their own browser.
 */
export function linkErrorKey(input: {
  error?: string | null;
  errorCode?: string | null;
  message?: string | null;
}): LoginErrorKey {
  const err = (input.error ?? "").toLowerCase();
  const code = (input.errorCode ?? "").toLowerCase();
  const msg = (input.message ?? "").toLowerCase();
  // OAuth returns: the person pressed Cancel on GitHub or LinkedIn, or the account has no verified email.
  if (err === "access_denied" || code === "access_denied" || msg.includes("cancel")) return "cancelled";
  if (code === "provider_email_needs_verification" || msg.includes("email from external provider")) return "no_email";
  if (code === "otp_expired" || msg.includes("expired")) return "expired";
  if (code === "bad_code_verifier" || code === "flow_state_not_found" || msg.includes("code verifier")) return "other_browser";
  return "auth";
}
