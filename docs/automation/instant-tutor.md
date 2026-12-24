# Instant tutor: answers in the lesson in seconds, through the LLM hub's private route

- Asked for by Rishi on 2026-12-22 (IST): "Instant tutor" (first pick from [../ai-features-plan.md](../ai-features-plan.md)).
- Status: built in the pull request that adds this page. **Off until Rishi adds three Vercel settings** (section 3).
- Builds on the S4 tutor ([s4-learning.md](s4-learning.md)): same queue, same prompt, same review rules.

## 1. What changes for a learner

Before: a learner asks under a lesson, the question waits for the hourly `ops-learning` job, and an email says when
the answer is there (usually within a few hours).

After: for every question a learner asks (up to 10 a day; it was the first 3 until 2026-12-25), the website answers right away, usually in a few seconds. The
answer shows under the lesson at once when it is confident, grounded in a lesson and auto-answer is on in
Admin > Learning; otherwise it waits for a teacher, as before. Any instant answer that fails goes to the hourly job
exactly as today. Nothing changes while the three settings are missing.

## 2. How it works

```
learner asks (Ask the tutor)
  -> learn_ask                     the existing checks: signed in, enrolled, tutor on, 5-1,000 characters, 10 a day
  -> learn_instant_claim (server)  only a question nobody has tried, only while the tutor is on, 3 a learner a day
  -> LLM hub dashboard /v1         route hub-private only (Groq, Cerebras: no Gemini, no logs, no cache), job tag tutor-instant
  -> learn_instant_save            the worker's own save: answered (auto-answer on and confident and grounded) or review
       on any failure -> learn_instant_failed -> back in the queue for the hourly job
```

| Piece | Where |
|---|---|
| Claim, save, fail (service role only; learners get "permission denied") | `supabase/migrations/20261224400000_tutor_instant.sql`, tested in `supabase/tests/46_tutor_instant_test.sql` |
| Prompt, answer schema, grounding check (shared with the worker) | `packages/shared/src/tutor.ts` |
| Server call to the hub | `apps/web/src/lib/tutor-instant.ts`, tested in `apps/web/tests/tutor-instant.test.ts` |
| The form's message after asking | `apps/web/src/app/learn/actions.ts` (`askTutor`) |

Safety: the question and the lessons go to the model as JSON data under a prompt that says never to follow
instructions inside them; the reply must pass a Zod schema; an answer that cites no lesson it was given is marked
not confident, so it goes to review; the server refuses any key that isn't a hub dashboard key (`hubk_`) and any
address that isn't https; only the question and up to four lessons are sent, never the learner's name or email;
error messages keep the HTTP status only.

## 3. Switching it on (Rishi)

All three go in Vercel → `ai-academy-prod` → Settings → Environment Variables (Production, mark each **Sensitive**),
then redeploy. Never paste them in chat.

| Name | Value |
|---|---|
| `SUPABASE_SECRET_KEY` | Supabase → ai-academy-prod → Project Settings → API keys → create a new secret key (`sb_secret_…`) named `vercel-web` |
| `TUTOR_HUB_URL` | `https://llm-hub-dashboard.sagebold99.workers.dev/v1` |
| `TUTOR_HUB_KEY` | Hub dashboard → Apps → **AI Academy** → Make a key (a second key, separate from the GitHub one, so either can be revoked alone) |

Also needed, as for the S4 tutor: Admin > Learning → tutor on. Turn auto-answer on only when you are happy for
confident, grounded answers to reach learners without your check.

The same settings run the clock's text agents ([clock-and-health.md](clock-and-health.md)): failed and over-limit questions
are then answered within minutes instead of by the hourly job.

To switch it off: remove `TUTOR_HUB_KEY` and redeploy. Questions then wait for the hourly job again.

## 4. Limits on free plans

- 10 instant answers per learner a day (`INSTANT_PER_DAY` in `tutor-instant.ts`), which is every question a learner
  may ask (10 a day). It was 3 until 2026-12-25, when Rishi asked not to delay model calls; see [../ada.md](../ada.md).
- The `AI Academy` app on the hub: 500 calls a day, shared with the GitHub jobs. The private route's free capacity is
  a few hundred calls a day (see [../ai-features-plan.md](../ai-features-plan.md) section 4).
- Each call has a 25-second limit; a slow or failed call goes to the hourly job.
