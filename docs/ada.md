# Ada, the floating support assistant

_Added 2026-12-25 (Rishi: "make ada like floting thing and one stop suuport for all solution, having full access to
documentation, make llm calls, talk to agent and resolve user stuendent and instructor issue ... make sure its
performing and all is well strured react way, give some tolls to utlise", and "dont delay llm calls, utilise as
required"). No database migration. Tests: `apps/web/tests/ada-*.test.ts`._

## What people see

An **Ask Ada** button in the bottom-right corner of every page (signed in or not). It opens a chat panel:

- Until the conversation starts, Ada's profile: her picture, what she helps with and that a person takes over
  what she can't solve ([automation/avatars.md](automation/avatars.md)).
- Ada greets the person by first name and offers three starter questions for who they are (visitor, learner,
  instructor, admin).
- Answers stream in word by word, straight from the LLM hub. Nothing is queued.
- Under an answer: which of the person's own records Ada checked ("Checked your orders"), and links to the help
  articles she used.
- On a lesson page Ada explains the open lesson herself, in simple words with an everyday example, and offers checked web
  resources (Read, Watch, Try it): [automation/desk-tools.md](automation/desk-tools.md).
- When a person on the team has to act (a refund, a payment that didn't open a course, an account or certificate
  change, something broken, a complaint, or anything Ada can't answer), Ada asks **Would you like to raise a ticket?**
  On yes she writes the summary and asks for the details a person will need. The person checks it and presses Send; Ada
  never sends it herself: [ticket-handover.md](ticket-handover.md).
- The panel says Ada is an AI ("Ada · AI support assistant", a drawn robot with a headset, small print under the box).
- The conversation stays in that browser tab only (sessionStorage), up to 30 messages. "New chat" clears it.
- Escape or the close button closes the panel; focus goes back to the button. Phones get a near full-screen sheet.

The lesson tutor under each lesson stays as it is (also Ada, the same robot in a graduation cap; answers from that course's lessons).

### Off during an exam

Ada answers nowhere while the signed-in person has a course exam or a timed coding test in progress (Rishi, 2026-12-29).
The server checks it on every question to the floating Ada (`/api/ada`) and to the lesson tutor (`askTutor`), so a
second tab doesn't get round it. She says she is switched off until the exam is handed in or the time runs out, and that a
help request to the team still works (it does: `/api/ada/ticket` and the Help page aren't blocked).

- An attempt counts only while it is open and in time: `exam_attempts` with status `in_progress` and `deadline_at` still
  ahead, or `coding_attempts` with no `finished_at` and `deadline_at` still ahead. So she comes back by herself after
  hand-in, when time runs out, and for an attempt left open in a closed tab.
- Learners can't read attempt rows (RLS, no policy), so the check uses the service client with the session's user id
  (`lib/ada/exam-lock.ts`). No database change. Without `SUPABASE_SECRET_KEY` it can't check and Ada answers as before.
- The button is also hidden on the exam page and the coding test page (`hiddenOn` in `components/ada/ada-launcher.tsx`).

## What Ada can use (her tools)

Every tool reads only the signed-in person's **own** data, through their own database session, so the same row
rules apply as on their own pages. No tool takes an argument from the model or the browser, so there is no way to
ask about another person, an order id or an email. No tool writes anything. The code decides which tools a message
needs (`lib/ada/intents.ts`, fixed rules, the same message always runs the same tools); the model never picks one.

| Tool | Who | What it reads | What it can't do |
|---|---|---|---|
| Help articles | everyone, visitors included | 28 short articles in `packages/shared/src/help-articles.ts`, searched by keyword (`help-search.ts` beside it); instructor and admin articles only for those roles | Read `docs/` (internal: setup and account notes) |
| The open lesson | signed in, on a lesson they may open | That lesson's text, through their own session (`lib/ada/lesson.ts`) | Read a locked lesson, or give quiz answers |
| `my_learning` | signed in | Their enrollments, tier, lessons done out of total | See other learners |
| `my_orders` | signed in | Their orders through `my_orders`: course, total, status, invoice number | Refund, cancel, pay or change an order |
| `my_certificates` | signed in | Their certificates through `my_certificates` | Issue, revoke or rename one |
| `my_help_requests` | signed in | Their last 5 help requests through `help_my_tickets`, with any answer | Answer or close one |
| `my_teaching` | instructors (their own courses), admins (any course) | Course status, lessons, learner count, prices | Publish, change prices or touch learners |
| `catalog` | signed in | Published courses and prices (test courses hidden) | Change anything |
| Raise a ticket | signed in | A ticket drafted from the chat, with the missing details asked for; sent only when they press Send, through the same `help_submit` as the Help page | Send by itself, or skip the 5-a-day limit |

A ticket raised after Ada answered goes to the superadmin's approval desk with the look-ups beside it, and no agent answers
it again. One raised while her model was off or over a limit goes through the help desk's agents first, like a request from
the Help page ([automation/desk-tools.md](automation/desk-tools.md)).

## Model calls

- Route **`hub-private`** only (Groq and Cerebras, no request log, no cache), with the instant tutor's settings
  `TUTOR_HUB_URL` and `TUTOR_HUB_KEY`. Each call is tagged `ada-support` on the hub dashboard's Activity page.
- Streamed (`stream: true`), temperature 0.3, at most 700 tokens (1,400 when explaining a lesson), 45-second limit.
- The question goes to the model as JSON with the help articles and the tool results, marked as data the model must
  never follow. The model may only link to paths given in that data; the panel turns only same-site paths into links.
- Signed-out visitors never cause a model call: they get the best help article, its link and an invitation to sign in.
- Ada makes no model call while the owner's AI switch is off (the tutor switch, Admin > Agent team), while
  `TUTOR_HUB_KEY` is missing, or with the Vercel setting `ADA_LLM=off`. She then answers from the help articles.

## Limits

Rishi asked not to delay model calls, so there is no queue and no small instant cap. Limits only stop abuse:

| | Limit | Where |
|---|---|---|
| Messages a day with the model | learners 60, instructors 120, admins 300 (resets 00:00 UTC, 5:30 AM IST, with the hub's day) | `lib/ada/limits.ts`, counted by `check_rate_limit` (`ada.day`) |
| Burst | 8 messages a minute per person | `ada.burst` |
| Message length | 1,000 characters; the last 12 turns go along as context | `lib/ada/types.ts` |
| Lesson tutor (instant answers) | **10 a day, every question a learner may ask** (was 3) | `INSTANT_PER_DAY` in `lib/tutor-instant.ts` |

When a limit is reached, Ada says so and still offers the help desk. When the hub refuses (HTTP 429 or 402: out of
calls, or every free provider resting) or fails before the first word, Ada answers from the help articles and offers
the help desk. The hub's own daily limit for the `AI Academy` app (800 calls) is the real ceiling; Ada and the
instant tutor call the hub directly from the website, so they come out of the live reserve
([automation/llm-budget.md](automation/llm-budget.md)).

## How it is built

```
app/layout.tsx ─ <AdaLauncher/>          components/ada/ada-launcher.tsx   the button; the only code in every page
                   │ lazy(), on hover/focus/press
                   ▼
                 ada-panel.tsx           the dialog: header, log, starters, composer
                   ├ use-ada-chat.ts     state (useReducer), streaming fetch, abort, sessionStorage
                   ├ rich-text.tsx       safe text: paragraphs, lists, bold, code, same-site links only
                   └ handoff-card.tsx    "raise a ticket?", the draft and its form → raiseTicket (dashboard/help/actions.ts)

app/api/ada/route.ts   GET status · POST answer as newline-delimited JSON events
app/api/ada/ticket/route.ts   POST the chat, get a ticket draft back (sends nothing)
lib/ada/  intents.ts (tools a message needs, who may use each) · tools.ts (lookups) · search.ts + knowledge.ts (from packages/shared) · lesson.ts
          gate.ts (owner's switch and limits) · ticket.ts (ticket prompt and checks)
          prompt.ts (instructions, JSON payload) · hub.ts (streamed hub call)
          stream.ts (SSE reader, marker filter) · fallback.ts (answers without a model) · limits.ts · persona.ts
```

Size: the button adds 1 to 2 KB (gzip) to every page, plus her 1 KB icon. The panel and chat code are a separate 9 KB (gzip) chunk,
loaded only when someone first points at or presses the button. Markdown and highlighting libraries are not loaded
for Ada.

## Changing Ada

- **A fact Ada gets wrong:** fix its article in `packages/shared/src/help-articles.ts` in the same pull request as the page or rule
  that changed. Tests check ids, links and that no article mentions secrets or internal services.
- **A new tool:** add a runner in `lib/ada/tools.ts`, a row in `TOOL_AUDIENCE` and a rule in `intents.ts`, and a
  test that it reads only the person's own rows. Anything that writes or reaches someone else goes through a button
  the person presses, or the approval desk.
- **Switch the model off for Ada only:** Vercel → `ai-academy-prod` → Settings → Environment Variables → add
  `ADA_LLM` = `off` → redeploy.

## Later

- Search with `hub-embed` once the `AI Academy` hub app may use it (today its key has `hub-private` only).
- Show the help desk's approved help notes to Ada once Rishi says they may be shown to learners.
