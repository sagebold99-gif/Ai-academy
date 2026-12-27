import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { serviceDb } from "@/lib/supabase/service";
import { retryAfterSeconds } from "@/lib/limit-text";
export { retryAfterSeconds, tryAgainIn } from "@/lib/limit-text";

/**
 * Per-person and per-number limits (docs/security-hardening.md, "Limits"). Each number can be changed with an
 * environment variable in Vercel without a code change; start generous and tighten from the logs. All limits fail
 * open: if the counter can't be reached, the request goes through, so a database hiccup never locks people out.
 */

function envInt(name: string, fallback: number, min = 1, max = 100_000): number {
  const n = Number((process.env[name] ?? "").trim());
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

export type Window = { max: number; windowSeconds: number };

/** Read at call time, so a changed environment variable applies on the next deploy without code changes. */
export const limitConfig = () => ({
  /** Tutor and Ada questions per person per hour. */
  tutorPerHour: { max: envInt("LIMIT_TUTOR_PER_HOUR", 30), windowSeconds: 3600 },
  /** Sign-in codes sent to one phone number or email address per hour. */
  otpPerTarget: { max: envInt("LIMIT_OTP_PER_TARGET_PER_HOUR", 5), windowSeconds: 3600 },
  /** Sign-in codes asked for from one IP address per day. */
  otpPerIp: { max: envInt("LIMIT_OTP_PER_IP_PER_DAY", 20), windowSeconds: 86_400 },
  /** Code checks from one IP address per hour (guessing codes). */
  verifyPerIp: { max: envInt("LIMIT_OTP_VERIFY_PER_IP_PER_HOUR", 30), windowSeconds: 3600 },
  /** Any signed-in form submission or API call, per person per minute. */
  apiPerMinute: { max: envInt("LIMIT_API_PER_USER_PER_MINUTE", 120), windowSeconds: 60 },
});

/**
 * A one-way key for a phone number, email or IP, so the limit table never holds the real value. Set
 * RATE_LIMIT_SALT in Vercel (any long random text) so the keys can't be matched back by trying every number.
 */
export function limitKey(kind: "phone" | "email" | "ip", value: string): string {
  const salt = process.env.RATE_LIMIT_SALT || process.env.SUPABASE_SECRET_KEY || "ai-academy";
  return createHash("sha256").update(`${salt}\u0000${kind}\u0000${value.trim().toLowerCase()}`).digest("hex");
}

/**
 * The caller's IP address. On Vercel, x-real-ip and x-forwarded-for are set by Vercel itself. When the site sits
 * behind the Cloudflare proxy, those hold a Cloudflare address, so set TRUST_CF_CONNECTING_IP=1 to read
 * cf-connecting-ip instead (only then: without the proxy, anyone could send that header).
 */
export async function clientIp(): Promise<string | null> {
  const h = await headers();
  if (process.env.TRUST_CF_CONNECTING_IP === "1") {
    const cf = h.get("cf-connecting-ip")?.trim();
    if (cf) return cf;
  }
  return h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

/** One hit against a keyed limit (no sign-in needed). Returns seconds to wait when over, else 0. */
export async function hitKeyed(bucket: string, key: string, w: Window): Promise<number> {
  const db = serviceDb();
  if (!db) return 0;
  const { data, error } = await db.rpc("check_keyed_rate_limit", { _bucket: bucket, _subject: key, _max: w.max, _window_seconds: w.windowSeconds });
  return !error && data === false ? retryAfterSeconds(w.windowSeconds) : 0;
}

/** "+91 ••••••3210" style for the audit log: the database refuses anything without stars, so use * here. */
export const maskForLog = (s: string) => {
  const t = s.trim();
  if (t.includes("@")) {
    const [user = "", domain = ""] = t.split("@");
    return `${user.slice(0, 1)}***@${domain}`.slice(0, 80);
  }
  const digits = t.replace(/[^\d+]/g, "");
  return `${digits.slice(0, 3)}******${digits.slice(-4)}`.slice(0, 80);
};

/** Writes a sign-in code event to the audit log. Never throws: logging must not break sign-in. */
export async function recordAuthEvent(
  action: "auth.otp_requested" | "auth.otp_verified" | "auth.otp_failed" | "auth.otp_limited",
  target: string,
  metadata: Record<string, string | number | boolean> = {},
): Promise<void> {
  const db = serviceDb();
  if (!db) return;
  try {
    await db.rpc("record_auth_event", { _action: action, _who: maskForLog(target), _metadata: metadata });
  } catch {
    // ignore
  }
}

/**
 * Keeps sign-in answers about equally slow whether the account exists, the code was right, or a limit was hit,
 * so timing doesn't tell anyone which numbers or emails are registered.
 */
export async function atLeast<T>(ms: number, work: () => Promise<T>): Promise<T> {
  const until = Date.now() + ms + Math.floor(Math.random() * 150);
  try {
    return await work();
  } finally {
    const left = until - Date.now();
    if (left > 0) await new Promise((r) => setTimeout(r, left));
  }
}
