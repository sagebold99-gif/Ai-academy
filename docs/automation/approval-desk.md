# Agent-run academy, phase 1: one approval desk, on your phone

- Started on Rishi's word on 2026-12-24 ("Yes, start phase 1 now"). Design: the "Agent-run academy" document in the project.
- Status: live since 2026-12-24 (PR 91). The phone part does nothing until section 5 is done.
- **No agent gains freedom here.** Every level in the policy table is what the code already did.

## 1. What it is

| Piece | What it does |
|---|---|
| Policy table `ops.action_policy` | One row per kind of action: its level now, and its ceiling. A kind that isn't listed asks, and counts as critical |
| One list | Admin > Approvals shows agent work, posts, videos, the weekly plan, lesson and quiz drafts, tutor answers, course reviews and payouts. Yes or no works there when the draft can be shown whole; the rest links to its own page |
| Telegram | A private bot sends each new draft once, with buttons where that is safe |
| Stop switch | `/stop` in Telegram, or Admin > Agent team |
| Week review | Admin > Week review; a link comes every Sunday at 18:00 IST |

## 2. Levels

`ask` (waits for you) < `delayed` (waits a while, then goes) < `sampled` (goes; you check some) < `alone`.

- A trigger keeps a level at or under its ceiling. Only a migration can raise a ceiling, add a row or make an action non-critical.
- One function raises a level, `ops_owner_set_level`: covered help replies, the 24 hour note and the tutor's cited answers,
  one step at a time and with evidence ([help-autonomy.md](help-autonomy.md)). The seven kinds of work on
  Admin > Approvals > Handed over have their own switches, all off at first ([hand-overs.md](hand-overs.md)).
- What the code enforces today: outward agent tasks always ask (`ops.tasks_guard`), except a covered help reply or handed-over work once you
  switched that on; a tutor answer goes out by itself only
  if automatic answers are on, it cites a lesson, and `tutor.answer_cited` is above `ask`; posts and videos need an
  approval. The other rows are the agreed limits for later phases.

## 3. What reaches the phone

| Kind | In Telegram |
|---|---|
| Critical (payouts, quizzes, exam questions, LinkedIn, the newsletter, and any kind not in the table) | A label and a link. Never a button |
| Learners' words, or words meant for one learner (help, tutor, reviews) | A label and a link. The draft can't leave the site, and nobody should approve what they can't read |
| Other agent work: reports for you, course suggestions, instructor checklists, suggested grades, comment replies, held messages | A label and a link |
| Videos, and drafts over 3,000 characters | A label and a link |
| Instagram posts, lesson text, the weekly plan | The whole draft with Approve, Reject (not for the plan) and Open to edit |
| Faults | The failing check, with a link. ntfy still sends them too: it is the only one that works when the website is down |

LinkedIn counts as critical because posts may go out under Rishi's own name.

Messages hold from 22:00 to 08:00 IST. Faults still come, silently unless learners are affected. Reminders: critical and
learners' items after 4 hours, then each morning; a dated post once, at half its wait, and then it expires unposted; the
plan on Monday morning; the rest once, the next morning. No answer never counts as yes.

The holding note a learner gets after 24 hours is built and off ([help-autonomy.md](help-autonomy.md)). Not built yet: the pause of public posting after 14 days
without you (phase 3, when posts can go without an approval).

## 4. Security

- **Who:** a chat is linked with a one-time code from the signed-in Agent team page, for the superadmin only, valid 15
  minutes. Any other chat gets silence. If the superadmin changes, the old phone stops working.
- **Webhook:** `/api/ops/telegram` compares Telegram's secret header in constant time before reading the body. The secret
  is derived from the bot token, so there is one value to set. Updates are Zod-checked; groups are ignored.
- **Buttons:** each carries a random 160-bit code, stored hashed, single-use, 7 days, tied to a fingerprint of the draft.
  Editing the draft kills the button; the new draft comes as a new message. The database, not the website, checks the chat,
  the code, the fingerprint and that the action is not critical.
- **Effect:** a press runs the same function as the item's own page, as the superadmin, in one transaction, with the same
  audit row. `ops.desk_notices` records what was decided where, without draft text.
- **Stop:** checked in the functions that hand out due posts and in those that mark one as going out, so it also holds work
  already picked up. An upload already in flight finishes. Since step R4 it also holds approved comment replies (the Community manager) and agent emails
  (newsletter, course suggestions, instructor checklists) in the outbox ([r4-agents.md](r4-agents.md)). Starting again needs the signed-in page. Approved work whose
  time passed meanwhile goes out once started, so look at the list first.
- Errors and logs carry the status code only: the bot token is part of Telegram's address.

What a stolen, unlocked phone can do: approve Instagram posts, lesson text and the plan, and stop things. Nothing else.
Disconnect it on Admin > Agent team.

## 5. Switching it on (Rishi, in this order)

1. **Migrations** `20261226100000_ops_desk.sql` (done) and `20261227020000_ops_desk_agent_kinds.sql` on `ai-academy-prod`.
2. **Bot:** in Telegram, open [@BotFather](https://t.me/BotFather), send `/newbot`, pick a name and a username ending in `bot`.
3. **Vercel** → `ai-academy-prod` → Environment Variables: set the type to Secret first, then `TELEGRAM_BOT_TOKEN` with the
   token from BotFather. Never paste it anywhere else. Redeploy.
4. **Admin > Agent team** → Connect my phone → open the link on the phone → Start. The first messages come within 2 minutes
   (from 08:00 to 22:00).

To replace a leaked token: `/revoke` in BotFather, new value in Vercel, redeploy, Connect again.
To switch off: remove `TELEGRAM_BOT_TOKEN`. The Approvals page keeps working.

Phase 1 is done when a week of approvals was handled from the phone. The Week review counts them.

## 6. Files

| Piece | Path |
|---|---|
| Policy, list, notices, buttons, stop, access | `supabase/migrations/20261226100000_ops_desk.sql` |
| Names and rules for the agents of step R4 | `supabase/migrations/20261227020000_ops_desk_agent_kinds.sql` |
| Telegram messages and webhook | `apps/web/src/lib/ops/telegram.ts`, `apps/web/src/app/api/ops/telegram/` |
| Pages | `apps/web/src/app/(app)/admin/approvals/`, `team/`, `week/` |
| Tests | `supabase/tests/97_ops_desk_test.sql`, `apps/web/tests/telegram-desk.test.ts` |

A new outward task type needs a row in `ops.action_policy` (in a migration; the desk test fails without it) to get a proper name and, if it is public
content, phone buttons. A new table with something to approve needs a branch in `ops.waiting_items()` and `ops.desk_verdict()`.
