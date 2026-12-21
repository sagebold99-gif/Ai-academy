# AI models through the LLM hub

_Added 2026-12-20. The hub's own code, setup and runbook live in the repo `rushipanchal2/LLM-hub` (public today; moving it to `sagebold99-gif` and making it private is in [accounts.md](accounts.md))._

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

## On Cloudflare's AI Gateway (the hub today, 2026-12-22)

The hub now runs on Cloudflare's free AI Gateway (gateways `llm-hub` and `llm-hub-private`). The worker speaks that
form when `CONTENT_LLM_GATEWAY` is set: it calls the route as `dynamic/hub-json`, sends the Cloudflare token, the
gateway name and the job tag as headers, asks Cloudflare not to keep prompt text, and uses the answer cache only where
a call asks for it. Learners' and help-ticket text goes only to `llm-hub-private` (`CONTENT_LLM_PRIVATE_GATEWAY`).
The settings are in [automation/v2-runtime.md](automation/v2-runtime.md) section 5; no Google sign-in is needed, so
leave `CONTENT_LLM_HUB_SA` empty.

## Switching the academy to the self-hosted hub (Cloud Run, later)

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
