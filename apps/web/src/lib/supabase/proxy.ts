import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import { canAccess, isProtectedPath, ROUTE_ACL, safeNextPath, type AppRole } from "@academy/shared/rbac";
import { REF_COOKIE, REF_COOKIE_DAYS } from "@/lib/referral-cookie";
import { formatSource, sourceFromVisit, SRC_COOKIE, SRC_COOKIE_DAYS } from "@/lib/source-cookie";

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
 * First touch wins: remember the campaign link (utm_source, utm_medium, utm_campaign) and the landing path only if
 * none is remembered yet. First-party and httpOnly; recorded against the account after sign-in, never sent elsewhere.
 */
function rememberSource(request: NextRequest, response: NextResponse): NextResponse {
  if (request.cookies.has(SRC_COOKIE) || !request.nextUrl.searchParams.has("utm_source")) return response;
  const source = sourceFromVisit((name) => request.nextUrl.searchParams.get(name), request.nextUrl.pathname);
  if (source) {
    response.cookies.set(SRC_COOKIE, formatSource(source), {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: "/",
      maxAge: SRC_COOKIE_DAYS * 24 * 60 * 60,
    });
  }
  return response;
}

/** Everything remembered about how a visitor arrived: the referral code and the campaign link. */
function rememberArrival(request: NextRequest, response: NextResponse): NextResponse {
  return rememberSource(request, rememberReferral(request, response));
}

/** True for paths that need a particular role (ROUTE_ACL entries with roles), like /admin. */
function needsRole(pathname: string): boolean {
  return Object.entries(ROUTE_ACL).some(([prefix, roles]) => roles.length > 0 && (pathname === prefix || pathname.startsWith(prefix + "/")));
}

/**
 * Refreshes the Supabase session cookie on every matched request, bounces anonymous users off protected paths
 * and turns away signed-in people without the role a path needs (the admin gateway). Authorisation is enforced
 * again in the DAL (server) and by RLS (database).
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
    return rememberArrival(request, NextResponse.redirect(url));
  }
  // Role gate, deny by default: /admin (and the other role-only areas) need the role before any page or server
  // action runs. Roles come from the database, not the token, so a removed role stops working at once. If the
  // roles can't be read, the answer is no. Denied /admin visits are written to the audit log.
  if (signedIn && needsRole(pathname)) {
    const { data: roles, error } = await supabase.rpc("current_user_roles");
    if (error || !canAccess(pathname, (roles ?? []) as AppRole[])) {
      if (pathname === "/admin" || pathname.startsWith("/admin/")) {
        await supabase.rpc("log_admin_denied", { _path: pathname.slice(0, 200) }).then(() => {}, () => {});
      }
      const url = request.nextUrl.clone();
      url.pathname = "/forbidden";
      url.search = "";
      url.searchParams.set("next", pathname);
      return rememberArrival(request, NextResponse.redirect(url));
    }
  }
  if (signedIn && pathname === "/login") {
    // Honour ?next= (bug B16); safeNextPath keeps it on this site.
    const asked = safeNextPath(request.nextUrl.searchParams.get("next") ?? undefined);
    const url = new URL(asked.startsWith("/login") ? "/dashboard" : asked, request.nextUrl.origin);
    return rememberArrival(request, NextResponse.redirect(url));
  }
  return rememberArrival(request, response);
}
