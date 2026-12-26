import { parseHookBody, sendOtpSms, verifyHookSignature } from "@/lib/auth/sms-hook";

// Supabase Auth > Hooks > Send SMS points here (HTTPS). See docs/phone-sign-in.md.
// Without SEND_SMS_HOOK_SECRET the address answers 404, so nothing can use it until the hook is set up.

const hookError = (status: number, message: string) =>
  Response.json({ error: { http_code: status, message } }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const secret = (process.env.SEND_SMS_HOOK_SECRET ?? "").trim();
  if (!secret) return new Response(null, { status: 404 });

  const body = await req.text();
  const signed = verifyHookSignature(body, {
    id: req.headers.get("webhook-id"),
    timestamp: req.headers.get("webhook-timestamp"),
    signature: req.headers.get("webhook-signature"),
  }, secret);
  if (!signed) return hookError(401, "Invalid signature");

  const parsed = parseHookBody(body);
  if (!parsed) return hookError(400, "Missing phone or code");

  const sent = await sendOtpSms(parsed.phone, parsed.otp);
  if (!sent.ok) {
    // The reason names the gateway problem only; the code and the full number stay out of the logs.
    console.error(`[sms-hook] SMS not sent to ...${parsed.phone.slice(-4)}: ${sent.reason}`);
    // Supabase shows this message to the app, which turns any failure into "We couldn't send the code".
    return hookError(502, "SMS could not be sent");
  }
  return Response.json({}, { headers: { "Cache-Control": "no-store" } });
}
