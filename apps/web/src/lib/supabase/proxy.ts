import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import { isProtectedPath, safeNextPath } from "@academy/shared/rbac";
import { REF_COOKIE, REF_COOKIE_DAYS } from "@/lib/referral-cookie";

const REF_RE = /^[A-Za-z2-9]{6,12}$/;

/** First touch wins: remember ?ref=CODE only if no referral is remembered yet. Claimed after sign-in. */
function rememberReferral(request: NextRequest, response: NextResponse): NextResponse {
  const ref = request.nextUrl.searchParams.get("ref");
  if (ref && REF_RE.test(ref) && !request.cookies.has(REF_COOKIE)) {
    response.cookies.set(REF_COOKIE, ref.toUpperCase(), {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: "/",
      maxAge: REF_COOKIE_DAYS * 24 * 60 * 60,
    });
  }
  return response;
}

/**
 * Refreshes the Supabase session cookie on every matched request and bounces
 * anonymous users off protected paths. This is a UX gate only: authorisation
 * is enforced again in the DAL (server) and by RLS (database).
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Do not put logic between client creation and getClaims(): it must run to refresh tokens.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const { pathname, search } = request.nextUrl;

  if (!signedIn && isProtectedPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", pathname + search);
    return rememberReferral(request, NextResponse.redirect(url));
  }
  if (signedIn && pathname === "/login") {
    // Honour ?next= (bug B16); safeNextPath keeps it on this site.
    const asked = safeNextPath(request.nextUrl.searchParams.get("next") ?? undefined);
    const url = new URL(asked.startsWith("/login") ? "/dashboard" : asked, request.nextUrl.origin);
    return rememberReferral(request, NextResponse.redirect(url));
  }
  return rememberReferral(request, response);
}
