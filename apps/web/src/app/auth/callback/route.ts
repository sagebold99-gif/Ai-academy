import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@academy/shared/rbac";
import { linkErrorKey } from "@/lib/auth/sign-in";

const query = z.object({ code: z.string().min(10).max(512), next: z.string().max(512).optional() });

/** OAuth (PKCE) return leg: exchange ?code for a session cookie. */
export async function GET(request: NextRequest) {
  const { origin } = request.nextUrl;
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) {
    const sp = request.nextUrl.searchParams;
    return NextResponse.redirect(`${origin}/login?error=${linkErrorKey({ error: sp.get("error"), errorCode: sp.get("error_code"), message: sp.get("error_description") })}`);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(parsed.data.code);
  if (error) return NextResponse.redirect(`${origin}/login?error=${linkErrorKey({ errorCode: error.code, message: error.message })}`);
  return NextResponse.redirect(`${origin}${safeNextPath(parsed.data.next)}`);
}
