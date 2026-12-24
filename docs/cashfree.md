# Cashfree payments

_Status: built, in review (branch `feat/cashfree-payments`). Last updated 2026-12-23. Sandbox until Rishi sets
production keys._

Rishi picked Cashfree on 2026-12-23 (8:23 AM IST) after a comparison of zero-fixed-cost options for India:

| Option | Fixed cost | Per sale (₹1,50,000 + 18% GST = ₹1,77,000) | Notes |
| --- | --- | --- | --- |
| **Cashfree** (chosen) | No setup or yearly fee | 0% platform fee on the first ₹20 lakh of domestic sales for merchants who sign up from 21 Jul 2026, until 31 Mar 2027; 18% GST still charged on the standard 1.95% (about ₹620 a sale). After that 1.95% + GST (about ₹4,070) | International cards 2.99%; offer excludes international, Amex, EMI, corporate cards |
| Razorpay | No setup or yearly fee | 0% for 90 days or ₹5 lakh (₹199 KYC fee), then 2% + GST (about ₹4,180) | Adapter already built, test mode only |
| PhonePe PG | No setup or yearly fee | 1.99% shown as "Free*", terms not published | Not chosen |
| Stripe India | n/a | n/a | Invite-only for new Indian accounts |
| Bank transfer / UPI to own account | None | ₹0 | Admin records each payment by hand. Direct UPI is capped at ₹1 lakh per payment for ordinary merchants, so a ₹1,77,000 course needs a bank transfer |

Sources read on 2026-12-23: Cashfree's pricing doc and charges page, Razorpay's pricing blog and 0% offer post,
PhonePe's pricing page, Stripe's India support page. Fees change; check the dashboards before going live.

## What the learner sees

1. Course page → **Buy now** → checkout → **Place order** (as before).
2. On the order page, **Pay ₹…** opens Cashfree's payment window (UPI, cards, net banking, wallets). In sandbox mode it
   shows test methods and nothing is charged.
3. When the window reports a finished payment, the server asks Cashfree directly and fulfils the order, then sends the
   learner to the course. If the browser closes first, the webhook fulfils the order instead. Both paths are safe to repeat.
4. Cashfree needs a mobile number. A learner with no number on their profile is asked to add it on the Profile page first.

## How it works

- `apps/web/src/lib/payments/cashfree.ts` is the adapter. It is listed ahead of Razorpay in `provider.ts`, so with keys
  for both, Cashfree is the one used.
- It is **sandbox by default** (`https://sandbox.cashfree.com/pg`). It uses the live API only when `CASHFREE_ENV` is
  exactly `production`; any other value switches it off.
- Our order id (a UUID) is Cashfree's `order_id`. A second click on Pay gets Cashfree's 409 "already exists" and reads the
  same order back, so one purchase can never become two Cashfree orders. The amount and currency are checked against
  ours each time.
- `confirmPayment` doesn't trust the browser at all: it reads `GET /orders/{id}` (must be `PAID`, INR) and
  `GET /orders/{id}/payments` (a `SUCCESS` payment), then calls `capture_order_payment`, which also checks the amount
  equals the order total.
- `POST /api/payments/cashfree` is the webhook. It checks `x-webhook-signature` (Base64 HMAC-SHA256 of
  `x-webhook-timestamp` + raw body, keyed with the client secret), refuses timestamps older than a day, then re-reads the
  payment from the API. `PAYMENT_SUCCESS_WEBHOOK` fulfils the order; `REFUND_STATUS_WEBHOOK` marks the order refunded only
  when the successful refunds add up to the whole payment (partial refunds are left to an admin).
- The webhook handling shared with Razorpay now lives in `apps/web/src/lib/payments/webhook.ts`.
- No database change: `cashfree` already fits the `provider` column's format.

## Switching it on (Rishi)

These are Rishi's steps: opening the account, KYC and accepting Cashfree's terms can't be done for you. Keys go in
Vercel only (Project → Settings → Environment Variables), never in the repo or a chat.

### Sandbox (free, no KYC)

1. Sign up at Cashfree (merchant dashboard) with the sagebold99 Gmail. Switch the dashboard to **Test**.
2. Developers → API keys → generate test keys. In the Vercel project `ai-academy-prod` set:
   - `CASHFREE_CLIENT_ID` = the App ID
   - `CASHFREE_CLIENT_SECRET` = the Secret key
   - `CASHFREE_ENV` = `sandbox`
   - `SUPABASE_SECRET_KEY` if it isn't set already (Supabase → Project Settings → API keys).
3. Developers → Webhooks (test): add `https://ai-academy-prod.vercel.app/api/payments/cashfree` for **Payments** and
   **Refunds**, on the latest webhook version.
4. Redeploy. The order page shows **Pay ₹…** with "Test mode".

Careful: sandbox keys on production would let a test payment unlock a real course. Use them on the test project
(`ai-academy`) or only while paid checkout is still closed, and remove them before real sales.

### Production (real money)

1. In the Cashfree dashboard, complete activation (KYC). For an individual or unregistered business this is usually PAN,
   Aadhaar and a bank account; Cashfree also reviews the website.
2. Before activation, the site needs **terms, privacy, refund and contact pages**. Drafted on 2026-12-24 at `/terms`,
   `/privacy`, `/refunds` and `/contact`; fill the business details in Vercel first ([policy-pages.md](policy-pages.md)).
3. Generate **production** keys and set `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET` and `CASHFREE_ENV=production`
   in Vercel, plus the production webhook to the same URL.
4. Paid checkout still stays closed until Admin > Billing has the seller GSTIN and state (B12). A gateway alone doesn't
   open it.
5. Vercel Hobby is for non-commercial use. Real payments are commercial use, so the hosting plan has to be settled
   before real sales (see `launch-costs-and-storage.md`).

## Tests

`apps/web/tests/cashfree.test.ts`: webhook signature and age, rupee → paise, phone format, sandbox default and the
`production` switch, Cashfree picked ahead of Razorpay, order creation (amount in rupees, our id), 409 read-back and
amount mismatch refused, return confirmed only when Cashfree says PAID, bad signatures rejected without calling the API,
full vs partial refunds, unknown events ignored.

## Verification checklist (after sandbox keys are set)

- [ ] With no Cashfree keys, the order page keeps the direct-payment text and `/api/payments/cashfree` answers 404.
- [ ] A learner with no mobile number sees "Add your mobile number…" and no Cashfree call is made.
- [ ] With sandbox keys, Pay opens Cashfree's window; a test UPI or card payment lands on the course; the order shows Paid
      with one invoice.
- [ ] Paying, closing the tab before the redirect, and reloading: the webhook fulfils the order once.
- [ ] A full refund from the Cashfree dashboard marks the order refunded with a credit note; a partial refund doesn't.
- [ ] A webhook with a wrong signature gets 401.
