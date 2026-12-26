"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@academy/shared/rbac";
import { EMAIL_LINK_TYPES, linkErrorKey } from "@/lib/auth/sign-in";

const schema = z.object({
  token_hash: z.string().regex(/^[A-Za-z0-9_-]{10,512}$/),
  type: z.enum(EMAIL_LINK_TYPES),
  next: z.string().max(512).optional(),
});

/** Spends the email link's token. Runs only on the button press (a POST), never on a page load. */
export async function finishEmailSignIn(formData: FormData) {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect("/login?error=auth");
  const next = safeNextPath(parsed.data.next);
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: parsed.data.token_hash, type: parsed.data.type });
  if (error) {
    // Pressed twice, or opened in two tabs: this browser may already be signed in from the first press.
    const { data } = await supabase.auth.getUser();
    if (data.user) redirect(next);
    redirect(`/login?error=${linkErrorKey({ errorCode: error.code, message: error.message })}&next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}
