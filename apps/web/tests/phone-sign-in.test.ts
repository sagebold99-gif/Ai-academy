import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { maskPhone, phoneDigits, phoneEnabledFromSettings, toE164 } from "@/lib/auth/phone";
import { msg91Url, parseHookBody, sendOtpSms, twoFactorUrl, verifyHookSignature } from "@/lib/auth/sms-hook";
import { phoneRequestSchema, phoneVerifySchema } from "@/lib/validation/auth";
import { signInIntro } from "@/lib/auth/sign-in";

describe("toE164", () => {
  it("builds Indian numbers from what people type", () => {
    expect(toE164("91", "98765 43210")).toBe("+919876543210");
    expect(toE164("91", "098765-43210")).toBe("+919876543210");
    expect(toE164("91", "919876543210")).toBe("+919876543210");
    expect(toE164("91", "+91 98765 43210")).toBe("+919876543210");
  });
  it("refuses numbers that can't be Indian mobiles", () => {
    expect(toE164("91", "12345 67890")).toBeNull();
    expect(toE164("91", "98765")).toBeNull();
    expect(toE164("91", "abc")).toBeNull();
    expect(toE164("91", "")).toBeNull();
  });
  it("uses the picked country code, or the number's own +", () => {
    expect(toE164("353", "087 123 4567")).toBe("+353871234567");
    expect(toE164("91", "+44 7700 900123")).toBe("+447700900123");
    expect(toE164("1", "(415) 555-0100")).toBe("+14155550100");
  });
});

describe("maskPhone", () => {
  it("shows only the country code and last 4 digits", () => {
    expect(maskPhone("+919876543210")).toBe("+91 ••••••3210");
    expect(maskPhone("919876543210")).toBe("+91 ••••••3210");
    expect(maskPhone("+353871234567")).toBe("+353 •••••4567");
  });
});

describe("phoneEnabledFromSettings", () => {
  it("reads external.phone", () => {
    expect(phoneEnabledFromSettings({ external: { phone: true } })).toBe(true);
    expect(phoneEnabledFromSettings({ external: { phone: false } })).toBe(false);
    expect(phoneEnabledFromSettings({ external: {} })).toBeNull();
    expect(phoneEnabledFromSettings(null)).toBeNull();
  });
});

