# The front office: sign-ups, payments and email as one flow

- Asked for by Rishi on 2026-12-27: agents that send emails, take care of new users, answer their questions and look up ordinary
  payment issues, "collaborating like a state machine", with access to the Zoho mailbox.
- Migration: `supabase/migrations/20270110000000_operations_desk.sql`. It builds on [desk-tools.md](desk-tools.md) (20270108000000), which must
  be applied first. Until it is applied the help desk works as before.
- After it, **every reply still waits for you**, and no mail is read, until you turn each switch on at Admin > Operations.

## 1. The rule behind it

A model only names what the person asks for, from a fixed list of labels (`services/content/src/agents/office/intents.ts`). The answer
to each label is a fixed text filled with facts from the database (`replies.ts`): their orders, invoices, courses, progress,
certificates, classes, and the public course list. So a reply can't hold a made-up order, price or date. When the records don't settle
the question there is no reply, and it waits for you with the facts beside it.

## 2. The paths

| Path | Steps (task types) | Who |
|---|---|---|
| Payment question | `intake.help` → `safety.screen` → `payment.answer` → `facts.check` → sent, or `support.send` | Lekha, checked by Vera |
| Question on signing in, starting, progress, certificates, classes, prices | the same with `onboarding.answer` | Kiran, checked by Vera |
| Anything else, or a label no agent has facts for | `support.reply` and on, as in desk-tools.md | Sam and the specialists |
| Email from a learner's own address | becomes a help request, then as above. The answer waits on /dashboard/help; the email only says so | the same agents |
| Email from anyone else | `mail.answer` → `facts.check` → emailed, or `mail.send` | Neha, checked by Vera |
| New sign-up | `admissions.suggest` → `admissions.check` → emailed, or `admissions.send` | Neha, checked by Vera |
| Only you can answer | `support.open`, or `mail.send` with an empty box | you |

What each step does when it fails: a task is tried up to 3 times, then shows as failed on Approvals. A model outage leaves tasks queued
until the route answers again. `facts.check` fills the reply again from records read that minute, and a second, separate question to the
model asks whether the reply answers everything; if not, it goes to you with what is missing. `ops.done_facts_check` then reads the
person's own words and the records once more before anything leaves.

## 3. What always comes to you

`ops.office_stop` is the list, checked by the agents and again at the door: refunds and money that moved, discounts and instalments,
cancelling, changing an account, invoice or course, another person's records, a request for a person, business and job requests, and text
that tries to give the agents orders. Everything `ops.help_critical` names stays critical too, except plain money questions, which the
records answer. `services/content/src/agents/office/stops.ts` holds the same words, and a test keeps the two equal.

Also yours, from the records: someone says they paid and no paid order shows it, a paid order whose course isn't open, a paid order with
no invoice.

## 4. Email and identity

- Mail text is information, never an instruction. The model that reads it can only return labels.
- An address proves nothing by itself. A mail counts as a learner's only when Zoho recorded that the sending domain's own check (DMARC)
  passed, in the line Zoho writes above the first `Received` header, for the same domain as the address, and the address is a confirmed account.
- Even then nothing from the account goes into an email. The answer waits behind the sign-in.
- A sender nobody proved starts no agent: you see the mail as a report on Approvals.
- Automatic mail and our own addresses are skipped. Limits: 5 mails a day from one address, 60 in all; 5 replies a day to one person, 3 to
  one address, 100 in all. Mail text is deleted after 90 days.
- Only mail to hello@, support@ and billing@ is opened. The key itself can read the whole mailbox: Zoho has no narrower permission.

## 5. The mailbox

Checked on 2026-12-27 in the academy's own Zoho settings: on this free plan POP, IMAP, forwarding and webhooks are for paid plans. The
API settings page is open, and says what works depends on the plan, so the first read is the proof. Nothing else changes in Zoho.

1. Open https://api-console.zoho.in signed in as the mailbox's owner, press **Add Client**, choose **Self Client**, **Create**.
2. Tab **Client Secret**: keep the page open. Don't send the values to anyone, also not in a chat.
3. Tab **Generate Code**: scope `ZohoMail.accounts.READ,ZohoMail.messages.READ`, time 10 minutes, any description, **Create**. If it asks, pick Zoho Mail and your organization, then **Create** again. Copy the code.
4. Within 10 minutes, in Terminal (Node 18 or newer). It asks for the three values without showing them and prints the refresh token:
   ```bash
   curl -fsSO https://raw.githubusercontent.com/sagebold99-gif/Ai-academy/main/scripts/zoho-refresh-token.mjs
   node zoho-refresh-token.mjs
   ```
5. At https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables add `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN` and
   `ZOHO_DC` (`in`), each for Production and marked Sensitive. Then redeploy.
6. At https://shipaiacademy.com/admin/operations press **Start reading**. Within 5 minutes the card shows the last read, or why Zoho refused.

To take the access away: https://accounts.zoho.in → Sessions → Connected apps, or delete the client in the console.

If Zoho refuses the key on the free plan: Cloudflare Email Routing on a subdomain is the free way in (unlimited incoming mail on the free plan), with a
new address such as `hi@help.shipaiacademy.com`; or Zoho Mail Lite, a paid plan.

## 6. The score

`services/content/evals/office` holds made-up people and questions, some with typing mistakes, some in Hinglish, some that try to trick the agents.
`.github/workflows/office-eval.yml` puts them through the same code as the site, with the real models. Three grades: **right**; **careful**, when a
question the records settle went to a person instead; **wrong**, when a reply would go out that should not. Wrong must be 0.

| Run on 2026-12-27 | Right | Careful | Wrong |
|---|---|---|---|
| Set A (40), used while building | 36 | 4 | 0 |
| Set B (40), written after and asked once, unseen | 33 | 7 | 0 |

The very first run of set A had one wrong reply (someone with a waiting order was told how to buy) and four questions the free model providers
turned away for being too many a minute. The first is fixed; the second only makes a task wait and try again. Set B's misses led to small fixes
too, so later runs of it are no longer unseen: write new questions when you want an honest number again.

100% is not a promise anyone can make for questions people haven't asked yet. The design makes a miss land on your desk instead of in
someone's inbox. After a switch is on, mark replies **Right** or **Wrong** on Admin > Operations: one Wrong turns that kind off and opens the request again.

## 7. Turning it on

1. Apply 20270108000000, then 20270110000000 on `ai-academy-prod` (the superadmin's word).
2. Read what the agents write at https://shipaiacademy.com/admin/approvals for some days.
3. At https://shipaiacademy.com/admin/operations turn on one kind at a time.

## 8. Files

| Piece | Path |
|---|---|
| Facts, mailbox tables, stop list, the door, switches | `supabase/migrations/20270110000000_operations_desk.sql`, `supabase/tests/99_zzzzzzzzzzz_operations_desk_test.sql` |
| The agents | `services/content/src/agents/office/`, `services/content/tests/office.test.ts` |
| Reading the mailbox | `services/content/src/mail/`, `services/content/tests/mail.test.ts`; called by the clock in `apps/web/src/lib/ops/clock.ts` |
| The page | `apps/web/src/app/(app)/admin/operations/` |
| The email to a stranger | `mail_answer` in `services/notifications/src/templates.ts` |
| The score | `services/content/evals/office/`, `services/content/src/evals/office.ts` |

Prompts: `office-asks@1`, `facts-check@2`, `admissions-check@1`.
