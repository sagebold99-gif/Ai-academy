# Phase 6: referrals, commissions and payouts

_Status: built, in review. Last updated 2026-12-18._

## What it adds

| Area | For admins | For affiliates | For everyone else |
|---|---|---|---|
| Joining | Give someone the **Affiliate** role on Users & roles | `/affiliate` portal; their code is made the first time they open it | — |
| Links | Pause a code or give one affiliate their own rate | Copy their link (`https://<site>/?ref=CODE`) | A visitor who arrives with `?ref=` and signs up within the link window is credited to that affiliate |
| Earnings | Affiliates table: sign-ups, sales, available balance, paid total | Sales table with what they earn, on-hold, available and paid totals. No buyer names | — |
| Payouts | **Payouts waiting** queue: approve, reject with a reason, or mark paid with the UPI/bank reference | Save a UPI ID, ask for the whole available balance once it reaches the minimum | — |
| Settings | Commission %, refund window, link window, minimum payout | — | — |

## How the money flows

1. A visitor opens any page with `?ref=CODE`. The proxy remembers it in an `aia_ref` cookie for 30 days, first link wins.
2. After they sign in, the app calls `claim_referral` once and deletes the cookie. The database only credits brand-new
   accounts (joined within the link window), never the affiliate themselves, and never re-assigns someone already credited.
3. When a payment is captured, billing (Phase 3) calls `record_referral_sale(payment_id, buyer, course, net_paise)`
   **in the same transaction**. It is keyed by the payment id, so a retried webhook books nothing twice.
   Commission = commission % × price before GST, rounded down to the paisa.
4. The commission waits out the refund window, then counts as available.
5. A refund calls `reverse_referral_sale(payment_id)`. If the commission wasn't paid out, it is cancelled (and an open payout
   request shrinks or closes). If it was already paid, a negative entry comes off the next payout.
6. The affiliate asks for a payout. An admin approves it, **sends the money by UPI outside the app**, then marks it paid
   with the reference. Rejecting returns the money to the balance.

The app never sends money itself, and Razorpay isn't involved in payouts.

## Tools used

- Supabase Postgres, RLS, SECURITY DEFINER RPCs (`supabase/migrations/20261218000700_phase6_referrals_payouts.sql`),
  tests in `supabase/tests/60_referrals_test.sql` (66 checks, run by CI on Postgres 17).
- Next.js proxy (cookie), server components and server actions through `lib/action.ts`; schemas in
  `apps/web/src/lib/validation/referrals.ts`, unit tests in `apps/web/tests/referrals.test.ts`.
- No paid services.

## Security model

- All six tables have no client privileges and RLS with no policies; every read and write is an RPC that checks the role.
- `record_referral_sale` and `reverse_referral_sale` can't be called by signed-in users at all, only by the service role
  (billing). Nobody can give themselves a commission from the browser.
- Affiliates never see who bought, only the course and amount.
- A UPI ID can't be changed while a payout is open, so money already approved can't be redirected. UPI changes, payout
  requests and every admin decision go to the audit log.
- One open payout per affiliate (unique index plus an advisory lock). An admin who is also an affiliate can't decide their
  own payout. Marking paid needs a reference; rejecting needs a reason.
- Removing the Affiliate role, pausing the code or suspending the account stops new commissions.

## Database changes (000700)

Tables `referral_settings` (one row), `referral_codes`, `referral_attributions`, `commissions`, `payouts`,
`affiliate_payout_accounts`. Internal `new_referral_code`, `affiliate_available_paise`, `affiliate_require`, `admin_require`.
User RPCs `claim_referral`, `affiliate_summary`, `my_commissions`, `my_payouts`, `set_payout_upi`, `request_payout`.
Admin RPCs `admin_referral_settings`, `admin_save_referral_settings`, `admin_affiliates`, `admin_update_referral_code`,
`admin_payouts`, `admin_decide_payout`. Service-role RPCs `record_referral_sale`, `reverse_referral_sale`.

Defaults: 20% commission, 14-day refund window, 30-day link window, Rs 500 minimum payout. These are placeholders for
Rishi to set in the admin page.

## Verification checklist

- [x] DB tests pass locally on Postgres 16 (all suites through Phase 6).
- [ ] Migration applied to `ai-academy-dev` (after 000500 and 000600; waits on the owner's approval in Supabase).
- [ ] CI green (lint, typecheck, unit tests, build, DB tests).
- [ ] Admin: give a test account the Affiliate role. As that account, open Affiliate; a code and link appear.
- [ ] In a private window open the link, sign up with a new email, open the dashboard. Affiliate shows 1 sign-up.
- [ ] Until Phase 3 lands, book a test sale from the SQL editor as the service role:
      `select record_referral_sale('test_1', '<buyer id>', null, 100000, now() - interval '30 days');`
      The affiliate sees Rs 200 available.
- [ ] Save a UPI ID, request the payout, try to change the UPI ID (refused).
- [ ] Admin: approve, then mark paid with a made-up reference. The affiliate sees Paid and the reference.
- [ ] `select reverse_referral_sale('test_1');` books a negative Rs 200 against the next payout.
