# Phase 3: payments framework (orders, coupons, GST invoices, refunds)

_Status: built, in review. Last updated 2026-12-18. The Razorpay test-mode adapter is in its own PR: see `razorpay-test-mode.md`._

Rishi asked to keep the Razorpay integration last and build the framework first. Everything here works without a
payment gateway: learners check out and get an order number, and an admin records a direct UPI or bank payment against
it. When the Razorpay adapter lands it plugs into the same database functions, so nothing below changes.

## What it adds

| Area | For learners | For admins |
|---|---|---|
| Checkout | **Buy now** on a paid course opens `/checkout/<course>`: price, coupon box, CGST + SGST or IGST, total. **Place order** holds the price for the payment window | — |
| Orders | `/dashboard/orders` and an order page: status, price breakdown, cancel while unpaid, invoice links | **Billing** (`/admin/billing`): every order, filter by status |
| Payment | A 100% coupon enrolls at once. Otherwise the order waits for payment | **Record payment** with the UPI or bank reference once the full amount is in the account: enrolls the learner, issues the invoice, books any referral commission, queues the invoice email |
| Invoices | Printable tax invoice and credit note pages (print or save as PDF) | Same pages for any order |
| Refunds | Order shows Refunded and the credit note | **Record refund** with a reason, after sending the money back: removes access, issues a credit note, takes back the referral commission |
| Coupons | One use per learner | Percent or rupees off, one course or any, total uses, start and end, pause |
| Settings | — | Business name, GSTIN, state, address, GST rate, payment window |

## How an order works

1. `quote_order` prices the course for the signed-in learner: list price, coupon, taxable value, GST.
   GST is rounded once on the taxable value. Same state as the seller (or either state unknown) → CGST + SGST, with the
   odd paisa on SGST; different state → IGST.
2. `create_order` takes an advisory lock per learner and course, refuses a course they already have, reuses an identical
   open order (double clicks), or replaces a stale one. An order already sent to a gateway and still inside its window is
   never replaced, so a payment in flight can't be orphaned.
3. Every payment goes through one function, `fulfil_order`, in one transaction: row lock, amount must equal the total,
   idempotent on the payment id, a second different payment is refused (the gateway must refund it), and a payment that
   arrives after cancel or expiry is still honoured because the money was taken. It enrolls the learner, issues the invoice,
   calls `record_referral_sale` (Phase 6) on the price before GST, queues the `invoice` email and writes the audit log.
4. Invoice and credit note numbers are gapless per Indian financial year: `INV/2026-27/000001`, `CN/2026-27/000001`.
   Each document snapshots the seller and buyer details, so later edits don't change issued invoices.
5. `mark_order_refunded` records a refund that already happened. The app never moves money.

## Where Razorpay plugs in

`apps/web/src/lib/payments/provider.ts` defines the `PaymentProvider` interface and the registry. The Razorpay adapter
(`razorpay-test-mode.md`) does this:
creates the gateway order and calls `set_order_provider_ref`; verifies the browser return and the webhook signature; calls
`record_payment_event` (one row per event id, so repeats are spotted) and `capture_order_payment`. These functions run
only as the service role. A refund made in the Razorpay dashboard is recorded by an admin on the Billing page for now. It needs Razorpay **test**
keys from Rishi; no live keys and no paid plan.

## Tools used

- Supabase Postgres, RLS and SECURITY DEFINER RPCs: `supabase/migrations/20261218000800_phase3_billing.sql`.
  Tests: `supabase/tests/70_billing_test.sql` (55 checks), run by CI on Postgres 17.
- Next.js server components and server actions through `lib/action.ts`. Schemas in
  `apps/web/src/lib/validation/billing.ts`, unit tests in `apps/web/tests/billing.test.ts`.
- No paid services, no gateway yet.

## Security model

- The six billing tables have no client privileges and RLS with no policies. Learners use RPCs that only ever touch
  their own orders; another learner's order or invoice comes back as not found.
- Prices, discounts and tax are worked out in the database from the course row and coupon. The browser only sends a
  course id and a coupon code, so it can't set a price.
- Capturing a payment and recording a refund from a gateway are service-role only. Admin manual payment and refund go
  through `admin_require` and the audit log.
- One open order per learner and course (unique index plus advisory lock). Coupon limits count paid orders and other
  learners' open orders still inside their window, so two people can't both take the last use.

## Database changes (000800)

Tables `billing_settings` (one row), `coupons`, `orders`, `invoice_counters`, `invoices`, `payment_events`.
Internal `financial_year`, `next_document_number`, `price_order`, `issue_billing_document`, `fulfil_order`.
Learner RPCs `quote_order`, `create_order`, `cancel_order`, `get_order`, `my_orders`, `get_billing_document`.
Service-role RPCs `record_payment_event`, `set_order_provider_ref`, `capture_order_payment`, `mark_order_refunded`.
Admin RPCs `admin_record_manual_payment`, `admin_refund_order`, `admin_orders`, `admin_billing_settings`,
`admin_save_billing_settings`, `admin_coupons`, `admin_save_coupon`.

Defaults: seller "AI Academy", no GSTIN or state, SAC 999293 (commercial training and coaching), GST 18%, 30-minute
payment window. **Rishi to confirm:** the business name, whether the academy is GST-registered (if not, set GST to 0),
its GSTIN and state, and the SAC code, with their accountant.

## Verification checklist

- [x] DB tests pass locally on Postgres 16 (all suites, Phases 1 to 6 and billing).
- [ ] Migration applied to `ai-academy-dev` (after 000500 to 000700; waits on the owner's approval in Supabase).
- [ ] CI green (lint, typecheck, unit tests, build, DB tests).
- [ ] Admin: fill in seller details on Billing; add a coupon `TEST50` for 50%.
- [ ] As a learner with a state on their profile: Buy now on a paid course, apply `TEST50`, check the GST split, place the order.
- [ ] Admin: record payment with a made-up reference. The learner sees Paid, the course opens, the invoice prints.
- [ ] Learner: try Buy now again (refused: you already have this course).
- [ ] Admin: record a refund. The course closes for the learner and a credit note appears.
- [ ] A 100% coupon goes straight into the course with a zero-value invoice.
