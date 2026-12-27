# AI models through the LLM hub

_Updated 2026-12-22: the hub now runs on Cloudflare AI Gateway (free plan), not Cloud Run. The hub's own setup,
routes and runbook live in the repo `rushipanchal2/LLM-hub` (docs/setup.md, docs/calling.md)._

## Today: Cloudflare AI Gateway

The hub is two Cloudflare AI Gateways on the sagebold99 Cloudflare account (`c9c7b53bbfc274af5555177b5fb937ae`):
`llm-hub` (Groq, Cerebras, Gemini) and `llm-hub-private` (no Gemini, for personal data). Each gateway has routes
named like the old hub's models: `hub-fast`, `hub-json`, `hub-long`. A route tries its providers in order, so one
provider hitting its free limit moves the call to the next. Apps call the gateway's OpenAI-compatible address with
their own Cloudflare token.

`services/content/src/llm.ts` knows the gateway's address (`gateway.ai.cloudflare.com`). There it:

- sends the token in `cf-aig-authorization` (not `Authorization`),
- turns `hub-json` into the route name `dynamic/hub-json` (and `hub-long` for course drafts),
- sends each job's tag (`summarise`, `brand-draft`, `video-render`, `course-draft`, `tutor-answer`) in the
  `cf-aig-metadata` header, so the gateway's analytics show use per job,
- asks Cloudflare not to keep prompt text in its logs (`cf-aig-collect-log-payload: false`) and names itself in
  `User-Agent` (Cloudflare turns some default user agents away with error 1010).

Every AI job runs in GitHub Actions, so the settings go in GitHub → this repo → Settings → Secrets and variables →
Actions:

| Kind | Name | Value |
|---|---|---|
| Variable | `CONTENT_LLM_MODE` | `api` |
| Variable | `CONTENT_LLM_BASE_URL` | `https://gateway.ai.cloudflare.com/v1/c9c7b53bbfc274af5555177b5fb937ae/llm-hub/compat` |
| Variable | `CONTENT_LLM_MODEL` | `hub-json` |
| Variable | `CONTENT_LLM_TIMEOUT_MS` | `180000` |
| Secret | `CONTENT_LLM_API_KEY` | the academy's Cloudflare token for the gateway (made in LLM-hub docs/setup.md, step 6; never paste it in chat) |

Leave `CONTENT_LLM_HUB_SA` unset: it is only for the Cloud Run hub below.

The jobs also need the content database login (secret `CONTENT_DATABASE_URL`, [prod-setup.md](prod-setup.md)
section 4); without it every AI workflow fails and says so, hub or not.

Privacy: set the variable `CONTENT_LLM_PRIVATE_GATEWAY` to `llm-hub-private`. Then learners' tutor questions and
everything in the agent team's help-ticket chain (docs/automation/v2-runtime.md) go only through that gateway (no
Gemini, no request log, no cache): the worker swaps the gateway name in the address. Without it, tutor questions
stay queued (since 2026-12-22; before that they went through `llm-hub`, whose Gemini free tier may use inputs for
training outside the EU, UK and EEA), and the help desk agents don't use a model at all. The agent team's other calls use a fixed seed, temperature 0 and the
gateway's answer cache.

## Through the hub dashboard (with the academy's own app key)

_Added 2026-12-22._ The hub now has a dashboard (`https://llm-hub-dashboard.sagebold99.workers.dev`, LLM-hub
`docs/dashboard.md`). Calling through it instead of the gateway's own address gives the academy its own daily
limit and model list, and puts every call on the dashboard's Activity page, split by job, with failures and speed.
The dashboard keeps the Cloudflare token on its server, so the academy holds only a dashboard key, and it keeps no
prompt or answer text.

`services/content/src/llm.ts` switches to this mode by itself when `CONTENT_LLM_API_KEY` is a dashboard key (they
start with `hubk_`). There it sends the key in `Authorization`, the plain route name (`hub-json`, `hub-long`), each
job's tag in `X-Hub-Job`, and `X-Hub-Cache-Ttl: 3600` where the gateway cache was used before. Nothing else in the
workers changes.

To switch (Rishi, signed in to the dashboard as sagebold99@gmail.com):

1. Dashboard → **Apps** → register an app named `AI Academy`, with a daily limit (500 is a fair start) and the
   models `hub-fast`, `hub-json`, `hub-long`. Calls also count against the owner's own daily limit on **Users**
   (1,000 for sagebold99), so keep that above the app's.
