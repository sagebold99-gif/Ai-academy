# Occasion campaigns: a small discount, run by an agent, with numbers to learn from

- Asked for by Rishi on 2026-12-27: run suitable campaigns for sales now and then, 5 to 10% off the course fee by
  occasion, owned and run by the agents, with the numbers kept to improve the next one.
- Status: **built in the pull request that adds this page**, waiting for Rishi's review and merge. The agent is built
  and **switched off**, the calendar is empty, and no discount can start without Rishi's approval on the desk.
- The calendar itself (which occasions, which discount) is data on Admin > Campaigns and in the private plan. It is
  not in this repository.
- Owner: Rishi. Keep this page, [personas.md](personas.md) and [ROADMAP.md](../ROADMAP.md) in step.

## 1. What it is

| Piece | What it does |
|---|---|
| **Calendar** (Admin > Campaigns) | Occasions with a first day, a last day and a discount. Only the superadmin writes it |
| **Campaign manager** (`campaign-manager`, Esha), Marketing | Proposes the next occasion up to 14 days ahead, writes the banner line and the offer email, closes the campaign after its last day and reports what it sold |
| **Limits in the database** | 5 to 10 percent, at most 7 days, never two offers at once. The tables refuse anything else, whoever writes it |
| **The discount** | An ordinary coupon with the campaign's dates, created only when the launch is approved. Checkout, GST and invoices work as for any coupon; one use per person; not on top of another coupon |
| **On the site** | A strip above the header with the approved line while the campaign is on. Checkout applies the code by itself and says so; the buyer can remove it |
| **Offer emails** | Only to newsletter subscribers who ticked "Also email me when courses are on offer" and confirmed their address. One per person per campaign, with an unsubscribe link |
| **Numbers** | Who saw the offer, who opened checkout with the code, orders, paid, fees before GST, discount given, all sales in the window against the same number of days before |

## 2. One campaign, start to finish

```
calendar row, at most 14 days ahead
  -> scanner (hourly)      a proposed campaign with a code, and a task for the agent
  -> campaign.plan         Esha writes the banner line and the offer email
       -> campaign.launch    waits on Admin > Approvals (critical: always asks, never a phone button)
            Approve   -> the coupon is created; the strip and the code work only inside the dates
            Send back -> Esha writes again with your note
            Reject    -> nothing starts, and the occasion is not proposed again
       -> campaign.announce  waits on Admin > Approvals; only after the launch, only to people who asked for offers
  -> last day passes        the code stops by itself; the scanner closes the campaign with its numbers
  -> campaign.review        Esha's report on Approvals ("Mark as read") and a note in the marketing memory
  -> the next plan reads the earlier numbers and notes, and says so when they give a reason to think twice
```

- **Changing the terms before approving:** Admin > Campaigns, on the proposed campaign. The drafts on the desk are
  withdrawn and written again for the new terms, so a draft never names an old discount or date.
- **Stopping early:** Admin > Campaigns > Stop now. The coupon stops working at once and the strip leaves the site.
- **The checks at approval:** the banner line and the email must name the campaign's code, and any percentage in
  them must be the campaign's. The email can't go before the launch is approved or in the campaign's last 12 hours.
- **The stop switch** holds offer emails in the outbox like the newsletter. It does not take a running offer off the
  site: use Stop now for that.

## 3. What is counted, and what is not

- A view is one visitor key per day, sent once per browser tab by the strip. The key is a one-way hash of the
  address, the browser and the day, made on the server with the site's salt. It changes every day and can't be
  turned back into a person. No cookie is set and nothing about an account is stored.
- A checkout view is counted when the checkout page shows a price with the campaign's code.
- Sales come from the orders table: orders with the code, by their state now. Revenue is fees before GST.
- Counting needs `SUPABASE_SECRET_KEY` on the web app (already used for payments and the tutor). Without it the
  campaign still runs; views and checkout views stay at zero and the review says so.
- The strip is cached for 5 minutes, so it can appear that long after a campaign starts. After the last day the
  browser hides it and the database refuses the code, whatever a cached page shows.

## 4. The agent

- Works without a model: terms, dates and prices are always written by code from the campaign. With the `hub-json`
  route set, the model writes only the offer email's two opening paragraphs, and code checks them (the right
  discount, no amounts of money, no promises or invented urgency, no links). If the model's answer fails twice, the
  plain opening is used.
- The review is rules only, so its numbers are exactly the database's: did sales rise against the days before, where
  people stopped (saw it, opened checkout, paid), and what to try next time.
- Model calls count against the marketing team's daily budget ([llm-budget.md](llm-budget.md), job `campaign-plan`).

## 5. Where things live

| Piece | Path |
|---|---|
| Tables, limits, scanner, approvals, numbers, admin functions | `supabase/migrations/20270102000000_sales_campaigns.sql` |
| SQL tests | `supabase/tests/99_zzzzzzzz_campaigns_test.sql` |
| The agent | `services/content/src/agents/marketing/campaign-manager.ts`, contracts in `contracts.ts`, tests in `services/content/tests/campaign-manager.test.ts` |
| Persona, picture, labels | `packages/shared/src/personas.ts`, `avatars.ts`, `agents.ts` |
| Offer email's "why you get this" line | `services/notifications/src/templates.ts` (`newsletter`, `kind: "offer"`) |
| Strip, counting, checkout, sign-up box | `apps/web/src/components/campaign-*.tsx`, `src/lib/campaigns.ts`, `src/app/api/campaign/view/`, `src/app/(app)/checkout/[slug]/page.tsx`, `src/app/(site)/newsletter/` |
| Admin > Campaigns | `apps/web/src/app/(app)/admin/campaigns/` |

## 6. Rishi's steps

Nothing here changes production until you say so. The site works as before until step 2 is done: with the migration
missing, there is no strip, checkout is unchanged and Admin > Campaigns says the update isn't on the database yet.

1. **Merge** the pull request.
2. **Production database:** run the `db-migrate-prod` workflow (it also needs the earlier migrations it has not
   applied yet), or say "apply the campaigns migration".
3. **Calendar:** add the occasions on https://shipaiacademy.com/admin/campaigns, or say "load the calendar" to have
   the private plan's rows loaded.
4. **Switch the agent on:** https://shipaiacademy.com/admin/team, Campaign manager.
5. From then on each campaign reaches you on https://shipaiacademy.com/admin/approvals about 14 days before it starts.

## 7. Limits for now

- Paid checkout must be open (the seller's GSTIN and state saved on Admin > Billing) for a campaign to sell anything.
- Social posts are not drafted into the post queue yet: the launch card carries a caption to post by hand.
- An occasion is proposed once. Next year's date is a new row on the calendar.
- After a launch is sent back from the desk, the earlier offer email draft stays on the desk beside the new one.
  Approving both still sends one email per person.
- A confirmed subscriber can't add offer emails later from the form; unsubscribing ends both kinds of email.
- Views are per address and browser per day, so several people behind one office network with the same browser
  count once.
