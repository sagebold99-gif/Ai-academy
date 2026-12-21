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
section 4); without it every AI workflow skips, hub or not.

Privacy: set the variable `CONTENT_LLM_PRIVATE_GATEWAY` to `llm-hub-private`. Then learners' tutor questions and
everything in the agent team's help-ticket chain (docs/automation/v2-runtime.md) go only through that gateway (no
Gemini, no request log, no cache): the worker swaps the gateway name in the address. Without it, tutor questions go
through `llm-hub`, which includes Gemini's free tier (it may use inputs for training outside the EU, UK and EEA), and
the help desk agents don't use a model at all. The agent team's other calls use a fixed seed, temperature 0 and the
gateway's answer cache.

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
