"use server";
import { redirect } from "next/navigation";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { action } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@academy/shared/rbac";
import { publicEnv } from "@/lib/env";
import { oauthStartSchema, otpRequestSchema, otpVerifySchema } from "@/lib/validation/auth";
import { oauthProviderEnabled } from "@/lib/auth/providers";
import { LOGIN_ERRORS, OAUTH_PROVIDER_LABELS } from "@/lib/auth/sign-in";

// Brute force / email bombing is throttled by Supabase Auth rate limits (per-IP + per-email).
// App-level limits (Upstash/Vercel KV) land in Phase 7.

export const requestOtp = action({ schema: otpRequestSchema, roles: "public" }, async ({ email, next }) => {
  // No PKCE here on purpose. A PKCE link only works in the browser that asked for it (it needs that browser's
  // verifier cookie), so it failed whenever the email was opened on a phone or in a mail app's own browser.
  // Without PKCE the link carries the session after the #, and /auth/link finishes sign-in in whatever browser opens it.
  const supabase = createPlainClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/link?next=${encodeURIComponent(safeNextPath(next))}`,
    },
  });
  // Don't reveal whether the account exists; only surface rate limiting and a failed send.
  if (error && error.status === 429) return { status: "error", message: "Too many sign-in emails were sent in the last hour. Try again later, or use the newest email you already have." };
  // A 5xx means Supabase could not send the email at all (for example the SMTP login was refused). Saying
  // "We emailed you" then sends the learner to an inbox that will stay empty (found 2026-12-24).
  if (error && (error.status ?? 500) >= 500) return { status: "error", message: "We couldn't send the sign-in email just now. Try again in a few minutes." };
  return { status: "ok", message: "Check your inbox for the sign-in email.", data: { email } };
});

export const verifyOtp = action({ schema: otpVerifySchema, roles: "public" }, async ({ email, token, next }) => {
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) return { status: "error", message: "That code is invalid or has expired.", fieldErrors: { token: ["Invalid code"] } };
  redirect(safeNextPath(next));
});

export const signInWithOAuth = action({ schema: oauthStartSchema, roles: "public" }, async ({ provider, next }) => {
  // The page hides a provider's button while it is off; this covers a page that was open before the setting changed.
  if (!(await oauthProviderEnabled(provider))) return { status: "error", message: LOGIN_ERRORS.provider_off };
  const supabase = await createClient();
  // Never derive the callback from request headers (host-header injection). Add each URL to Supabase's redirect allow-list.
  const redirectTo = `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/callback?next=${encodeURIComponent(safeNextPath(next))}`;
  const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } });
  if (error || !data.url) return { status: "error", message: `Could not start ${OAUTH_PROVIDER_LABELS[provider]} sign-in.` };
  redirect(data.url);
});