2. On the app's card, **Make a key**. It shows once; copy it straight into GitHub, never into chat.
3. GitHub → this repo → Settings → Secrets and variables → Actions:

   | Kind | Name | New value |
   |---|---|---|
   | Secret | `CONTENT_LLM_API_KEY` | the dashboard key from step 2 |
   | Variable | `CONTENT_LLM_BASE_URL` | `https://llm-hub-dashboard.sagebold99.workers.dev/v1` |

   The app `AI Academy` (800 calls a day since 2026-12-27, 500 before; `hub-fast`, `hub-json`, `hub-long`, `hub-private`) was registered on
   2026-12-22, so step 1 is done: open its card and make the key.

   `CONTENT_LLM_MODE`, `CONTENT_LLM_MODEL` and `CONTENT_LLM_TIMEOUT_MS` stay as they are.
4. Set the variable `CONTENT_LLM_PRIVATE_GATEWAY` to `llm-hub-private`. Through the dashboard it means "this app
   may use `hub-private`". Since 2026-12-22 (6:50 PM IST) the dashboard has the private gateway's token
   (`HUB_PRIVATE_TOKEN`, the same account-wide AI Gateway token as `HUB_TOKEN`, on Rishi's "Reuse the token"), and
   the `AI Academy` app has `hub-private` among its models. Without the variable, tutor questions stay queued and
   the help desk agents don't use a model.
5. Run any AI workflow by hand (Actions → the workflow → Run workflow) and check that the call shows on the
   dashboard's **Activity**, filtered to AI Academy.

### Two keys: learners' words and content work

_Added 2026-12-24._ One key for everything means a leaked content key can reach the private route, and news jobs can
use up the day's calls learners need. So:

| Hub app | Models | Where its key goes |
|---|---|---|
| `AI Academy` | `hub-private` only | Vercel `TUTOR_HUB_KEY` (instant tutor, the clock's text agents); GitHub secret `LEARNER_LLM_API_KEY` (a second key of the same app, for the fallback jobs) |
| `AI Academy content` | `hub-fast`, `hub-json`, `hub-long` | GitHub secret `CONTENT_LLM_API_KEY` |

Order: make the content app and its key, set both GitHub secrets, run `content-ingest` and `ops-agents` once, and only
then remove the three shared models from `AI Academy`. While `LEARNER_LLM_API_KEY` is unset the jobs use
`CONTENT_LLM_API_KEY` as before.

To switch back, put the Cloudflare gateway token back in `CONTENT_LLM_API_KEY` and the gateway address back in
`CONTENT_LLM_BASE_URL`.

### Background jobs for news summaries

_Added 2026-12-24 (Rishi: "Move it to jobs")._ The hub dashboard can take a batch of calls as one background job
(LLM-hub `docs/jobs.md`). Through the dashboard (a `hubk_` key in `CONTENT_LLM_API_KEY`), the `summarise` step of
`content-ingest` now works like this (`services/content/src/jobs.ts`, `src/hub-jobs.ts`):

1. It reads its own finished jobs from earlier runs (job name `news-summaries`), checks each answer with the same
   schema as a direct call, saves it (or records the error, which counts as one of a story's 3 tries), and deletes
   the job, so the hub keeps no answers.
2. Stories still waiting in an unfinished job are left alone. The next stories (up to `CONTENT_SUMMARY_BATCH`) go to
   the hub as one new job, with each story's id as the call's `ref`.
3. The run waits up to `CONTENT_JOB_WAIT_MS` (3 minutes) for that job and saves it if it finished. If the hub is slow
   or rate limited, the run ends and the next one (4 hours later) saves the answers.

The hub runs jobs with at most 70% of a day's calls, so the instant tutor and help desk always have the rest. Jobs
can't use `hub-private` (the hub keeps each request until it runs), so learners' words never go through them: the
tutor, help desk and quality checks keep calling the hub directly. Without a dashboard key (Ollama, a single free
API, or the gateway's own address), or with the repo variable `CONTENT_LLM_JOBS` set to `off`, summaries are one
direct call per story as before. If the dashboard has no jobs yet (HTTP 404), the run calls it directly.

Lesson drafts (`course-draft`, job name `course-drafts`) work the same way since 2026-12-25. Brand drafts, video
scripts and agent tasks (such as exam question pools) still call the hub directly.

### Capacity check before each run

_Added 2026-12-25._ The hub answers `GET /v1/capacity` (same base URL, the app key as `Authorization: Bearer hubk_...`)
with the app's calls used and left today, what background work may still use, each provider's room on its free tier
(and which run on a credit), each route's recent failures and the hub's warnings (LLM-hub `docs/dashboard.md`,
"Capacity for agents"). The content worker asks once per run (`services/content/src/hub-capacity.ts`, 10 second
timeout), sizes bulk work to `min(background.left, app calls left − live reserve)` and its team's share, holds
non-urgent drafting while its route is failing or its free providers are nearly used, and keeps a snapshot (no key,
no email) for the morning report and Admin > Agent team. Live work (tutor, help desk, their checks) is never sized
or held. Older hubs answer 404 and nothing changes. Details: [automation/agents-24x7.md](automation/agents-24x7.md),
"Capacity check".

### The day's budget per team

_Added 2026-12-25._ The worker splits 500 of the app's 800 calls a day between teams (live work 150 and never stopped,
marketing and news 180, learning content 140, everything else 30), counts each call it makes or hands to a job, and
sizes its batches by what the team has left until 00:00 UTC. `CONTENT_SUMMARY_BATCH` now defaults to 25. The
superadmin changes the shares on Admin > Agent team. Details: [automation/llm-budget.md](automation/llm-budget.md).

## Earlier design: LiteLLM on Cloud Run (parked)

The LLM hub is one shared service (a LiteLLM proxy on Cloud Run in Mumbai) that all of Rishi's apps call with the
OpenAI API and their own key. It is private (Rishi, 2026-12-20: admin only): Cloud Run lets in only callers signed in
to Google as an allowed identity, and the hub then checks the app's key. It spreads calls across free tiers (Groq, Cerebras, Gemini, OpenRouter), moves to
another provider when one hits a limit, and keeps each app inside its models, rate and $0 budget. For the academy it
replaces picking one free API or running Ollama on every runner.

## What changes in this repo

- `services/content/src/llm.ts`: when the model is a hub name (`hub-…`), each call is tagged with its job
  (`summarise`, `brand-draft`, `video-render`, `course-draft`, `tutor-answer`) so the hub's weekly usage report shows
  cost and volume per job. Course drafts use `hub-long` (long-context model) when the model is `hub-json`.
  Nothing changes for Ollama or a single free API: no tags are sent to them.
- The four AI workflows (`content-ingest`, `content-brand`, `content-video`, `ops-learning`) take an optional
  `CONTENT_LLM_TIMEOUT_MS` variable, so the first call after the hub has been idle (tens of seconds while Cloud Run
  starts it) doesn't time out.
- Google sign-in for the private hub, with no key file: when the variable `CONTENT_LLM_HUB_SA` is set, each of those
  workflows signs in to Google (Workload Identity Federation, this repo's `main` branch only) as the academy's hub
  identity, and the worker sends a Google ID token with every model call (`X-Serverless-Authorization`; the hub key
  stays in `Authorization`). The workflows gain `id-token: write` for that sign-in. GitHub's own Google ID tokens last
  10 minutes, so the worker mints its own from an hour-long access token as it runs (`googleIdTokens` in `llm.ts`).

## Switching the academy to the hub (after the hub is deployed)

GitHub → this repo → Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Variable | `CONTENT_LLM_MODE` | `api` |
| Variable | `CONTENT_LLM_BASE_URL` | the hub's address + `/v1` |
| Variable | `CONTENT_LLM_MODEL` | `hub-json` |
| Variable | `CONTENT_LLM_TIMEOUT_MS` | `180000` |
| Variable | `CONTENT_LLM_HUB_SA` | `hubc-academy-content@ai-acedemy.iam.gserviceaccount.com` (made by the hub's setup script) |
| Secret | `CONTENT_LLM_API_KEY` | the `academy-content` hub key (Cloud Shell: `gcloud secrets versions access latest --secret llm-hub-key-academy-content`) |

`GCP_WIF_PROVIDER` must already be set (it is the same one the Cloud Run deploy uses, docs/cloud-run.md).

To switch back, set `CONTENT_LLM_MODE` to `ollama` (or the earlier API settings) and clear `CONTENT_LLM_HUB_SA`:
nothing else depends on the hub.

## Privacy

News items, posts, course drafts and learners' tutor questions go to free tiers through `hub-json`, `hub-long`
and `hub-fast`. The hub doesn't store prompts or answers. Gemini's free tier may use inputs for training outside the
EU, UK and EEA; learner questions are short and contain no account details, but if that should change, give the
academy key `hub-private` (Groq and Cerebras only) for the tutor instead.
