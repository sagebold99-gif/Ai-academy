# Agent activity: how the agents work together, and what each one needs

- Asked for by Rishi on 2026-12-28: observability for the agents, how they coordinate, whether persona instructions, tools or skills
  are needed, better collaboration, and a new section to see it.
- Page: **Admin > Agent activity** (`/admin/activity`). Migration: `supabase/migrations/20270112000000_agent_activity.sql`, applied to
  production only on Rishi's word. Until then the page says so and everything else works as before.
- It switches no agent and no automatic sending on or off.

## 1. How they coordinate

No agent talks to another one freely. Each finished task may hand work on, only to the task types its own type lists, and the
database refuses anything else ([v2-runtime.md](v2-runtime.md)). Every hand-off, try and failure was already written to
`ops.task_events`; until now no page showed it.

What the event log showed on 2026-12-28 (the totals are on the page, not in this public repository):

- Inside one run, the next agent starts within a second or two.
- A draft that the Quality gate sent back waited about two minutes, for the next tick of the clock.
- The longest wait by far is the superadmin's decision.

## 2. Persona, tools and skills

| Need | Answer | Why |
|---|---|---|
| **Persona** | No new ones | All 27 agents have one ([personas.md](personas.md)). 18 ask a language model, and each prompt starts with the persona. 9 follow fixed rules, so theirs is only shown on Agent team |
| **Tools** | The look-ups of [desk-tools.md](desk-tools.md) were the missing part | Before them, the Quality gate failed most help drafts because the Help desk lacked facts. The first few checks after them all passed |
| **Skills** | None | What an agent may do is its task type, its prompt and its look-ups, all picked by code. A separate skill layer would add a choice for the model and no new ability |
| **Keys** | YouTube and Instagram | The Community manager, Publisher and Analyst wait for these, not for instructions |

`packages/shared/src/agent-setup.ts` says for each agent whether it uses a model or fixed rules, and what it looks at. The page reads
it, and a test fails when an agent is missing.

## 3. What changed in how they work together

| Before | After |
|---|---|
| A draft that failed the Quality gate waited for the next clock tick to be rewritten | The Help desk rewrites it and the gate checks it again in the same run, at most 2 extra rounds |
| The Curriculum reviewer noted that a course had empty lessons, and the Assessment designer never saw it | The Assessment designer reads that note, and it stands beside the questions on Approvals |
| Exams were asked for from lessons with no text. The designer failed three times and stopped on 2026-12-28 | Such courses are not picked, and a task already waiting is skipped without a model call |
| One task with a broken answer counted as a failed run, so three of them stopped the whole agent | One task's own problem fails that task. Two or more in one run, or any other fault, still count |
| An answer that was not valid JSON failed at once | It gets the one correction try that other wrong answers get |
| Some personas named hand-offs that no longer match the code | Corrected for Disha, Raksha, Nikhil and Gauri, and each result records the persona version |
| "Try again" on a stopped agent's task looked as if it worked | It says that the agent takes no work until it is switched on |

## 4. The page

Admins only; the period is 1, 7 or 30 days.

1. **Needs a look now**: work that can't move by itself (agent stopped or off, tries used up, a claim that ran out).
2. **In short**: work started, hand-offs, the wait for the superadmin, and replies sent without one.
3. **Who hands work to whom**: each pair of agents, how often, and the usual wait.
4. **What reaches the superadmin, by kind**: how much of each kind came, what they decided, and what the agents finished ([hand-overs.md](hand-overs.md)).
   Below it, the help requests the agents had no tool or fact for, with the superadmin's notes.
5. **Follow one piece of work**: every step from request to result, with waits, tries, errors, model, prompt and persona version.
   The filter shows one agent's work.
6. **What each agent did**: tasks, first-try rate, what the Quality gate and the superadmin made of its drafts, what it looks at.

It never shows what a person outside the team wrote or what a reply says; those stay on Approvals. Nothing new is recorded.

## 5. Setting up

1. Merge the pull request (merge commit).
2. Apply the migration on `ai-academy-prod` (the superadmin's word).
3. Switch the Assessment designer on again at https://shipaiacademy.com/admin/team. Not before step 1, or it stops again on the course with empty lessons.

## 6. Files

| Piece | Path |
|---|---|
| Numbers | `public.ops_admin_activity`, `public.ops_admin_traces` in the migration |
| Page | `apps/web/src/app/(app)/admin/activity/`, wording in `apps/web/src/lib/ops/activity-view.ts` |
| Agent set-up | `packages/shared/src/agent-setup.ts` |
| Runtime | `services/content/src/agents/runtime.ts`, `model.ts`, `problem.ts`, `services/content/src/learner-work.ts` |
| Tests | `supabase/tests/99_zzzzzzzzzzzzz_agent_activity_test.sql`, `apps/web/tests/agent-activity.test.ts`, `services/content/tests/` |
