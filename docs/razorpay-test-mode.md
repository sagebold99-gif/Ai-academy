# Razorpay test mode

_Status: built, in review. Last updated 2026-12-18. Test mode only: no real money can move._

This is the last piece of Phase 3. It plugs Razorpay into the payments framework without changing any money logic:
prices, GST, coupons, fulfilment, invoices and refunds all stay in the database (see `phase-3.md`).

## What the learner sees

1. Course page → **Buy now** → checkout → **Place order** (as before).
2. On the order page, a **Pay ₹…** button opens the Razorpay payment window. In test mode Razorpay shows test cards and
   test UPI ids; nothing is charged.
3. After payment the server asks Razorpay directly what was paid, fulfils the order, and sends the learner to the course.
   If the browser closes first, the webhook fulfils the order instead. Both paths are safe to repeat.

Until the keys below are set, the button doesn't show and the order page keeps the "pay the academy directly" text.

## How it works

- `apps/web/src/lib/payments/razorpay.ts` is the adapter. It switches on only when `RAZORPAY_KEY_ID` starts with
  `rzp_test_` and both secrets are set, so a live key does nothing until a later change says so on purpose.
- `startPayment` (server action) reads the buyer's own open order as the buyer, creates a Razorpay order with our order
  id as the receipt (or reuses the one already linked), and stores it with `set_order_provider_ref`.
- `confirmPayment` checks the checkout signature (HMAC-SHA256 of `order_id|payment_id` with the key secret), then fetches
  the payment and the Razorpay order from the Razorpay API: captured, INR, matching order, receipt equal to our order id.
  Only then does it call `capture_order_payment`, which also checks the amount equals the order total.
- `POST /api/payments/razorpay` is the webhook. It checks `X-Razorpay-Signature` on the raw body with the webhook secret,
  records the event id once with `record_payment_event`, re-reads the payment from the API, and calls
  `capture_order_payment`. Errors that retrying can't fix (not found, already paid by another payment, wrong amount) are
  acknowledged so Razorpay stops retrying; an admin sees the order on the Billing page.
- The payment callbacks use the Supabase secret key through `lib/supabase/service.ts`. Nothing the browser sends is used
  without checking it with Razorpay first.
- A second click on Pay reuses the same open order and the same Razorpay order, so a learner can't end up with two
  gateway orders for one purchase.

## Switching it on (Rishi)

Everything here is free in Razorpay test mode. Put the keys in Vercel only (Project → Settings → Environment Variables,
Preview and Production), never in the repo or in a chat.

1. In the Razorpay dashboard, switch to **Test mode** and generate a test API key. Set `RAZORPAY_KEY_ID` (starts with
   `rzp_test_`) and `RAZORPAY_KEY_SECRET`.
2. In Supabase → Project Settings → API keys, copy the secret key and set `SUPABASE_SECRET_KEY`.
3. In Razorpay test mode → Webhooks, add `https://<your site>/api/payments/razorpay` with a secret of your choice and the
   events `payment.captured` and `order.paid`. Set the same secret as `RAZORPAY_WEBHOOK_SECRET`.
4. Redeploy. The order page now shows **Pay ₹…**.

Going live later is a separate, deliberate change: live keys, a commercial hosting plan (Vercel Hobby is non-commercial),
and Razorpay's business verification.

## Tests

- Unit: `apps/web/tests/razorpay.test.ts` (signature checks, live keys refused, bad webhook signature rejected without
  calling Razorpay, return-schema shape).
- Database: `supabase/tests/70_billing_test.sql` now also checks that a gateway-linked open order is reused.

## Verification checklist

- [ ] With no keys set, the order page shows the direct-payment text and no Pay button; the webhook answers 404.
- [ ] With test keys set, Pay opens the Razorpay window; a test card payment lands on the course and the order shows Paid
      with an invoice.
- [ ] Clicking Pay twice, or paying and then reloading, never creates a second invoice.
- [ ] A webhook with a wrong signature gets 401; a repeated event id is acknowledged and changes nothing.
