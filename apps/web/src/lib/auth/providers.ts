import "server-only";
import { publicEnv } from "@/lib/env";
import { providerEnabledFromSettings } from "@/lib/auth/sign-in";

/**
 * Whether a Supabase OAuth provider is switched on for this project.
 * Supabase answers /authorize for a disabled provider with a raw JSON 400 ("provider is not enabled"),
 * which the browser shows instead of our page, so we check the public settings first.
 * Returns true when the settings can't be read, so a hiccup here never hides a working button for long.
 */
export async function oauthProviderEnabled(provider: "google"): Promise<boolean> {
  try {
    const res = await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return true;
    return providerEnabledFromSettings(await res.json(), provider) ?? true;
  } catch {
    return true;
  }
}
