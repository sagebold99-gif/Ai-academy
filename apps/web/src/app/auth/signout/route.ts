import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@academy/shared/rbac";
import { createClient } from "@/lib/supabase/server";

/** POST only (CSRF-safe: Next server forms + SameSite=Lax cookies; GET would allow <img> logout). */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  // Optional ?next (form field) so "Sign in with another account" lands back on the page they wanted.
  let next = "";
  try {
    const form = await request.formData();
    const v = form.get("next");
    next = typeof v === "string" ? safeNextPath(v, "") : "";
  } catch {
    next = "";
  }
  const url = new URL("/login", request.url);
  if (next && !next.startsWith("/login")) url.searchParams.set("next", next);
  return NextResponse.redirect(url, { status: 303 });
}
