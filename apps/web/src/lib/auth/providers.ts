import "server-only";
import { publicEnv } from "@/lib/env";
import { OAUTH_PROVIDERS, providersFromSettings, type OAuthProvider } from "@/lib/auth/sign-in";
import { phoneEnabledFromSettings } from "@/lib/auth/phone";

/** Supabase's public auth settings (/auth/v1/settings), cached for a minute. Null when they can't be read. */
async function authSettings(): Promise<unknown | null> {
  try {
    const res = await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * Which Supabase OAuth providers (Google, GitHub, LinkedIn) are switched on for this project.
 * Supabase answers /authorize for a disabled provider with a raw JSON 400 ("provider is not enabled"),
 * which the browser shows instead of our page, so we read the public settings first and only show buttons that work.
 * Switching a provider on or off in Supabase shows or hides its button within a minute; no app variable or redeploy.
 * When the settings can't be read, a provider counts as on, so a hiccup here never hides a working button for long.
 */
export async function oauthProvidersEnabled(): Promise<Record<OAuthProvider, boolean>> {
  const allOn = Object.fromEntries(OAUTH_PROVIDERS.map((p) => [p, true])) as Record<OAuthProvider, boolean>;
  const body = await authSettings();
  if (body === null) return allOn;
  const found = providersFromSettings(body);
  return Object.fromEntries(OAUTH_PROVIDERS.map((p) => [p, found[p] ?? true])) as Record<OAuthProvider, boolean>;
}

/** The switched-on providers, in button order. */
export async function enabledOAuthProviders(): Promise<OAuthProvider[]> {
  const on = await oauthProvidersEnabled();
  return OAUTH_PROVIDERS.filter((p) => on[p]);
}

export async function oauthProviderEnabled(provider: OAuthProvider): Promise<boolean> {
  return (await oauthProvidersEnabled())[provider];
}

/**
 * Mobile sign-in shows only once phone sign-in is switched on in Supabase (Authentication > Sign In / Providers > Phone)
 * and an SMS sender is set up (docs/phone-sign-in.md). Unlike the social buttons it stays hidden when the settings
 * can't be read: email sign-in is always there, and a mobile box that can't send a code is worse than none.
 * Switching Phone on or off in Supabase shows or hides it within a minute; no app variable or redeploy.
 */
export async function phoneSignInEnabled(): Promise<boolean> {
  return phoneEnabledFromSettings(await authSettings()) ?? false;
}
