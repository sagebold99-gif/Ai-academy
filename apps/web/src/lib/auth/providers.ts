import "server-only";
import { publicEnv } from "@/lib/env";
import { OAUTH_PROVIDERS, providersFromSettings, type OAuthProvider } from "@/lib/auth/sign-in";

/**
 * Which Supabase OAuth providers (Google, GitHub, LinkedIn) are switched on for this project.
 * Supabase answers /authorize for a disabled provider with a raw JSON 400 ("provider is not enabled"),
 * which the browser shows instead of our page, so we read the public settings first and only show buttons that work.
 * Switching a provider on or off in Supabase shows or hides its button within a minute; no app variable or redeploy.
 * When the settings can't be read, a provider counts as on, so a hiccup here never hides a working button for long.
 */
export async function oauthProvidersEnabled(): Promise<Record<OAuthProvider, boolean>> {
  const allOn = Object.fromEntries(OAUTH_PROVIDERS.map((p) => [p, true])) as Record<OAuthProvider, boolean>;
  try {
    const res = await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return allOn;
    const found = providersFromSettings(await res.json());
    return Object.fromEntries(OAUTH_PROVIDERS.map((p) => [p, found[p] ?? true])) as Record<OAuthProvider, boolean>;
  } catch {
    return allOn;
  }
}

/** The switched-on providers, in button order. */
export async function enabledOAuthProviders(): Promise<OAuthProvider[]> {
  const on = await oauthProvidersEnabled();
  return OAUTH_PROVIDERS.filter((p) => on[p]);
}

export async function oauthProviderEnabled(provider: OAuthProvider): Promise<boolean> {
  return (await oauthProvidersEnabled())[provider];
}
