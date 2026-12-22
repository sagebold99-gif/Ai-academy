# AI features through the LLM hub: what is built, how to switch it on, what to build next

- Asked for by Rishi on 2026-12-22 (IST): "think of utilizing LLMhub inside ai acedamy to enable ai" and
  "Enable agentic implementation".
- Status: Rishi picked #1, the instant tutor, on 2026-12-22 (6:53 PM IST): built, off until three Vercel settings are
  added ([automation/instant-tutor.md](automation/instant-tutor.md)). Other features wait for Rishi's word. Keep this page in step with
  [automation/departments.md](automation/departments.md), [llm-hub.md](llm-hub.md) and [ROADMAP.md](ROADMAP.md).
- Everything stays on free plans and is private; nothing here is commercial.

## 1. Where things stand (checked 2026-12-22, 6:45 PM IST)

| Piece | State |
|---|---|
| Live site `ai-academy-prod.vercel.app` | Up, on the merge of #75. #73 and #74 are open |
| LLM hub dashboard (`llm-hub-dashboard.sagebold99.workers.dev`) | Up. One user (sagebold99, private access on). One test call (hub-fast, answered by gpt-oss-120b). **No apps registered**, so AI Academy has no app key yet |
| Dashboard settings | `HUB_PRIVATE_TOKEN` not set (so `hub-private` is off for everyone), `CF_ANALYTICS_TOKEN` not set, `GOOGLE_CLIENT_SECRET` and `HUB_TOKEN` still plain text |
| Agent team on the production database | 26 agents, 14 built, 25 marked on, **none has ever run**. No superadmin yet. One task (the test help ticket) |
| GitHub Actions agent jobs (`ops-agents`, `ops-learning`, `content-*`) | Run on schedule and stop at the first step, because `CONTENT_DATABASE_URL` is not set. The content login role exists on production |

So the agentic side is built; it is idle only because three settings are missing (section 3).

## 2. Every place AI Academy calls a model today

All calls go through `services/content/src/llm.ts` from GitHub Actions jobs (never from the website), with checked
JSON answers, fixed system prompts that treat inputs as data, and logs that hold ids and counts only (this repo is
public, so its Actions logs are too).

