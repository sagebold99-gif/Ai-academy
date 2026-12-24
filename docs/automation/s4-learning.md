# Agent team, stage S4: the learning team

- Status: **merged** to `main` on 2026-12-20 (PR #41). Everything starts switched off: nothing reaches a
  lesson or a learner until Rishi turns it on in Admin > Learning team, and drafts and tutor answers wait for his yes.
- Asked for by Rishi on 2026-12-20 ("Learning team (S4)"), after S1 (PR #36) and S2 (PR #40) merged.
  Plan: [agent-team.md](agent-team.md), section 2.3.
- Owner: Rishi. Keep this page, [agent-team.md](agent-team.md), [ROADMAP.md](../ROADMAP.md) and
  [RELEASE-PLAN.md](../RELEASE-PLAN.md) in step in every agent-team pull request.

## 1. The three agents

| Agent | What it does | Who sees the result |
|---|---|---|
| **Course assistant** (`course-draft`) | On Rishi's request, drafts lesson notes (Markdown, 400 to 1200 words) for a reading, video or lab lesson, or 3 to 5 multiple-choice questions for a quiz lesson. It reads the course, the module and the other lessons' text, plus Rishi's optional brief ("cover cosine similarity") | Rishi, on Admin > Learning team. **Accept** puts notes into the lesson text (replacing it) or adds the questions to the quiz; **Redo with my note** sends it back; **Reject** drops it |
| **Tutor** (`tutor-answer`) | Answers questions that enrolled learners ask under a lesson ("Ask the tutor"), only from the course's own lessons: the asked lesson first, then up to three others found by Postgres full-text search. It names the lessons it used and says when it isn't sure | Rishi first. With "Send confident tutor answers without my review" on, an answer goes straight to the learner only when the tutor is sure **and** cites a lesson; everything else waits for Rishi, who can edit, send or close it |
| **Learner success** (`learner-nudges`) | Two emails, each with its own switch: a reminder to learners who haven't opened an unfinished course for 7 to 30 days (once per course every 14 days at most), and a congratulations note with the link to a new certificate. Since 2026-12-24 also live class reminders a day and an hour before each class (scanner `live-reminders`, its own switch; [live-ops.md](live-ops.md) A1) | Learners, once switched on |

The learner gets an email when an answer is sent (template `tutor_answered`, a link to the lesson, not the answer
itself). Learners can ask 10 questions a day; questions are 5 to 1,000 characters.

## 2. How it runs

- Workflow `ops-learning`, every hour at :15: a quick check (`learn-pending`) counts queued drafts and questions. The
  model starts only when something waits, then `tutor-answer` and `course-draft` run. Every day at 10:30 IST it runs
  `learner-nudges`.
- The model is the same as the news writer's: local Llama on the runner (`CONTENT_LLM_MODE=ollama`) or a free API
  tier (`api`). With neither set, drafts and questions stay queued and nothing fails.
- Each job runs as its agent (S1): Admin > Agent team can switch any of the three off, and three failures in a row
  stop it. Tutor answers and drafts to check show in Admin > Inbox and the daily digest.
- A draft that fails three times is marked failed and shows on the page; a question that fails three times goes to
  Rishi to answer by hand.
- Course text and learner questions go to the model as data, with an instruction never to follow what's inside them.
  The model's quiz answers are checked in code (2 to 6 options, no repeats, at least one right and one wrong
  answer); a tutor answer that cites a lesson the tutor wasn't given doesn't count as cited.
- Actions logs show ids and counts only, never course or learner text.

## 3. Where things live

| Piece | Path |
|---|---|
| Schema `learn` (settings, drafts, questions, reminders sent), worker functions `learn.*`, learner functions `learn_ask`, `learn_my_questions`, `learn_tutor_enabled`, admin `learn_admin_*`, inbox lines, the three agents marked built | `supabase/migrations/20261222400000_ops_s4_learning.sql` |
| SQL tests (drafting, accepting into lessons and quizzes, redo, retries, tutor off, enrollment, daily limit, review vs auto-answer, emails, reminders, inbox, access, audit) | `supabase/tests/46_learning_test.sql` |
| Worker jobs and prompts | `services/content/src/learn/` (`db.ts`, `jobs.ts`), `services/content/tests/learn.test.ts` |
| Emails `tutor_answered`, `learner_inactive`, `certificate_congrats` | `services/notifications/src/templates.ts` |
| Schedules | `.github/workflows/ops-learning.yml` |
| Admin page | `apps/web/src/app/(app)/admin/learning/` |
| "Ask the tutor" under lessons | `apps/web/src/components/lms/tutor.tsx`, `tutor-form.tsx`, `apps/web/src/app/learn/actions.ts` |

No one can read the `learn` tables directly: the worker (`content_service`), learners and admins use the functions.
Learners see only their own questions, and an answer only once it was sent. Every admin change writes `audit_log`
(`learn.settings_saved`, `learn.draft_requested`, `learn.draft_accept`, `learn.draft_reject`, `learn.draft_redo`,
`learn.question_answered`, `learn.question_closed`).

## 4. Rishi's steps

1. Done: merged on 2026-12-20 (PR #41).
2. The migration reaches `ai-academy-dev` with the next `db-migrate-dev` run (needs `DEV_DATABASE_URL`).
3. Admin > Learning team: press "Draft notes" or "Draft quiz questions" on a lesson to try the course assistant. The
   hourly run needs `CONTENT_DATABASE_URL` and `CONTENT_LLM_MODE`, like the news writer. Or run
   Actions > ops-learning > Run workflow.
4. When ready, tick "Show Ask the tutor on lessons". Leave "Send confident tutor answers without my review" off
   until the answers you've checked look right.
5. The reminder emails need the notifications service sending real email (Resend), as for the other emails.

No new accounts, secrets or costs.

## 5. Limits for now

- The tutor searches with Postgres full-text search, not embeddings. `pgvector` search can replace it later without
  changing the pages.
- Notes are drafted from text only. Captions, chapters and summaries from Rishi's recordings (faster-whisper) are a
  later step.
- No exam reminders or end-of-course survey yet; the plan in [agent-team.md](agent-team.md) keeps them for later.
- Reminder emails have no one-click unsubscribe yet. Add one before switching on the quiet-learner reminder for a
  large group.
- Accepting notes replaces the lesson's text. The old text is kept with the accepted draft in the database
  (`learn.drafts.replaced_md`) so it can be put back, but there is no button for that yet.
