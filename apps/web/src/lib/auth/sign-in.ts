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
  expired:
    "That sign-in link was already used or is too old. Ask for a new one below and open only the newest email. If you have a code, type it instead.",
  other_browser:
    "That older sign-in link only works in the browser where you asked for it. Ask for a new one below: new links work in any browser.",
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
export function signInIntro(enabled: readonly OAuthProvider[], phone = false): string {
  const names = enabled.map((p) => OAUTH_PROVIDER_LABELS[p]);
  const own = phone ? "an email sign-in link or an SMS code" : "an email sign-in link";
  if (names.length === 0) return phone ? "We email you a sign-in link, or text a code to your mobile." : "We email you a sign-in link.";
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
  return `Continue with ${list}, or get ${own}.`;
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
  // Supabase also sends error=access_denied with an expired or reused email link, so check the code first.
  if (code === "otp_expired" || msg.includes("expired")) return "expired";
  // OAuth returns: the person pressed Cancel on GitHub or LinkedIn, or the account has no verified email.
  if (err === "access_denied" || code === "access_denied" || msg.includes("cancel")) return "cancelled";
  if (code === "provider_email_needs_verification" || msg.includes("email from external provider")) return "no_email";
  if (code === "bad_code_verifier" || code === "flow_state_not_found" || msg.includes("code verifier")) return "other_browser";
  return "auth";
}

/**
 * Reads the part after # that Supabase adds when an email link signs in without PKCE (the implicit flow):
 * either the new session's tokens, or an error such as otp_expired. Returns null when the fragment has neither.
 */
export function parseLinkFragment(
  hash: string,
):
  | { kind: "session"; accessToken: string; refreshToken: string }
  | { kind: "error"; key: LoginErrorKey }
  | null {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (accessToken && refreshToken) return { kind: "session", accessToken, refreshToken };
  if (params.has("error") || params.has("error_code")) {
    return {
      kind: "error",
      key: linkErrorKey({
        error: params.get("error"),
        errorCode: params.get("error_code"),
        message: params.get("error_description"),
      }),
    };
  }
  return null;
}

/** Link types the sign-in email can carry. Supabase accepts "email" for both a new and a returning learner. */
export const EMAIL_LINK_TYPES = ["email", "magiclink", "signup"] as const;
export type EmailLinkType = (typeof EMAIL_LINK_TYPES)[number];

/**
 * Reads the query of a /auth/email link. The email template links here instead of to Supabase's verify URL, so
 * a mail scanner that opens every link (Zoho, Outlook Safe Links, Mimecast) only loads a page and uses up nothing:
 * the token is spent only when a person presses the button. Found 2026-12-25 when Zoho used up every test code.
 */
export function parseEmailLink(params: Record<string, string | string[] | undefined>): {
  tokenHash: string;
  type: EmailLinkType;
  next: string;
} | null {
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const tokenHash = one(params.token_hash);
  const type = one(params.type) ?? "email";
  if (!tokenHash || !/^[A-Za-z0-9_-]{10,512}$/.test(tokenHash)) return null;
  if (!(EMAIL_LINK_TYPES as readonly string[]).includes(type)) return null;
  return { tokenHash, type: type as EmailLinkType, next: nextFromRedirectTo(one(params.redirect_to)) };
}

/**
 * The email template passes {{ .RedirectTo }}, which the login page sets to <site>/auth/link?next=<path>.
 * Only the path in ?next= is kept, and only if it is a safe same-site path; anything else goes to /dashboard.
 */
export function nextFromRedirectTo(redirectTo: string | undefined): string {
  const fallback = "/dashboard";
  if (!redirectTo) return fallback;
  try {
    const u = new URL(redirectTo, "http://x.invalid");
    const next = u.searchParams.get("next");
    if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
    if (/[\u0000-\u001f]/.test(next)) return fallback;
    const n = new URL(next, "http://x.invalid");
    if (n.origin !== "http://x.invalid") return fallback;
    return n.pathname + n.search + n.hash;
  } catch {
    return fallback;
  }
}
