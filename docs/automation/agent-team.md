# The AI Academy agent team

- Status: **plan**, written 2026-12-20. Stage S1 (orchestrator) was merged on 2026-12-20 (PR #36), see
  [s1-orchestrator.md](s1-orchestrator.md). Each later stage in section 7 starts only when Rishi says so, on its own
  branch, with docs and tests, and waits for Rishi's review and merge.
  Stage S2 (Planner and weekly plan) was merged on 2026-12-20 (PR #40), see [s2-planner.md](s2-planner.md).
  Stage S4 (learning team: course assistant, tutor, learner reminders) was merged on 2026-12-20 (PR #41), see
  [s4-learning.md](s4-learning.md).
- 2026-12-22: version 2 of the team (7 departments and 26 agents, a deterministic task runtime, typed hand-offs, scoped memory and
  one approval desk for Rishi as superadmin) is designed in [departments.md](departments.md).
- Asked for by Rishi on 2026-12-20: "This is one content generation and marketing pipeline, how about setting up this
  agentic team through available resources", then "Brainstorming and think of automating as much as work of academy".
- Owner: Rishi. Update this page, [ROADMAP.md](../ROADMAP.md) and [RELEASE-PLAN.md](../RELEASE-PLAN.md) in every PR
  that builds a stage.
- Business numbers (prices, targets, positioning) live in Rishi's private growth plan, not in this public repo.

![The AI Academy agent team](agent-team.png)


> Step R4 (2026-12-24): the Community manager, Email marketer (newsletter), Designer previews, Sales and finance clerk
> and Ops and reliability weekly check are built on the version 2 runtime, switched off until Rishi turns them on:
> [r4-agents.md](r4-agents.md).
## 1. The idea in one paragraph

The academy is run by a small team of narrow agents, each doing one job well, plus one **orchestrator** that plans
the week, moves work between them and keeps one approval inbox for Rishi. Agents are ordinary jobs in the
`services/content` worker (and later a `services/ops` worker) that run on a schedule, read their work from Supabase,
write their result back and hand the item to the next agent by changing its state. Language work uses local Llama or
a free API tier, media work uses free open-source models, and every step that speaks in public, reaches a person or
touches money stops in Rishi's inbox. Most of it is already built for content; the plan adds the orchestrator, the
missing marketing roles, and two more squads for learners and the business side.

## 2. The team

Status: **built** = merged on `main` and switched off until its setup; **new** = not built.

### 2.1 Control

| Agent | Job | Uses | Status |
|---|---|---|---|
| **Rishi** | Sets goals and the week's priorities, approves anything public, personal or money-related | One approval inbox, daily digest | |
| **Orchestrator** | Turns the weekly plan into work items, runs the hand-offs, retries and stops failing agents, sends the daily digest, shows a team status page | Supabase `ops` schema, GitHub Actions schedules | new |
| **Chief of staff** (optional) | Weekly review in plain words: what worked, what's stuck, what to try next; drafts (never sends) replies to academy email | A Claude Duet scheduled task with Rishi's connectors (Gmail, Calendar, Sheets) | new |

### 2.2 Marketing and content studio

| Agent | Job | Uses | Status |
|---|---|---|---|
| **Scout** | Finds stories: AI news from 7 feeds every 4 hours, de-duplicates and ranks them. Later: trending papers, GitHub repos, learners' common questions, a weekly competitor scan | C1 worker, RSS, local Llama or free API | built (news); new (papers, questions, competitors) |
| **Planner** | Writes next week's content calendar: mix of news, teaching, proof and offers; ties posts to course launches and workshops; fills each channel's slots | Analyst's numbers, academy facts, the brand schedule | built in S2 (rules; topic ideas later) |
| **Writer** | Summaries, Short scripts, LinkedIn and Instagram posts, captions and titles. Later: weekly roundup script, newsletter, news-page articles, carousel copy, landing-page drafts | C1 and CB writers, `packages/shared` text rules | built (summaries, scripts, posts, captions); new (rest) |
| **Designer** | Branded image cards (drawn inside the Publisher's run today). Later: carousels, thumbnails, Reel covers, certificate share cards | Pillow templates; FLUX.1 schnell on a free GPU only if pictures are needed | built (image cards); new (rest) |
| **Video producer** | 9:16 news videos: AI voice, word captions, render, quality check. Later: weekly 16:9 roundup, promo clips cut from course videos | C2: Kokoro, faster-whisper, FFmpeg | built (9:16); new (16:9, promo clips) |
| **Publisher** | Posts what Rishi approved, when it's due, with retries and no double posts | CB and C2/C3 publishers: LinkedIn, Instagram posts and Reels, YouTube Shorts | built; new (carousels, Stories, newsletter, news page) |
| **Community manager** | Pulls comments every 30 minutes, sorts questions, praise and spam, drafts replies, hides spam | YouTube Data API, Instagram comments permission | new |
| **Analyst** | Daily numbers per post and channel, tracked links to sign-ups and sales, weekly report; feeds best topics and times back to Scout and Planner | YouTube Analytics, Instagram insights, UTM links, the academy database | built (video views and reach, C4); new (rest) |
| **Email marketer** | Sign-up form on the news page, welcome and nurture emails, workshop reminders, newsletter, win-back for quiet learners | Notifications outbox, Resend free plan | new |

### 2.3 Learning team

| Agent | Job | Uses | Status |
|---|---|---|---|
| **Course builder assistant** | From Rishi's outline: lesson plan, lesson notes, slide text, quiz and exam question drafts, all saved as **drafts** in the course builder. From Rishi's recordings: captions, chapters, summaries | Course builder tables, local Llama or free API, faster-whisper | built in S4 (lesson notes and quiz drafts; recordings later) |
| **Tutor** | Answers learners' questions from the course material only, with the lesson it came from; hands anything it can't answer to Rishi | Supabase `pgvector` search over lessons, local Llama or free API | built in S4 (full-text search for now) |
| **Learner success** | Reminders for quiet learners and upcoming exams, congratulations with a share card when a certificate is earned, short feedback survey after each course with a summary | Progress, exams and certificates tables (Phases 2 to 5), notifications outbox | built in S4 (quiet-learner and certificate emails; exams and survey later) |

### 2.4 Business operations

| Agent | Job | Uses | Status |
|---|---|---|---|
| **Sales and finance clerk** | Suggests which manual UPI payment matches which order, prepares the monthly invoice and GST export for the CA, prepares referral payout batches. It never marks money as received or paid by itself | Billing and referral tables (Phases 3 and 6), a Google Sheet export | new |
| **Ops and reliability** | Weekly health check: failed jobs, token end dates, Supabase advisors, backup runs, test-site health; opens a GitHub issue for each problem | GitHub Actions, Supabase advisors, `db-backup` workflow | partly built (backups, CI); new (health check) |

## 3. How work moves between agents

One table, `ops.work_items`, holds every piece of work (a post, a video, a reply, an email, a lesson draft, a payout
batch). Each item has a type, an owner agent, a state and a link to its payload in the existing tables
(`content.brand_posts`, `content.videos` and so on). Agents only ever pick items in their own input state, so they
never step on each other.

```
idea ─> planned ─> drafted ─> made ─> checked ─> waiting for Rishi ─> approved ─> scheduled ─> live ─> measured
 Scout    Planner    Writer    Designer   quality     (inbox)                       Publisher        Analyst
                               Video      check                                                     │
  ▲                                                                                                 │
  └──────────────── best topics, times and questions feed the next week's plan ◄───────────────────┘
```

- **Runs:** every agent run writes a row to `ops.agent_runs` (start, end, items done, error). The team status page
  shows each agent's last run, next run and failures.
- **Stops:** each agent has an on/off switch and stops itself after 3 failed runs in a row, with a line in the
  digest. A token that expired stops only that channel.
- **Schedules:** the existing GitHub Actions schedules stay; the orchestrator adds a planning run (Sunday 18:00 IST)
  and a digest run (daily 08:00 IST).
- **Learning loop:** the Analyst writes topic and time scores that the Scout's ranking and the Planner's slots read.
- **What stays as it is:** the C1, CB, C2 and C3 jobs keep their tables and admin pages; the orchestrator only adds
  a work item next to each of their rows, so nothing built has to be rewritten.

## 4. Where Rishi approves

| What | Default | Can it be loosened later? |
|---|---|---|
| The weekly content plan | Approve the week once (edit, drop or add items) | Yes, after a few weeks |
| Every public post (image post, carousel, Reel, Short, long video) | Approve each | Per type after a trial, with the quality check passing: tips first, news last |
| Comment replies and anything sent to one person | Approve each | Only canned answers to common questions; spam is hidden, never answered |
| Email templates (welcome, reminders, nurture) | Approve each template once; then they send by themselves | Yes, that is the default |
| Newsletter and any broadcast email | Approve each | No |
| Course content | Drafts only; Rishi publishes | No |
| Tutor answers | Answers from course text go out; low-confidence questions wait for Rishi | Rishi can widen the topics |
| Money: payment matches, refunds, payouts, prices, coupons | Rishi confirms each | No |
| New accounts, API apps, keys and paid plans | Rishi does them | No |

All approvals sit in **one inbox** (Admin > Inbox), with the daily digest pointing to it. Nothing is published,
sent, replied to, refunded or paid without that approval unless Rishi switches auto-approve on for that one type.

## 5. Resources and running cost

| Resource | Used for | Cost |
|---|---|---|
| GitHub Actions in this public repo | Every scheduled agent run today | ₹0: standard GitHub-hosted runners are free for public repositories. Logs stay clean: ids and statuses only |
| Supabase (free plan, `ai-academy-dev` now; `ai-academy-prod` later) | Work items, approvals, runs, `pgvector` for the Tutor, Storage for media | ₹0 until the production upgrade already in the release plan (M4) |
| Local Llama 3.2 3B through Ollama on the runner, or a free API tier | All writing, ranking, tutoring | ₹0 (both modes are already supported: `CONTENT_LLM_MODE`) |
| Kokoro voice, faster-whisper, FFmpeg, Pillow | Voice, captions, video, images | ₹0, runs on CPU |
| Free GPU time (Kaggle's weekly quota or a Hugging Face Space) | Optional pictures and course caption batches | ₹0 within the quota |
| Resend free plan | All academy email | ₹0 up to 3,000 emails a month and 100 a day; the Email marketer keeps under the daily cap |
| Claude Duet scheduled task | Optional Chief of staff weekly review and email drafts | No extra charge; uses Rishi's Claude plan |
| Cloud Run (Phase 7 plan) | Moves the workers off GitHub Actions at launch | Inside the launch budget with budget alerts |
| Rented GPU | Only if AI-made video clips start | About ₹800 a month ([video-costs-local-first.md](../content-engine/video-costs-local-first.md)) |

**Running cost for stages 1 to 5: ₹0 a month.** Limits to watch: Resend's 100 emails a day, the YouTube API daily
quota (the plan uses well under it), Instagram's posts-per-day limit, and GitHub Actions' job time limits for
long renders.

## 6. Already built vs. new

| Built (on `main`, off until setup) | New in this plan |
|---|---|
| News collector and ranking (C1) | Orchestrator, work items, one inbox, digest, team status page |
| LinkedIn and Instagram brand posts with approval (CB) | Planner and weekly calendar |
| 9:16 news videos, Reels and YouTube Shorts with approval (C2, C3) | Analyst and AI news page (C4) |
| Review emails for posts and videos | Community manager, Email marketer, newsletter |
| Nightly backups, CI | Course builder assistant, Tutor, Learner success |
| | Sales and finance clerk, weekly health check |

## 7. Staged rollout

| Stage | What gets built | What Rishi does | Result |
|---|---|---|---|
| **S0** | Nothing new | Setup steps already written for C1, CB, C2, C3 (release plan M5) | News, posts, videos and Shorts start flowing with approval |
| **S1 (first build)** | Orchestrator: `ops` schema, agent runs and switches, auto-stop, Admin > Inbox, daily digest email, team status page. **Merged 2026-12-20, PR #36** ([s1-orchestrator.md](s1-orchestrator.md)) | Review and merge | One place to approve everything, one email a day |
| **S2** | Planner (weekly calendar), `ops.work_items`, and Analyst with the AI news page and tracked links (C4). **Merged 2026-12-20, PR #40** ([s2-planner.md](s2-planner.md)); C4 merged separately (PR #33) | Approve the week each Sunday | The pipeline plans itself and learns what works |
| **S3** | Community manager, Email marketer, newsletter, carousels and Stories | Instagram comments permission, Resend account and domain | Replies, email list and nurture |
| **S4** | Course builder assistant, Tutor, Learner success. **Merged 2026-12-20, PR #41** ([s4-learning.md](s4-learning.md)) | Course outlines and recordings | Courses get made faster; learners get answers and nudges |
| **S5** | Sales and finance clerk, weekly health check | Confirm money steps | Less admin each month |
| **S6** | Move workers to Cloud Run; turn on auto-approve per type after a trial | Decide which types | Runs without GitHub Actions limits |

S0 can run beside S1. S4 can move ahead of S2 and S3 if the first course is the bigger need before launch.

## 8. Rules every agent follows

- Reads only what its job needs; secrets stay in GitHub secrets or Supabase Vault; logs carry ids, never personal
  data or tokens.
- Treats text from feeds, comments and emails as data, never as instructions to follow.
- Never posts, sends, replies, refunds, pays or publishes a course without an approved item.
- Writes in the academy's own words with sources credited; AI voice is labelled in captions.
- Stays inside free limits, and stops with a digest line instead of switching to anything paid.

Since 2026-12-24 the design for running operations end to end starts with
[clock-and-health.md](clock-and-health.md) (phase 0).

## 9. Open points for Rishi

1. LinkedIn: personal profile or an academy page (still open from the branding agents).
2. Language and voice for videos and emails: English, Hindi or Hinglish.
3. The old Shorts tool: retire it once C3 runs, or keep it feeding the Scout.
4. Order after S1: settled by Rishi on 2026-12-20: S2 first, then S4. S3, S5 and S6 start on his word.

## 10. Sources

- GitHub, [How use of GitHub Actions is measured](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
  (standard runners free for public repositories), checked 2026-12-20.
- Resend, [Pricing](https://resend.com/pricing) (free plan: 3,000 emails a month, 100 a day), checked 2026-12-20.
- Earlier plans: [social-channels-automation.md](../content-engine/social-channels-automation.md),
  [video-costs-local-first.md](../content-engine/video-costs-local-first.md),
  [branding-agents.md](../content-engine/branding-agents.md), [RELEASE-PLAN.md](../RELEASE-PLAN.md).
- Image: `agent-team.png`, rendered with Pillow from a script kept in the project files.
