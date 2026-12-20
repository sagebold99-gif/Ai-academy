# Content engine, stage C1: news in

Track C turns AI news into YouTube Shorts and Instagram Reels. Stage C1 is the first step: it collects AI news,
groups the same story from different outlets, ranks it and writes a short summary and a video script with a
**local Llama model or a free API** (Rishi, 2026-12-18: no paid key). No video is made and nothing is posted yet.

Full plan: `docs/content-engine/instagram-reels-plan.md` (PR #4 until merged). Keep that plan's progress log and
`docs/ROADMAP.md` (track C) up to date in every track C pull request.

## What is built

| Part | Where | What it does |
|---|---|---|
| Database | `supabase/migrations/20261218090000_content_c1_news.sql` | `content` schema (sources, stories, news_items, events, settings), the `content_service` role, worker functions and admin functions. Not exposed through the API. |
| Tests | `supabase/tests/40_content_test.sql` | 42 checks: grouping, ranking, daily budget, who can call what, audit rows. `run.sh` now runs every `NN_*_test.sql`. |
| Worker | `services/content` | `node dist/index.js ingest|summarise|all`. Reads RSS, Atom and the Hacker News API with no extra libraries, then asks the AI model for a summary, a 90 to 130 word script and a relevance score. |
| Schedule | `.github/workflows/content-ingest.yml` | Runs the worker every 4 hours and on demand. Does nothing until the database secret is set. |
| Admin pages | `/admin/content`, `/admin/content/sources` | Stories by status (Picked, Candidates, Dropped) with Pick, Drop and Restore; add a story by pasting links; add, edit or switch off news sources. "Content" in the admin menu. |

### How a story moves

1. **Collect:** each enabled source is read; every article is stored once (by its cleaned-up link).
2. **Group:** an article whose title is close to one seen within 3 days (`pg_trgm` similarity, admin setting
   `cluster_similarity`, default 0.45) joins that story instead of making a new one. A dropped story stays dropped.
3. **Rank:** score = sum of the weights of the sources that carried it + 2 × the model's relevance, halved for every
   24 hours since it first appeared.
4. **Summarise:** stories you picked or added by hand go first. Then the best candidates of the last 36 hours, up to
   `stories_per_day` (default 3) per 24 hours, so a free tier's limits and a CI runner's time are respected.
5. **Pick:** relevance of `min_relevance` (default 5) or more picks the story automatically. You can pick or drop
   any story on `/admin/content`. Picked stories feed stage C2 (video).

Up to 3 failed summary attempts are allowed per story; the last error shows on the story. A feed that fails shows
its error on the sources page and the other feeds carry on.

### Starter sources

OpenAI News, Google DeepMind, Google AI blog, Microsoft Research, NVIDIA blog, Hugging Face blog and the Hacker News
front page (AI titles only) are on; arXiv cs.AI is off (very high volume). These feed links were taken from the
publishers' sites but could not all be opened from the build environment, so check the sources page after the first
run and fix or switch off any that show an error. Add Indian outlets there too if you want them.

### Safety and privacy

- Feeds and model replies are untrusted: the model is told to ignore instructions inside articles, replies must be
  JSON that passes checks, and links on the admin page open as plain external links.
- We store links, titles and each feed's own short excerpt, and the summaries are written in our own words.
- The worker logs counts and short error messages only. This repo is public, so its Actions logs are public too.
- The news sites see a generic client name (`AI-Academy-NewsBot`), nothing about you.

## What Rishi sets up (once)

1. **Review and merge** this stage's pull request, then apply the new migration to `ai-academy-dev` the same way the
   earlier ones were applied (`supabase db push`, as the deploy workflow does, or paste it into the SQL editor).
2. **A database login for the worker** (Supabase SQL editor of `ai-academy-dev`, after the migration ran). Generate
   a long random password yourself:
   ```sql
   create role content_app login password '<generate>' in role content_service;
   ```
3. **GitHub secret** (repo Settings → Secrets and variables → Actions → Secrets):
   `CONTENT_DATABASE_URL` = `postgresql://content_app:<password>@db.<ref>.supabase.co:5432/postgres`.
   Use the connection string the Supabase dashboard shows for the session pooler if the direct host doesn't connect.
4. **Pick the AI model** (Actions → Variables):

   | Option | Set | Cost and notes |
   |---|---|---|
   | Local Llama on the GitHub runner | `CONTENT_LLM_MODE` = `ollama`, `CONTENT_LLM_MODEL` = `llama3.2:3b` | Free, no account. The runner downloads the official Ollama image and the model (about 2 GB) each run; slow on CPU (about 1 to 3 minutes per story), so keep `stories_per_day` low. |
   | Free API tier | `CONTENT_LLM_MODE` = `api`, `CONTENT_LLM_BASE_URL` = the provider's OpenAI-compatible base URL, `CONTENT_LLM_MODEL` = a free model it lists; secret `CONTENT_LLM_API_KEY` | Free within the provider's limits; better quality and much faster. Needs a sign-up with the provider (yours to do). |
   | LLM hub (recommended once deployed) | `CONTENT_LLM_MODE` = `api`, `CONTENT_LLM_BASE_URL` = the hub's address + `/v1`, `CONTENT_LLM_MODEL` = `hub-json`, `CONTENT_LLM_TIMEOUT_MS` = `180000`, `CONTENT_LLM_HUB_SA` = the academy's hub identity; secret `CONTENT_LLM_API_KEY` = the academy's hub key | Free; pools several free tiers with failover and tags each call with its job for the usage report. See [../llm-hub.md](../llm-hub.md). |
   | None yet | nothing | News is still collected and ranked; summaries wait. |

5. Run the workflow once by hand (Actions → content-ingest → Run workflow) and open `/admin/content`.

To run it on your own computer instead, copy `services/content/.env.example` to `.env`, start Ollama locally, then
`pnpm --filter @academy/content build && node services/content/dist/index.js all`.

## Not in C1

Video rendering, approval and posting (C2, C3); the "Connect" steps for Instagram and YouTube tokens; a story
endpoint for the old Shorts tool (it can be added when Rishi decides whether that tool stays).
