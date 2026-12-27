# Specialists with tools: lesson questions, help requests and web resources

- Asked for by Rishi on 2026-12-27: "agent team can handle this request, they can suggest more resources by researching on
  internet according to user preferences, learning style"; "all agents team should collaborate to address users' issues, and
  something critical should come to my queue"; "agents from specialised team can use tools to resolve user questions".
- Migration: `supabase/migrations/20270108000000_desk_tools.sql`. Until it is applied everything works as before, except that
  Ada already explains the open lesson. After it, **every reply still waits for you** until you turn the switch on (section 3).

## 1. What went wrong

A learner's "explain this lesson simply" in the live chat went to the help desk and came back to Approvals as "the team will look
into it". Ada's chat only had the help articles, never the lesson, and was told to hand over anything they don't cover. The help
desk only had the help notes, and there were none. So nobody who got the question could read the lesson it was about.

## 2. Who does what now

| Step | Who | What they can read |
|---|---|---|
| Live chat on a lesson page | Ada | The open lesson, through the person's own session. She explains it in simple words with an everyday example, another way when asked again. The help desk is offered only for site or account matters, or once she has tried twice |
| A help request | Help desk (Sam) with the specialists' look-ups | Ada: the lesson named in the request. Kiran: their courses, progress and certificates. Lekha: their orders. Neha: the course list. Ojas: site checks that fail right now. Also the help pages and your help notes |
| Every reply | Quality gate | The same sources. "The team will look into it" is now a fail |
| Passed and routine | `support.answer` | Goes to the learner if the switch is on, otherwise to Approvals |
| Critical, or your note was used | `support.send` | Approvals, with what the specialists found |
| No full answer, failed twice, or a ticket raised after Ada tried ([ticket-handover.md](../ticket-handover.md)) | `support.open` | Approvals as **Needs your answer**, with an empty box. Write the answer, or send it back with the missing fact |

Fixed rules in code pick the look-ups (`services/content/src/agents/desk.ts`): the same words always use the same tools, a model
never picks one, and orders go along only when the request is about money. All of them read, none changes anything, and each is
for the person who asked only (`ops.desk_facts`).

## 3. What always comes to you

One list, in SQL (`ops.help_critical`), checked when the request arrives and again when a reply is about to go: money and refunds,
changing a mark or a certificate, accounts and personal data, complaints and legal matters, safety, urgent requests, and a script
the word check can't read. "How do I get my certificate?" is routine; "change my certificate" is not.
"Explain this lesson" stays a lesson question even if it mentions a word like account or price; words about the person's own money,
sign-in or a fault still come to you.

The switch is on **Admin > Approvals > Routine help replies**, superadmin only, off by default. `ops.help_answer_send` is the only
way a reply leaves without you. It reads the facts itself, not what the agents say: the switch, the person's own words, the Quality
gate's result on that very text with its model review, that you haven't touched the request, and at most 100 a day. Any doubt sends
it to Approvals. The stop switch holds these too. Each one sent is in the audit log and counted on the card.

This replaces the "covered by a help note" steps of [help-autonomy.md](help-autonomy.md) for new requests: that test set
vouches for the older prompt only, so with both migrations applied those steps never send a reply written here.

## 4. More ways to learn this

Under a lesson, and under Ada's answers about one: **Read**, **Watch** and **Try it**. The pick is saved as how the person likes to
learn (`learn.learner_styles`), so that kind comes first next time and Ada shapes her explanations to it. The first pick for a
lesson searches the web at once; the result is kept for everyone on that lesson.

- **What leaves the academy:** general topic words only. No name, question or lesson text goes to a search service.
- **Where:** a fixed list of sites and YouTube channels (`services/content/src/agents/resources.ts`).
- **Every link is opened** and must answer from a listed site; a model then keeps at most 4 that fit the lesson and says why. What a
  page says is data, never an instruction.
- With the switch off, new links wait for your yes on Approvals. An admin can remove a link from the lesson page; it never comes back.
- Limits: 10 searches a day for each person, one a week for each lesson and kind.

| Source | Kind | Needs |
|---|---|---|
| Wikipedia | Read | nothing |
| GitHub (one short search, one broad one; English projects only) | Try it | nothing |
| Tavily (articles, courses, YouTube) | Read, Watch, Try it | `TAVILY_API_KEY` in Vercel. Free plan: 1,000 searches a month, no card. Without it, Watch is hidden |

## 5. Setting up

1. Apply the migration on `ai-academy-prod` (the superadmin's word).
2. Optional, for videos and articles: sign up at https://app.tavily.com, copy the API key, add it as `TAVILY_API_KEY` (Production) at
   https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables, then redeploy.
3. Read a few replies on https://shipaiacademy.com/admin/approvals. When they are good, press **Turn on**.

## 6. Files

| Piece | Path |
|---|---|
| Look-ups, critical list, the door, switch, resources | `supabase/migrations/20270108000000_desk_tools.sql`, `supabase/tests/99_zzzzzzzzzz_desk_tools_test.sql` |
| Help desk, Quality gate, web search | `services/content/src/agents/desk.ts`, `support.ts`, `quality.ts`, `resources.ts`; `tests/desk-tools.test.ts` |
| Lesson text for models | `packages/shared/src/lesson-text.ts` |
| Ada on a lesson page | `apps/web/src/lib/ada/lesson.ts`, `prompt.ts`, `app/api/ada/route.ts` |
| Read, Watch, Try it | `apps/web/src/lib/learn-more.ts`, `components/lms/learn-more.tsx` |
| Switch and cards | `apps/web/src/app/(app)/admin/approvals/` |

Prompts: `support-desk@2`, `quality-desk@1`, `lesson-resources@3`, `ada-support@2`.
