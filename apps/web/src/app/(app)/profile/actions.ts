"use server";
import { revalidatePath } from "next/cache";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { profileUpdateSchema } from "@/lib/validation/profile";
import { phoneLinkSchema, phoneLinkVerifySchema } from "@/lib/validation/auth";
import { phoneSignInEnabled } from "@/lib/auth/providers";

export const updateProfile = action({ schema: profileUpdateSchema, rateLimit: LIMITS.settings }, async (input, user) => {
  const supabase = await createClient();
  // RLS restricts to own row; column grants restrict which fields; DB trigger writes the audit diff.
  const { error } = await supabase.from("profiles").update(input).eq("id", user!.id);
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/", "layout");
  return { status: "ok", message: "Profile saved" };
});

// ---- Sign-in mobile (docs/phone-sign-in.md) --------------------------------------------------------------------

/** Texts a code to the new number. Supabase keeps the old sign-in mobile until the code is confirmed. */
export const linkPhone = action({ schema: phoneLinkSchema, rateLimit: LIMITS.settings }, async ({ phone }) => {
  if (!(await phoneSignInEnabled())) return { status: "error", message: "Mobile sign-in isn't switched on yet." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ phone });
  if (error?.code === "phone_exists") return { status: "error", message: "That number is already on another account.", fieldErrors: { phone: ["Already on another account"] } };
  if (error && error.status === 429) return { status: "error", message: "Too many codes were sent. Wait a few minutes and try again." };
  if (error) return { status: "error", message: "We couldn't send the SMS just now. Try again in a few minutes." };
  return { status: "ok", message: "Code sent.", data: { phone } };
});

export const confirmPhone = action({ schema: phoneLinkVerifySchema, rateLimit: LIMITS.settings }, async ({ phone, token }) => {
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ phone, token, type: "phone_change" });
  if (error) return { status: "error", message: "That code is invalid or has expired.", fieldErrors: { token: ["Invalid code"] } };
  revalidatePath("/profile");
  return { status: "ok", message: "Mobile added. You can now sign in with it." };
});
