# Mobile number sign-in (SMS code)

Learners can sign in with their mobile number and a 6-digit code sent by SMS, next to the email link and the social
buttons. It is **off until Phone is switched on in Supabase**: the login page reads Supabase's public auth settings
(`external.phone`) every minute and only then shows the Email / Mobile switch and the profile card. Nothing changes
on the site while it is off, and switching it off again hides it within a minute.

## How it works

- **Sign in:** `/login` > Mobile > country code (+91 first) and number > "Text me a code" > type the code.
  Code: `apps/web/src/app/login/phone-form.tsx`, actions `requestPhoneOtp` / `verifyPhoneOtp`.
- **Only existing accounts.** Mobile sign-in never creates an account (`shouldCreateUser: false`), because every
  profile needs an email for receipts, certificates and course mail (`profiles.email` is required). A new learner signs
  in with email once, then adds a mobile on `/profile` > "Sign in with your mobile" (Supabase `updateUser({ phone })`
  plus a code, type `phone_change`). The confirmed number lives on the auth account (`auth.users.phone`), separate from
  the WhatsApp reminder number on the profile form.
- **No probing.** The login page gives the same answer whether or not a number is on an account.
- **Sending the SMS.** Supabase makes the code and calls its **Send SMS hook**, an HTTPS POST to
  `/api/auth/sms-hook` on the site (`apps/web/src/app/api/auth/sms-hook/route.ts`). The route checks Supabase's
  signature (Standard Webhooks, secret `SEND_SMS_HOOK_SECRET`, 5-minute window) and hands the code to the gateway in
  `SMS_PROVIDER`: **MSG91** (chosen 2026-12-26, Rishi's account `boldsage`, sending under Rishi's own Jio DLT
  registration) or 2Factor. MSG91 gets the code through its Send OTP call (`POST /api/v5/otp` with our own `otp`, the
  authkey in a header) and an OTP template whose text matches the DLT-approved template. The code is never logged; a failed send logs the last 4 digits of
  the number and 2Factor's reason only. Without `SEND_SMS_HOOK_SECRET` the route answers 404.
- **Limits.** Supabase's own SMS rate limit applies (Authentication > Rate Limits, default 30 SMS an hour for the
  project). Codes expire after Supabase's OTP expiry (Authentication > Sign In / Providers > Phone).
- No database change.

## Which SMS route (checked 2026-12-26)

| Route | Cost per code in India | India rules | Fits Supabase? |
| --- | --- | --- | --- |
| **2Factor via Send SMS hook (chosen)** | ₹0.16 per delivered SMS + GST; failed sends free | 2Factor handles DLT (entity, header, OTP template) | Yes: takes the code Supabase made |
| MSG91 / Gupshup / Kaleyra via hook | about ₹0.15 to ₹0.25 | Usually your own DLT registration first | Yes, more setup |
| Message Central VerifyNow | from ₹0.30, free test credits | No DLT needed, fixed template | Poor: makes its own code, Supabase can't use it |
| Twilio (built into Supabase) | about ₹0.45 + Twilio fees | DLT needed for reliable delivery to India | Yes, no hook needed |
| Twilio Verify (built in) | SMS + about $0.05 a check | Twilio handles it | Yes, dearest |
| WhatsApp code (2Factor) | ₹0.13 + GST | Needs a WhatsApp Business account and approved template | Possible later via the same hook |
| Firebase phone auth | Paid Blaze plan only, per SMS | Google handles it | No: a second sign-in system |

No route sends real SMS to Indian numbers for free. For testing without spending, Supabase's **Test OTP** setting
(Authentication > Sign In / Providers > Phone) maps a number to a fixed code and sends nothing.

Sources: Supabase [Send SMS hook](https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook),
[2Factor](https://2factor.in/llms.txt), [Message Central India pricing](https://www.messagecentral.com/en-in/product/verify-now/pricing-india),
[Firebase Auth limits](https://firebase.google.com/docs/auth/limits), [OTP cost survey](https://productgrowth.in/numbers/sms-otp-cost-india/).

## Turning it on with MSG91 and Rishi's Jio DLT (current plan)

Done on 2026-12-26: header `SHIPAI` (Others, Education, long term) submitted on Jio TrueConnect, waiting for approval.
MSG91 is already Rishi's telemarketer on Jio. Nothing existing in MSG91 or Jio (the TRAVER header and its templates)
was changed.

1. When Jio approves SHIPAI: Jio TrueConnect > Template > Content Management > Content Template Registration
   (https://trueconnect.jio.com/#/dashboard/home): type Service Inferred, category Education, header SHIPAI, name
   `aiacademy_signin_otp`, content `{#number#} is your AI Academy sign-in code. Do not share it with anyone. - Boldsage`.
   Note the DLT template ID once approved.
2. MSG91 > SMS > Sender Id (https://control.msg91.com/app/m/l/sms/sender-id): add `SHIPAI`.
3. MSG91 > OTP (https://control.msg91.com/app/): new OTP template with the same text, `##OTP##` where Jio has
   `{#number#}`, sender SHIPAI and the DLT template ID. Copy the MSG91 template id.
4. Supabase hook, as step 2 below.
5. Vercel Production variables (https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables):
   `SMS_PROVIDER` = `msg91`, `MSG91_AUTHKEY` (MSG91 > AuthKey), `MSG91_OTP_TEMPLATE_ID`, `SEND_SMS_HOOK_SECRET`. Redeploy.
6. Switch Phone on and test, as steps 5 to 7 below.

## Turning it on with 2Factor (first plan)

Production is Supabase project `svspqgjnfktwywpcgcta` and Vercel project `ai-academy-prod`. For the test site, do the
same on `ai-academy-dev` (`dcqwtkahhvyiguhbsack`) and the `ai-academy` Vercel project, with the test site's address in step 2.

1. Make a 2Factor account and add balance: https://2factor.in . Copy the API key from the dashboard. If 2Factor gives
   your OTP template a name, note it too.
2. Add the Send SMS hook: https://supabase.com/dashboard/project/svspqgjnfktwywpcgcta/auth/hooks > Add hook >
   Send SMS hook > HTTPS > URL `https://shipaiacademy.com/api/auth/sms-hook` > Generate secret > copy the secret
   (`v1,whsec_...`) > Create.
3. Add four variables: https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables
   (Production): `SMS_PROVIDER` = `2factor`, `TWOFACTOR_API_KEY` = the key, `SEND_SMS_HOOK_SECRET` = the secret,
   and `TWOFACTOR_OTP_TEMPLATE` = the template name (leave it out if 2Factor gave none).
4. Merge the PR (that deploy picks up the variables).
5. Switch Phone on: https://supabase.com/dashboard/project/svspqgjnfktwywpcgcta/auth/providers > Phone > Enable.
   Within a minute the Email / Mobile switch appears on https://shipaiacademy.com/login .
6. Sign in, open https://shipaiacademy.com/profile > "Sign in with your mobile", add your number and type the code.
7. Sign out, then sign in at https://shipaiacademy.com/login > Mobile.

To switch it off: step 5's toggle, off. To try it without paying first: in step 5 add a Test OTP (your number and a
fixed code) and skip steps 1 to 3.
