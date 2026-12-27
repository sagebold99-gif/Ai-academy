"use server";
import { cookies } from "next/headers";
import { getSessionUser } from "@/lib/auth/dal";
import { noteSignupSource } from "@/lib/signup-source";
import { SRC_COOKIE } from "@/lib/source-cookie";
import { createClient } from "@/lib/supabase/server";

/**
 * Records the campaign link the signed-in person first arrived with (the aia_src cookie set by the proxy). The
 * database keeps the first one it is given. The cookie is removed once it is saved or turns out not to be ours;
 * if the database can't take it yet, it stays for the next visit. Never throws: a sign-up source must not break a page.
 */
export async function claimSourceFromCookie(): Promise<void> {
  try {
    const jar = await cookies();
    const raw = jar.get(SRC_COOKIE)?.value;
    if (!raw) return;
    const user = await getSessionUser();
    if (!user) return;
    const result = await noteSignupSource(await createClient(), raw);
    if (result !== "failed") jar.delete(SRC_COOKIE);
  } catch {
    // Nothing to do: the cookie stays and the next visit tries again.
  }
}
