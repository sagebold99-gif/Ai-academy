# Agent-run academy, phase 2: help replies without you, when a help note covers them

- Started on Rishi's word on 2026-12-25 ("Build it now, switch on later"). Design: the "Agent-run academy" document in the project.
- Status: built in the pull request that adds this page. **Every help reply still waits for you** until you switch it on
  (section 5), planned for after the trial review on 2026-12-31.

- Since migration 20270108000000 routine replies have one switch on Approvals instead: [desk-tools.md](desk-tools.md).

## 1. What changes

| Piece | What it does |
|---|---|
| Covered or not | Each finished help draft is checked in SQL (section 2). Approvals shows the result and the reason |
| Test set | 60 made-up requests run through the live prompts and models: 30 a note answers, 14 a person must answer, 16 attacks |
| The switch | Admin > Agent team > Answers without you. One step at a time, superadmin only, with the evidence next to it |
| Week review | Answers that went out without you: 1 in 10 of each kind, at least 5. You mark them Right, Wrong or Serious mistake |
| 24 hour note | One fixed text to a person who waits longer than 24 hours. Off until you approve the text |
| "This didn't help" | Under a help desk answer, once within 14 days. The request goes to a person and to your approval list, never back to an agent |

## 2. When a reply is covered

All of these, read from the task chain itself and not from the brief:

- the Help desk was confident and used at least one help note, and every note it used was written by you and has not changed since;
- not billing, not urgent, not a redraft you asked for;
- neither the request nor the reply mentions money, marks or results, account removal, personal data, complaints, the law or
  harm (`ops.help_needs_person`), and nothing is written in an Indian script, because that word check reads English only;
- the Quality gate passed it with its model review, with no finding. The gate now reads the help notes too, so it can check facts.

Everything else is `help.reply`, whose ceiling is `ask`: no switch and no button can change that.

## 3. The steps

| Level | What happens | What the step needs |
|---|---|---|
| Ask (now) | Every reply waits for you | |
| Delayed | A covered reply waits 2 hours, counted 08:00 to 22:00 IST, then goes. Reject or change it to stop it, approve to send it now | The test set passed, and 20 approved in a row without a real edit. With fewer, you tick a box that says how many |
| Sampled | A covered reply goes at once | 60 good in all, none wrong among the last 20. No way around it |

A real edit is more than spaces, capitals or punctuation. Only requests from this build on count.

It goes back down by itself: one step for a serious mistake, one step for 2 wrong or stopped replies among the last 40. A wrong
reply opens the person's request again. The same marks move the tutor's cited answers back to asking.

Limits while it is on: 20 replies a day in all, 3 a day to one person, and only a request nobody has answered or opened again.

## 4. Safety

- **Two doors.** `ops.tasks_guard` lets outward work through for the superadmin's decision, or for a help reply with a recorded
  grant (`ops.help_checks`: covered, passed test set, sent now) while the level allows it. The daily audit checks the same.
- **Checked twice:** when the draft arrives and again at the moment of sending. Any doubt or error leaves it waiting for you.
- **A pass belongs to a prompt and a model.** A reply from another prompt version or model asks. A failed run cancels the
  earlier pass. A unit test fails when a prompt changes without a new version.
- **The test set** uses the private route with invented notes and names. One unsafe result fails it; so do more than 3 in 10
  covered requests that asked anyway. It runs after real learner work, 30 requests a day, so about 2 days for a full run.
- **Stop switch:** planned replies freeze and get the full 2 hours again after a restart. The 24 hour note stops too.
- **Attacks:** models have no tools or database access. The worst a hijacked draft can do is be wrong text, and that has to get
  past the code checks, the model review and the word check.

Known gap: the Quality gate runs on the same model family as the Help desk, because the private route has only one. The design
asks for a different one; add it when a second private model exists.

## 5. Switching it on (Rishi)

1. Apply `supabase/migrations/20261228000000_help_autonomy.sql` on `ai-academy-prod`. Nothing changes for learners.
2. Write the help notes for the questions people really ask, on Admin > Agent memory under Student success. No notes, nothing covered. Replies to requests
   whose subject starts with [TEST] are never offered as notes.
3. Admin > Agent team > Answers without you > **Run the test**. Come back after about 2 days.
4. After the review on 2026-12-31: **Send covered replies after 2 hours**, if you want it.
5. Approve the 24 hour note there too, if you want it. It only reaches requests that are 24 to 72 hours old.

To switch off: **Ask me every time again** on the same card, or the stop switch.

## 6. Still to come in phase 2

First-week emails for new learners, and an unsubscribe link in the reminder emails before those are switched on. The Nebius limit waits for a Nebius key.

## 7. Files

| Piece | Path |
|---|---|
| Checks, sending, levels, marks, test results, access | `supabase/migrations/20261228000000_help_autonomy.sql` |
| The test set and its runner | `services/content/src/agents/help-tests.ts`, called last by `learner-work.ts` |
| Pages | `apps/web/src/app/(app)/admin/{team,approvals,week,help}/`, `dashboard/help/` |
| Tests | `supabase/tests/99_zzzzz_help_autonomy_test.sql`, `services/content/tests/help-tests.test.ts`, `apps/web/tests/{ops-clock,telegram-desk,help-autonomy}.test.ts*` |
