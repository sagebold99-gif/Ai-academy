import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@academy/shared/rbac";
import { linkErrorKey } from "@/lib/auth/sign-in";

const next = z.string().max(512).optional();
const tokenHashQuery = z.object({
  token_hash: z.string().min(10).max(512),
  type: z.enum(["email", "magiclink", "signup", "email_change"]),
  next,
});
const codeQuery = z.object({ code: z.string().min(10).max(512), next });

/**
 * Email link leg of sign-in. Handles both shapes Supabase can send:
 * - custom template link: /auth/confirm?token_hash={{ .TokenHash }}&type=email
 * - default template link ({{ .ConfirmationURL }}, PKCE flow): /auth/confirm?code=...
 * The default template is what you get without custom SMTP, so `code` must work.
 */
export async function GET(request: NextRequest) {
  const { origin } = request.nextUrl;
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const supabase = await createClient();

  const byHash = tokenHashQuery.safeParse(params);
  if (byHash.success) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: byHash.data.token_hash, type: byHash.data.type });
    if (error) return NextResponse.redirect(`${origin}/login?error=${linkErrorKey({ errorCode: error.code, message: error.message })}`);
    return NextResponse.redirect(`${origin}${safeNextPath(byHash.data.next)}`);
  }

  const byCode = codeQuery.safeParse(params);
  if (byCode.success) {
    const { error } = await supabase.auth.exchangeCodeForSession(byCode.data.code);
    if (error) return NextResponse.redirect(`${origin}/login?error=${linkErrorKey({ errorCode: error.code, message: error.message })}`);
    return NextResponse.redirect(`${origin}${safeNextPath(byCode.data.next)}`);
  }

  // Supabase sends ?error_code=otp_expired&error_description=... here when the link is old or already used.
  return NextResponse.redirect(`${origin}/login?error=${linkErrorKey({ errorCode: params.error_code, message: params.error_description })}`);
}
