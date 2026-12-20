# AI models through the LLM hub

_Added 2026-12-20. The hub's own code, setup and runbook live in the private repo `sagebold99-gif/llm-hub`._

The LLM hub is one shared service (a LiteLLM proxy on Cloud Run in Mumbai) that all of Rishi's apps call with the
OpenAI API and their own key. It spreads calls across free tiers (Groq, Cerebras, Gemini, OpenRouter), moves to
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

## Switching the academy to the hub (after the hub is deployed)

GitHub → this repo → Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Variable | `CONTENT_LLM_MODE` | `api` |
| Variable | `CONTENT_LLM_BASE_URL` | the hub's address + `/v1` |
| Variable | `CONTENT_LLM_MODEL` | `hub-json` |
| Variable | `CONTENT_LLM_TIMEOUT_MS` | `180000` |
| Secret | `CONTENT_LLM_API_KEY` | the `academy-content` hub key (Cloud Shell: `gcloud secrets versions access latest --secret llm-hub-key-academy-content`) |

To switch back, set `CONTENT_LLM_MODE` to `ollama` (or the earlier API settings): nothing else depends on the hub.

## Privacy

News items, posts, course drafts and learners' tutor questions go to free tiers through `hub-json`, `hub-long`
and `hub-fast`. The hub doesn't store prompts or answers. Gemini's free tier may use inputs for training outside the
EU, UK and EEA; learner questions are short and contain no account details, but if that should change, give the
academy key `hub-private` (Groq and Cerebras only) for the tutor instead.
