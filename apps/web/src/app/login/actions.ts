"use server";
import { redirect } from "next/navigation";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { action } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@academy/shared/rbac";
import { publicEnv } from "@/lib/env";
import { oauthStartSchema, otpRequestSchema, otpVerifySchema, phoneRequestSchema, phoneVerifySchema } from "@/lib/validation/auth";
import { oauthProviderEnabled, phoneSignInEnabled } from "@/lib/auth/providers";
import { LOGIN_ERRORS, OAUTH_PROVIDER_LABELS } from "@/lib/auth/sign-in";
import { atLeast, clientIp, hitKeyed, limitConfig, limitKey, recordAuthEvent, tryAgainIn } from "@/lib/limits";

// Brute force and email or SMS bombing: Supabase Auth's own limits (per IP and per address), plus ours below
// (docs/security-hardening.md): codes per number or email per hour, per IP per day, and code checks per IP per hour.
// Every answer takes at least about the same time and never says whether an account exists.

const MIN_MS = 900;
const BAD_CODE = "That code is invalid or has expired.";

/** Seconds to wait when this IP or target is over a limit, else 0. */
async function overSendLimits(kind: "phone" | "email", target: string): Promise<number> {
  const cfg = limitConfig();
  const ip = await clientIp();
  const [perTarget, perIp] = await Promise.all([
    hitKeyed(`otp.${kind}`, limitKey(kind, target), cfg.otpPerTarget),
    ip ? hitKeyed("otp.ip", limitKey("ip", ip), cfg.otpPerIp) : Promise.resolve(0),
  ]);
  return Math.max(perTarget, perIp);
}

async function overVerifyLimit(): Promise<number> {
  const ip = await clientIp();
  return ip ? hitKeyed("otp.verify_ip", limitKey("ip", ip), limitConfig().verifyPerIp) : 0;
}

export const requestOtp = action({ schema: otpRequestSchema, roles: "public" }, async ({ email, next }) => atLeast(MIN_MS, async () => {
  const wait = await overSendLimits("email", email);
  if (wait) {
    await recordAuthEvent("auth.otp_limited", email, { channel: "email" });
    return { status: "error", message: `Too many sign-in emails were asked for. ${tryAgainIn(wait)} Or use the newest email you already have.` };
  }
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
  await recordAuthEvent("auth.otp_requested", email, { channel: "email", sent: !error });
  return { status: "ok", message: "Check your inbox for the sign-in email.", data: { email } };
}));

export const verifyOtp = action({ schema: otpVerifySchema, roles: "public" }, async ({ email, token, next }) => {
  const ok = await atLeast(MIN_MS, async () => {
    // Over the limit gets the same answer as a wrong code, so guessing learns nothing.
    if (await overVerifyLimit()) {
      await recordAuthEvent("auth.otp_limited", email, { channel: "email", step: "verify" });
      return false;
    }
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
    await recordAuthEvent(error ? "auth.otp_failed" : "auth.otp_verified", email, { channel: "email" });
    return !error;
  });
  if (!ok) return { status: "error", message: BAD_CODE, fieldErrors: { token: ["Invalid code"] } };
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

// ---- Mobile number + SMS code (docs/phone-sign-in.md) ----------------------------------------------------------

const PHONE_OFF = "Mobile sign-in isn't switched on yet. Use the email link instead.";

/**
 * Texts a 6-digit code to a mobile already added to an account (profile page). Mobile sign-in never creates an
 * account: profiles need an email (receipts, certificates), so new learners start with email once.
 * The answer is the same whether or not the number is on an account, so nobody can probe which numbers are.
 */
export const requestPhoneOtp = action({ schema: phoneRequestSchema, roles: "public" }, async ({ phone }) => atLeast(MIN_MS, async () => {
  if (!(await phoneSignInEnabled())) return { status: "error", message: PHONE_OFF };
  const wait = await overSendLimits("phone", phone);
  if (wait) {
    await recordAuthEvent("auth.otp_limited", phone, { channel: "sms" });
    return { status: "error", message: `Too many codes were asked for. ${tryAgainIn(wait)} Or use the newest code you already have.` };
  }
  const supabase = createPlainClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await supabase.auth.signInWithOtp({ phone, options: { shouldCreateUser: false, channel: "sms" } });
  if (error && error.status === 429) return { status: "error", message: "Too many codes were sent to this number. Wait a few minutes, or use the newest code you already have." };
  if (error && (error.status ?? 500) >= 500) return { status: "error", message: "We couldn't send the SMS just now. Try again in a few minutes, or use the email link." };
  // A 4xx here means no account has this number (or a number Supabase won't take): answer as if it was sent.
  await recordAuthEvent("auth.otp_requested", phone, { channel: "sms", sent: !error });
  return { status: "ok", message: "If this number is on an account, we sent it a code.", data: { phone } };
}));

export const verifyPhoneOtp = action({ schema: phoneVerifySchema, roles: "public" }, async ({ phone, token, next }) => {
  const ok = await atLeast(MIN_MS, async () => {
    if (await overVerifyLimit()) {
      await recordAuthEvent("auth.otp_limited", phone, { channel: "sms", step: "verify" });
      return false;
    }
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ phone, token, type: "sms" });
    await recordAuthEvent(error ? "auth.otp_failed" : "auth.otp_verified", phone, { channel: "sms" });
    return !error;
  });
  if (!ok) return { status: "error", message: BAD_CODE, fieldErrors: { token: ["Invalid code"] } };
  redirect(safeNextPath(next));
});
