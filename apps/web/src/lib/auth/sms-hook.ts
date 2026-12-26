import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { phoneDigits } from "@/lib/auth/phone";

/**
 * Supabase's "Send SMS" auth hook (docs/phone-sign-in.md). Supabase makes the 6-digit code and POSTs it here,
 * signed the Standard Webhooks way; we hand it to an Indian SMS gateway (MSG91 or 2Factor) that sends it under DLT.
 * The code never goes to a log, a database row or an error message.
 */

/** Requests older or newer than this are refused, so a captured request can't be replayed later. */
const TOLERANCE_SECONDS = 5 * 60;

export type HookHeaders = { id: string | null; timestamp: string | null; signature: string | null };

/**
 * Checks a Standard Webhooks signature (https://www.standardwebhooks.com): HMAC-SHA256 over "id.timestamp.body" with
 * the secret Supabase shows as "v1,whsec_<base64>". The signature header may list several "v1,<base64>" values.
 */
export function verifyHookSignature(body: string, headers: HookHeaders, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !secret) return false;
  const ts = Number(timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > TOLERANCE_SECONDS) return false;
  const key = Buffer.from(secret.replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
  if (key.length === 0) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",", 2);
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** The two fields of the hook's body that we use. Null when the body isn't what Supabase sends. */
export function parseHookBody(body: string): { phone: string; otp: string } | null {
  try {
    const data = JSON.parse(body) as { user?: { phone?: unknown }; sms?: { otp?: unknown } };
    const phone = typeof data.user?.phone === "string" ? phoneDigits(data.user.phone) : "";
    const otp = typeof data.sms?.otp === "string" ? data.sms.otp : "";
    if (!/^[1-9]\d{7,14}$/.test(phone) || !/^\d{4,10}$/.test(otp)) return null;
    return { phone, otp };
  } catch {
    return null;
  }
}

/**
 * 2Factor's "send this OTP" address: /API/V1/{key}/SMS/{phone}/{otp}/{template}. The template is the name of the
 * DLT-approved OTP template in the 2Factor dashboard; without one, 2Factor uses its default OTP template.
 * The address carries the API key, so it is never logged.
 */
export function twoFactorUrl(apiKey: string, phone: string, otp: string, template?: string): string {
  const parts = ["https://2factor.in/API/V1", encodeURIComponent(apiKey), "SMS", phoneDigits(phone), otp];
  if (template) parts.push(encodeURIComponent(template));
  return parts.join("/");
}

/**
 * MSG91's Send OTP call (docs.msg91.com/otp/sendotp): POST /api/v5/otp with the authkey in a header. We pass our own
 * code in `otp`, so MSG91 only delivers it; Supabase still checks the code. The template is an OTP template in MSG91's
 * OTP section whose text matches the DLT-approved template, with ##OTP## where DLT has {#var#}.
 */
export function msg91Url(templateId: string, phone: string, otp: string): string {
  const q = new URLSearchParams({
    template_id: templateId,
    mobile: phoneDigits(phone),
    otp,
    otp_length: String(otp.length),
    realTimeResponse: "1",
  });
  return `https://control.msg91.com/api/v5/otp?${q.toString()}`;
}

export type SmsResult = { ok: true } | { ok: false; reason: string };

/** Sends the code through the gateway set in SMS_PROVIDER: "msg91" or "2factor" (see docs/phone-sign-in.md). */
export async function sendOtpSms(phone: string, otp: string): Promise<SmsResult> {
  const provider = (process.env.SMS_PROVIDER ?? "").trim().toLowerCase();
  if (provider === "msg91") return sendViaMsg91(phone, otp);
  if (provider === "2factor") return sendViaTwoFactor(phone, otp);
  return { ok: false, reason: "SMS_PROVIDER is not set" };
}

async function sendViaMsg91(phone: string, otp: string): Promise<SmsResult> {
  const key = (process.env.MSG91_AUTHKEY ?? "").trim();
  if (!key) return { ok: false, reason: "MSG91_AUTHKEY is not set" };
  const templateId = (process.env.MSG91_OTP_TEMPLATE_ID ?? "").trim();
  if (!templateId) return { ok: false, reason: "MSG91_OTP_TEMPLATE_ID is not set" };
  try {
    const res = await fetch(msg91Url(templateId, phone, otp), {
      method: "POST",
      headers: { authkey: key, "content-type": "application/json" },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json().catch(() => null)) as { type?: string; message?: string } | null;
    if (res.ok && data?.type === "success") return { ok: true };
    // MSG91's message explains a refusal (template, balance, number). It never contains the code.
    return { ok: false, reason: `MSG91 answered ${res.status}: ${String(data?.message ?? "no details").slice(0, 120)}` };
  } catch (e) {
    return { ok: false, reason: e instanceof Error && e.name === "TimeoutError" ? "MSG91 timed out" : "MSG91 could not be reached" };
  }
}

async function sendViaTwoFactor(phone: string, otp: string): Promise<SmsResult> {
  const key = (process.env.TWOFACTOR_API_KEY ?? "").trim();
  if (!key) return { ok: false, reason: "TWOFACTOR_API_KEY is not set" };
  const template = (process.env.TWOFACTOR_OTP_TEMPLATE ?? "").trim() || undefined;
  try {
    const res = await fetch(twoFactorUrl(key, phone, otp, template), { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const data = (await res.json().catch(() => null)) as { Status?: string; Details?: string } | null;
    if (res.ok && data?.Status === "Success") return { ok: true };
    // 2Factor's Details explains a refusal (low balance, bad number). It never contains the code.
    return { ok: false, reason: `2Factor answered ${res.status}: ${String(data?.Details ?? "no details").slice(0, 120)}` };
  } catch (e) {
    return { ok: false, reason: e instanceof Error && e.name === "TimeoutError" ? "2Factor timed out" : "2Factor could not be reached" };
  }
}
