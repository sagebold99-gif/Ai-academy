import { z } from "zod";
import { OAUTH_PROVIDERS } from "@/lib/auth/sign-in";
import { COUNTRY_CODE_VALUES, toE164 } from "@/lib/auth/phone";

// Normalise first: in Zod 4 the format check runs before chained trim/lowercase.
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const otpRequestSchema = z.object({
  email: emailSchema,
  next: z.string().max(512).optional(),
});

export const otpVerifySchema = z.object({
  email: emailSchema,
  token: z.string().trim().regex(/^\d{6,10}$/, "Enter the code from your email"),
  next: z.string().max(512).optional(),
});

export const oauthStartSchema = z.object({
  provider: z.enum(OAUTH_PROVIDERS),
  next: z.string().max(512).optional(),
});

// ---- Mobile number + SMS code ----------------------------------------------------------------------------------

const countryCode = z.enum(COUNTRY_CODE_VALUES);
const e164 = z.string().trim().regex(/^\+[1-9]\d{7,14}$/, "Enter a valid mobile number");
const smsCode = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from the SMS");

/** Country code picked + number typed, turned into E.164 ("+919876543210"). */
const phoneFields = z
  .object({ country_code: countryCode.default("91"), phone: z.string().trim().min(4).max(24) })
  .transform((v, ctx) => {
    const phone = toE164(v.country_code, v.phone);
    if (!phone) {
      ctx.addIssue({ code: "custom", path: ["phone"], message: "Enter a valid mobile number" });
      return z.NEVER;
    }
    return { phone };
  });

export const phoneRequestSchema = z
  .object({ country_code: countryCode.default("91"), phone: z.string().trim().min(4).max(24), next: z.string().max(512).optional() })
  .transform((v, ctx) => {
    const phone = toE164(v.country_code, v.phone);
    if (!phone) {
      ctx.addIssue({ code: "custom", path: ["phone"], message: "Enter a valid mobile number" });
      return z.NEVER;
    }
    return { phone, next: v.next };
  });

export const phoneVerifySchema = z.object({ phone: e164, token: smsCode, next: z.string().max(512).optional() });

/** Adding a mobile to a signed-in account (profile page). */
export const phoneLinkSchema = phoneFields;
export const phoneLinkVerifySchema = z.object({ phone: e164, token: smsCode });
