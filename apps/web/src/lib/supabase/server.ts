import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/database.types";

/** Request-scoped client. Runs as the signed-in user, so every query is subject to RLS. */
export async function createClient() {
  const cookieStore = await cookies();
  // supabase-js reads the clock (Date.now) while it loads the session from the cookies. With cacheComponents,
  // cookies() can resolve during a runtime prefetch, where reading the clock is a prerender error (seen on production
  // 2026-12-21 for signed-in visitors on /dashboard, /admin, /paths/[slug] and more). Everything after connection()
  // runs only for the real request. Never call this inside "use cache" (cookies() already forbids that).
  await connection();
  return createServerClient<Database>(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: cookies are read-only there. The proxy refreshes the session.
        }
      },
    },
  });
}