| Job / agent | Who it serves | Hub route | Personal data? | Reaches a person after |
|---|---|---|---|---|
| News summaries (`summarise`) | public site | `hub-json` | no | publishing is Rishi's |
| Brand writer (`brand-draft`) | social posts | `hub-json` | no | Rishi approves |
| Video producer, Research Shorts (`video-render`, `research-plan`) | Instagram / YouTube | `hub-json` / `hub-long` | no | Rishi approves |
| Course assistant (`course-draft`) | instructors | `hub-long` | no | the instructor accepts the draft |
| Tutor (`tutor-answer`) | students | `hub-private` | **yes** (the student's question) | sent straight away only when confident and grounded in a lesson; otherwise Rishi reviews |
| Dispatcher, Help desk, Quality gate (help tickets) | students, instructors | `hub-private` | **yes** | the superadmin approves every reply on Admin > Approvals |
| Scout | marketing | `hub-fast` | no | Rishi |

The website itself makes no model calls.

## 3. Switch-on order (settings only, no new code)

Do these in order; each is Rishi's because it needs a sign-in, a password or a secret.

1. **Look at Admin > Agent team first.** 25 agents are marked on. As soon as step 3 lands they start on their
   schedules. Outward work still waits for the superadmin, but pause any agent you don't want running yet.
2. **Admin > Agent team > Make me the superadmin** (as sagebold99@gmail.com). Fixed by #69, so it works now.
3. **GitHub secret `CONTENT_DATABASE_URL`**: the content worker's login on the production database
   ([prod-setup.md](prod-setup.md) section 4). The role exists; only its connection string is missing in GitHub.
4. **Hub dashboard > Apps**: register `AI Academy`, daily limit 500, models `hub-fast`, `hub-json`, `hub-long`,
   `hub-private`. Make a key and paste it straight into GitHub, never into chat. Then in GitHub > Secrets and
   variables > Actions:

   | Kind | Name | Value |
   |---|---|---|
   | Secret | `CONTENT_LLM_API_KEY` | the dashboard key (starts `hubk_`) |
   | Variable | `CONTENT_LLM_MODE` | `api` |
   | Variable | `CONTENT_LLM_BASE_URL` | `https://llm-hub-dashboard.sagebold99.workers.dev/v1` |
   | Variable | `CONTENT_LLM_MODEL` | `hub-json` |
   | Variable | `CONTENT_LLM_TIMEOUT_MS` | `180000` |

5. **Private route.** Make an authentication token on the `llm-hub-private` gateway and save it on the dashboard
   Worker as the secret `HUB_PRIVATE_TOKEN` (Claude can do this through the Cloudflare connector on Rishi's yes,
   without the token ever showing in chat). Then set the GitHub variable `CONTENT_LLM_PRIVATE_GATEWAY` to
   `llm-hub-private`. Until then the tutor and help desk hold students' words and do not call a model (the tutor
   only since this page's pull request; before, it fell back to the shared gateway, which includes Gemini).
6. **Try it.** Actions > `ops-agents` > Run workflow, then `ops-learning`. Each call shows on the dashboard's
   Activity page under AI Academy, by job. Then answer the first items on Admin > Approvals.
7. Dashboard housekeeping (not blocking): switch `GOOGLE_CLIENT_SECRET` and `HUB_TOKEN` to Secret, add
   `CF_ANALYTICS_TOKEN` so the Limits page shows provider use.

## 4. What the free tiers can carry

| Route | Providers | Rough free capacity a day | Fits |
|---|---|---|---|
| `hub-private` | Groq and Cerebras (`gpt-oss-120b`), no Gemini, no logs, no cache | a few hundred calls of ~3,000 tokens (Cerebras about 1M tokens a day, Groq about 200K tokens a day, as read on their pages on 2026-12-21) | tutor answers, help tickets, grading feedback |
| `hub-json`, `hub-fast`, `hub-long` | Groq, Cerebras, Gemini | far more; Gemini's free tier adds most of it | public text and course drafts |

Free limits change often and are not promised. What this means for 111 to 500 students:

- The private pool is the tight one. The tutor's own limit is 10 questions per student a day; with 500 students that
  could ask for 5,000 calls. Plan on **3 tutor questions per student a day** at launch, and the app limit of 500 a
  day on the dashboard as the hard stop. The tutor already queues what it can't answer and tries again next hour.
- Course text and public content never need the private route, so they don't compete with students.
- Paid fallback (`hub-premium`) stays off. Turning it on would cost money and is Rishi's call.

## 5. Safety rules every AI feature keeps

1. **Students' and instructors' own words go only to `hub-private`.** No route means the feature waits; it never
   falls back to a gateway with Gemini.
2. **Inputs are data, not instructions.** Every prompt says so; answers must be one JSON object that a Zod schema
   checks; a failed check is a failed task, never a partial answer.
3. **No model acts on the outside world.** Models draft; code decides; anything a person receives passes the
   Quality gate and, until Rishi loosens it per task type, the superadmin.
4. **Grounded or reviewed.** Tutor answers that cite no lesson always go to review. Money, refunds and discounts are
   always flagged.
5. **Least data.** Send the lesson text and the question, not the student's name, email or payment details. Public
   Actions logs carry ids and counts only. The dashboard keeps no prompt or answer text.
6. **Limits per person and per app**: tutor 10 a day (lower to 3 at launch), help tickets 5 a day, app 500 a day,
   owner 1,000 a day on the dashboard.

## 6. New features, ranked

| # | Feature | For | Route | Effort | Why this rank |
|---|---|---|---|---|---|
| 1 | **Instant tutor in the lesson page**: the answer appears in seconds instead of next hour, grounded in the lesson, with "ask a person" when not confident | students | `hub-private` | medium: a server action in the web app with the dashboard key in Vercel, same prompt and checks as today's tutor | biggest effect on learning; reuses the tutor's prompt, limits and review queue |
| 2 | **Assessment designer**: question banks and final-exam drafts from a course's lessons, kept as drafts for the instructor | instructors | `hub-long` | small: one more job like the course assistant | course text only, so it uses the large free pool; saves instructors the most time |
| 3 | **Exam review coach**: after a failed final exam, a short study plan that points to the lessons behind the missed questions | students | `hub-private` | small | turns a fail into a next step; bounded to one call per attempt |
| 4 | **Grading assistant**: feedback drafts on written answers for the instructor to use or change | instructors | `hub-private` | medium: needs written assignments first (exams are multiple choice today) | waits on a product change |
| 5 | **Trust and safety screen**: checks text people write for abuse, spam and personal data before other agents use it | everyone | `hub-private` | small | protects the private pool and the other agents once traffic grows |
| 6 | **Admissions advisor**: suggests a course or path from a new sign-up's stated goal | new students | `hub-private` | small | helpful once there are more than three courses |
| 7 | **Curriculum reviewer** and **Instructor success** | instructors, Rishi | `hub-long`, `hub-fast` | small each | useful when outside instructors start submitting courses |

**Recommendation:** first switch on what is built (section 3), then build #1, the instant tutor. It turns the
academy's AI from a background job into something every student sees, and it reuses the parts that already have
tests and limits.
