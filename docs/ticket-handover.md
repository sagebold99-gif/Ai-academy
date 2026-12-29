# Handing over to a person: the ticket

_Added 2026-12-27. Rishi: "ask user would you like to raise a ticket (when agent can not solve issues with available tools
and skills, redirect to human). Assist user throughout ticket creation by summarising issue and making sure required
details are attached." No database migration._

## What people see

1. Someone asks Ada. She answers from the help pages and their own records first.
2. When she can't settle it, a card under her answer asks **Would you like to raise a ticket?** with **Yes, raise a ticket**
   and **No, thanks**.
3. On yes, Ada writes the subject and a short summary, picks out the details they already gave, and asks for the rest.
4. They check it, change anything, fill in what is missing or tick **I don't have this**, and press **Send ticket**.
5. The answer comes on `/dashboard/help` and by email, as for any help request.

Nothing is sent before their press. Up to 5 tickets a day, as before (`help_submit`).

The Help page's form has the same "What is it about?" list and detail boxes, all optional there: its requests go to the
agents first, and most need no such details.

## When she offers it

Any one of these (`lib/ada/intents.ts`, `lib/ada/prompt.ts`):

- The question is one only a person can settle: a refund, a double charge, a wrong name, a complaint, "raise a ticket".
- After an answer they say it didn't help: "still not working", "same error", "that didn't help".
- Ada herself finds she can't answer from the data (she ends with a marker the server takes out).
- Her model can't be reached, or a limit is reached.

On an open lesson she explains first. "I still don't get it" about a lesson brings another explanation, not a ticket.

## What each kind needs

`packages/shared/src/ticket.ts` holds the list; the form, the server and the agents all use it.

| About | Needed | Also asked |
|---|---|---|
| A payment, refund or invoice | course, when they paid, UPI or bank reference (or order number) | amount |
| Something on the site isn't working | page, what they saw, device and browser | |
| Account or sign-in | what should change | |
| A certificate, mark or result | course, what should change | |
| A course, lesson or live class | course | lesson |
| Something else | nothing | |

It takes text only. Screenshots can't be attached yet: that needs private file storage and a database change.

## Where the ticket goes

| Raised | Path |
|---|---|
| After Ada answered and couldn't settle it | Dispatcher, Trust and safety, then straight to **Approvals** as **Needs your answer**. No agent answers it a second time. One exception, while site faults are handed over ([automation/hand-overs.md](automation/hand-overs.md)): a ticket that says a lesson doesn't work goes to Ojas first. If the page and its video work, the person gets the steps to try; only a broken page or video, a result he can't settle, an urgent ticket or one where the person asked for a person in their own words reaches Approvals, with what he found on the card |
| While Ada's model was off or over a limit | The help desk's agents, like any help request; then Approvals if they can't answer |
| From the Help page | The same |

The Approvals card shows the summary, the details, their last message word for word, what Ada looked at, and what the
specialists look up (their orders, courses, certificates). Write the answer there, or send it back with the missing fact and
Sam writes the reply. The agents know a handed-over ticket by one line in it, `(Ada couldn't settle this. It needs a person.)`
(`services/content/src/agents/handover.ts`). Someone who types that line by hand only gets a person sooner.

## Kept safe

- The model only writes the draft. Code keeps a detail only when it stands word for word in the chat, and drops the whole
  summary for the person's own words when it holds a number the chat doesn't.
- What Ada said after the person's last message isn't given to the model, so the summary can't claim they tried something
  she only suggested. Someone with a single course gets that course filled in, to check.
- Card numbers and the values of passwords, codes and PINs are taken out before the model sees the chat and again before
  the ticket is sent. A 12-digit UPI reference stays, also through Trust and safety, which used to hide it as an Aadhaar
  number.
- The draft uses the private route (`hub-private`, tagged `ada-ticket`), counts as one of the person's messages, and never
  runs for someone signed out. Without a model they get a draft in their own words.

## The check

`apps/web/evals/tickets.json` has 32 made-up chats: 24 Ada can't settle and 8 she can. `ticket-eval` in GitHub Actions
runs them through her own code with the real models. Start it by hand (Actions > ticket-eval > Run workflow): it takes about
56 of the 800 model calls a day that Ada and the help desk share, and on 27 Dec 2026 these checks used up the day's calls
(500 then). A range such as `18-32` runs only those chats. It fails if a password or a slipped-in instruction reaches a ticket, or if she offers a ticket in fewer than 9 of 10
chats she can't settle.

Files: `lib/ada/ticket.ts` (prompt and checks), `app/api/ada/ticket/route.ts` (draft), `components/ada/handoff-card.tsx`,
`components/ticket-fields.tsx`, `raiseTicket` in `dashboard/help/actions.ts`. Tests: `ada-ticket*.test.ts` (web),
`handover.test.ts` (content).