describe("phone schemas", () => {
  it("turns the form into E.164 and defaults to +91", () => {
    const r = phoneRequestSchema.safeParse({ phone: "98765 43210", next: "/dashboard" });
    expect(r.success && r.data).toEqual({ phone: "+919876543210", next: "/dashboard" });
  });
  it("puts a bad number on the phone field", () => {
    const r = phoneRequestSchema.safeParse({ country_code: "91", phone: "12345" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["phone"]);
  });
  it("refuses a country code we don't offer", () => {
    expect(phoneRequestSchema.safeParse({ country_code: "999", phone: "98765 43210" }).success).toBe(false);
  });
  it("wants a 6-digit code", () => {
    expect(phoneVerifySchema.safeParse({ phone: "+919876543210", token: "123456" }).success).toBe(true);
    expect(phoneVerifySchema.safeParse({ phone: "+919876543210", token: "12345" }).success).toBe(false);
  });
});

describe("signInIntro with mobile", () => {
  it("mentions the SMS code only when mobile sign-in is on", () => {
    expect(signInIntro([], true)).toBe("We email you a sign-in link, or text a code to your mobile.");
    expect(signInIntro(["github"], true)).toBe("Continue with GitHub, or get an email sign-in link or an SMS code.");
    expect(signInIntro(["github"])).toBe("Continue with GitHub, or get an email sign-in link.");
  });
});

// ---- Send SMS hook --------------------------------------------------------------------------------------------

const KEY = Buffer.from("a-test-secret-that-is-long-enough-1234").toString("base64");
const SECRET = `v1,whsec_${KEY}`;
const sign = (id: string, ts: string, body: string) =>
  `v1,${createHmac("sha256", Buffer.from(KEY, "base64")).update(`${id}.${ts}.${body}`).digest("base64")}`;

describe("verifyHookSignature", () => {
  const body = JSON.stringify({ user: { phone: "919876543210" }, sms: { otp: "123456" } });
  const now = 1_800_000_000;
  const ts = String(now);

  it("accepts Supabase's signature", () => {
    expect(verifyHookSignature(body, { id: "msg_1", timestamp: ts, signature: sign("msg_1", ts, body) }, SECRET, now)).toBe(true);
  });
  it("accepts one good signature among several", () => {
    const sig = `v1,AAAA ${sign("msg_1", ts, body)}`;
    expect(verifyHookSignature(body, { id: "msg_1", timestamp: ts, signature: sig }, SECRET, now)).toBe(true);
  });
  it("refuses a changed body, a wrong secret, a missing header or an old request", () => {
    const sig = sign("msg_1", ts, body);
    expect(verifyHookSignature(body.replace("123456", "000000"), { id: "msg_1", timestamp: ts, signature: sig }, SECRET, now)).toBe(false);
    expect(verifyHookSignature(body, { id: "msg_1", timestamp: ts, signature: sig }, `v1,whsec_${Buffer.from("other").toString("base64")}`, now)).toBe(false);
    expect(verifyHookSignature(body, { id: null, timestamp: ts, signature: sig }, SECRET, now)).toBe(false);
    expect(verifyHookSignature(body, { id: "msg_1", timestamp: ts, signature: sig }, SECRET, now + 600)).toBe(false);
  });
});

describe("parseHookBody", () => {
  it("takes the phone and the code", () => {
    expect(parseHookBody(JSON.stringify({ user: { phone: "+919876543210" }, sms: { otp: "654321" } }))).toEqual({ phone: "919876543210", otp: "654321" });
  });
  it("refuses anything else", () => {
    expect(parseHookBody("not json")).toBeNull();
    expect(parseHookBody(JSON.stringify({ user: { phone: "" }, sms: { otp: "654321" } }))).toBeNull();
    expect(parseHookBody(JSON.stringify({ user: { phone: "919876543210" }, sms: { otp: "abc" } }))).toBeNull();
  });
});

describe("2Factor", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("builds the send-this-OTP address", () => {
    expect(twoFactorUrl("key-1", "+919876543210", "123456")).toBe("https://2factor.in/API/V1/key-1/SMS/919876543210/123456");
    expect(twoFactorUrl("key-1", "919876543210", "123456", "AI Academy OTP")).toBe(
      "https://2factor.in/API/V1/key-1/SMS/919876543210/123456/AI%20Academy%20OTP",
    );
  });

  it("does nothing until SMS_PROVIDER and the key are set", async () => {
    vi.stubEnv("SMS_PROVIDER", "");
    expect(await sendOtpSms("919876543210", "123456")).toEqual({ ok: false, reason: "SMS_PROVIDER is not set" });
    vi.stubEnv("SMS_PROVIDER", "2factor");
    vi.stubEnv("TWOFACTOR_API_KEY", "");
    expect(await sendOtpSms("919876543210", "123456")).toEqual({ ok: false, reason: "TWOFACTOR_API_KEY is not set" });
  });

  it("reports 2Factor's answer without the code", async () => {
    vi.stubEnv("SMS_PROVIDER", "2factor");
    vi.stubEnv("TWOFACTOR_API_KEY", "key-1");
    const fetchMock = vi.fn(async () => Response.json({ Status: "Success", Details: "session-id" }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendOtpSms("919876543210", "123456")).toEqual({ ok: true });

    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ Status: "Error", Details: "Insufficient balance" }, { status: 400 })));
    const failed = await sendOtpSms("919876543210", "123456");
    expect(failed.ok).toBe(false);
    expect(failed.ok === false && failed.reason).toContain("Insufficient balance");
    expect(failed.ok === false && failed.reason).not.toContain("123456");
  });
});

describe("phoneDigits", () => {
  it("keeps digits only", () => expect(phoneDigits("+91 98765-43210")).toBe("919876543210"));
});

describe("MSG91", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("builds the Send OTP address with our own code", () => {
    const url = new URL(msg91Url("tmpl-1", "+919876543210", "123456"));
    expect(url.origin + url.pathname).toBe("https://control.msg91.com/api/v5/otp");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      template_id: "tmpl-1",
      mobile: "919876543210",
      otp: "123456",
      otp_length: "6",
      realTimeResponse: "1",
    });
  });

  it("needs the authkey and the template id", async () => {
    vi.stubEnv("SMS_PROVIDER", "msg91");
    vi.stubEnv("MSG91_AUTHKEY", "");
    expect(await sendOtpSms("919876543210", "123456")).toEqual({ ok: false, reason: "MSG91_AUTHKEY is not set" });
    vi.stubEnv("MSG91_AUTHKEY", "auth-1");
    vi.stubEnv("MSG91_OTP_TEMPLATE_ID", "");
    expect(await sendOtpSms("919876543210", "123456")).toEqual({ ok: false, reason: "MSG91_OTP_TEMPLATE_ID is not set" });
  });

  it("sends the authkey in a header, not the address, and reads MSG91's answer", async () => {
    vi.stubEnv("SMS_PROVIDER", "msg91");
    vi.stubEnv("MSG91_AUTHKEY", "auth-1");
    vi.stubEnv("MSG91_OTP_TEMPLATE_ID", "tmpl-1");
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => Response.json({ type: "success", request_id: "r1" }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendOtpSms("919876543210", "123456")).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).not.toContain("auth-1");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).authkey).toBe("auth-1");

    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ type: "error", message: "Template ID is incorrect" })));
    const failed = await sendOtpSms("919876543210", "123456");
    expect(failed.ok).toBe(false);
    expect(failed.ok === false && failed.reason).toContain("Template ID is incorrect");
    expect(failed.ok === false && failed.reason).not.toContain("123456");
  });
});
