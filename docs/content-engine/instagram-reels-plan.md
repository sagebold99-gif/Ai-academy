# Content engine: AI news to YouTube Shorts and Instagram Reels (implementation plan)

- Status: **C1 (news in) and CB (branding agents) merged to main** (PR #6, 2026-12-19); they stay off until the owner
  setup steps are done. **C2 (videos and Instagram Reels) and C3 (YouTube Shorts) merged to main** in PR #27 on
  2026-12-20 (details in [c2-video.md](c2-video.md) and [c3-youtube.md](c3-youtube.md)); they stay off until the
  owner setup steps are done. **C4 (insights, trial Reels and the AI news page) merged** in PR #33
  on 2026-12-20 (details in [c4-insights.md](c4-insights.md)). All planned track C stages are on main; next is the
  owner setup in each stage's guide. No accounts or apps are created and nothing is posted. 4 decisions still open (see [section 12](#12-decisions-waiting-for-rishi)).
- Progress log (newest first):
  - 2026-12-22: Rishi said "Start R2". Built: tables for papers, topics and settings, a daily `research-find` job
    (05:50 IST) that plans the best new paper per topic in turn and queues it as a research story + video, the render
    job animating research stories from their stored plan, and Admin > Content > Research. Off until switched on.
    Details: `docs/content-engine/research-shorts-plan.md` section 11.
  - 2026-12-22: Rishi merged PR #65 (Research Shorts R0) and chose the Instagram account armadillo.14245158 for both
    the AI news Reels and the research Reels. Next: Rishi's Instagram setup (research-shorts-plan.md section 6).
  - 2026-12-22: Rishi asked for research paper summaries as animated videos by topic, posted first on the Instagram
    account armadillo.14245158 (YouTube later), and for samples to test. Built in R0: topics, arXiv and Hugging Face
    paper finder, plan with a number fact check, animated scene renderer, `research-render` and `research-sample` jobs
    and the `research-sample` workflow. Nothing posts. Plan and phases: `docs/content-engine/research-shorts-plan.md`.
  - 2026-12-20: Rishi merged PR #33 (C4). Track C's planned stages (C1 to C4 and CB) are all on main and off until
    the owner setup steps in c1-news-in.md, branding-agents.md, c2-video.md, c3-youtube.md and c4-insights.md.
  - 2026-12-20: Rishi said start C4. Built: a daily read of views, reach, likes, comments, saves and shares from
    Instagram and YouTube for videos posted in the last 30 days, totals and average views by posting hour on the Videos
    page, and a public AI news page (`/news`, off until switched on) with each posted story, its sources, video links
    and a link to the courses, plus a trial Reels setting (shown to non-followers first). Details:
    `docs/content-engine/c4-insights.md`.
  - 2026-12-20: Rishi merged PR #27 (C2 and C3) to main. Next: owner setup (C2 and C3 guides), then C4 (insights and
    an AI news page) on Rishi's go.
  - 2026-12-20: Rishi said start YouTube Shorts (C3). Built: resumable YouTube uploads of the same video after the same
    approval, its own title and description (clickable source links, academy link with tracking tags, AI voice note),
    settings for privacy, category and the altered or synthetic content label, retry and guards so nothing posts
    twice, and the YouTube parts of the Videos page. Section 5's open point is answered: unverified API projects are
    not limited to private uploads (checked 2026-12-20). Details: `docs/content-engine/c3-youtube.md`.
  - 2026-12-20: Rishi said start C2. Built: Kokoro voice, faster-whisper word captions, five branded 9:16 cards,
    one FFmpeg encode inside the Reels spec, automatic quality check, review page with preview and caption editing,
    Instagram Reels publishing after approval, file clean-up, and a sample video in CI. Remotion is not used (SVG cards
    and FFmpeg, so decision 5 needs no answer). English only for now. Details: `docs/content-engine/c2-video.md`.
  - 2026-12-19: PR #6 merged to main with C1 and CB. Next: owner setup (migrations, `content_app` login,
    `CONTENT_DATABASE_URL` secret, choice of local Llama or a free API), then C2 (vertical video) on Rishi's go.
  - 2026-12-19: Rishi merged PR #16 (CB) into PR #6's branch, so C1 and CB now merge together in PR #6. Main's
    Phase 2 to 7 work was merged into it and the conflicts fixed (admin menu, database types); all checks pass.
  - 2026-12-19: Stage **CB** (branding agents for LinkedIn and Instagram) in review in PR #16, stacked on C1. It
    adds LinkedIn to track C, which section 1 had left out; Instagram image posts use the same API setup as C2.
    Details: `docs/content-engine/branding-agents.md`.
  - 2026-12-18: C1 ready for review in PR #6: news collection, grouping, ranking, summaries with a local Llama or
    free API, `/admin/content` pages, schedule every 4 hours. Owner setup steps in `docs/content-engine/c1-news-in.md`.
  - 2026-12-18: Rishi chose a **local Llama model or a free API** for summaries (no paid key). C1 started on its own
    branch: `content` schema, news collector and summariser worker, `/admin/content` pages.
  - 2026-12-18: Rishi said start stage C1.
  - 2026-12-18: Scope widened to the whole chain in this repo.
  - 2026-12-18: Plan first written (Instagram Reels only).
- Scope changed 2026-12-18: Rishi chose to build the **whole chain in this repo** (news extraction, script, video,
  YouTube Shorts and Instagram Reels), working alongside the Phase 2 to 6 build.
- Owner: Rishi. Keep this file and its progress log in step with [ROADMAP.md](../ROADMAP.md) (track **C**) in every
  track C pull request (Rishi, 2026-12-18: "keep it updated always").
- Platform facts were checked on Meta's and Google's developer docs on 2026-12-18 (links in
  [section 14](#14-sources)). Both change limits often, so re-check them at each stage.

## 1. Goal

Rishi already turns AI-world news into YouTube Shorts with a tool that lives outside this repo. The content engine
brings that work into the academy platform and adds Instagram Reels:

```
news sources -> news items -> stories (picked + summarised) -> script -> one 9:16 video
             -> human review in /admin/content -> YouTube Short + Instagram Reel
```

Success for v1:
- New AI news is collected, de-duplicated and ranked every day without manual work.
- Each picked story becomes one 9:16 video that serves both platforms (with a per-platform caption and end card).
- Rishi approves, edits or rejects every video in the academy admin console before it goes out.
- Approved videos post themselves at a chosen time on YouTube and Instagram; failures are visible and retried.
- Runs on free tiers under the one Boldsage (sagebold99) owner account, the AI model included (local Llama or a
  free API, Rishi 2026-12-18).

Non-goals for v1: other networks (LinkedIn, X, Facebook), paid ads, DMs or comment automation, posting with no human
approval.

## 2. News extraction (new, in this repo)

The existing news-to-Shorts tool was **not found** in either GitHub repo, Claude Code sessions or Drive (searched
2026-12-18), so the engine collects news itself. The old tool can still feed it through the story contract below
until the in-repo version is trusted, then retire.

### 2.1 Sources

| Kind | Examples | How |
|---|---|---|
| Official lab and company blogs | OpenAI, Anthropic, Google DeepMind, Meta AI, Microsoft, NVIDIA, Hugging Face | RSS/Atom feeds |
| Research | arXiv cs.AI, cs.CL, cs.LG new listings | arXiv RSS/API, top papers only |
| Community signal | Hacker News front page, filtered to AI | Official HN API (free, no key) |
| Indian angle (optional) | Indian tech news sites with RSS | RSS |

The source list lives in `content.sources` (admin-editable: URL, kind, weight, enabled), not in code. Only feeds and
official APIs are used; no scraping of sites that forbid it.

### 2.2 Pipeline

1. **Fetch** (`ingest` job, every few hours): read each enabled source, store new entries in `content.news_items`
   (url, canonical url, title, source, published_at, short excerpt as given by the feed).
2. **De-duplicate:** canonical URL unique key, then title similarity (`pg_trgm`) to group the same story from
   several outlets into one cluster.
3. **Rank:** score = source weight + recency + cluster size + an LLM relevance score ("would an Indian learner of AI
   care about this?"). Top N per day become **stories**.
4. **Summarise:** an LLM writes the `summary` (2 to 4 sentences, in our own words) and `script` from the cluster's
   items. The prompt forbids facts that aren't in the sources and asks it to quote numbers exactly; every story keeps
   its `source_urls`.
5. The story lands in `/admin/content` as **picked**. Rishi can also add a story by pasting links.

**AI model (Rishi, 2026-12-18: local Llama or free API keys, no paid key).** The worker talks to any
OpenAI-compatible chat endpoint, set by three variables:

| Variable | Local Llama (Ollama) | Free API (for example Groq or Google Gemini free tier) |
|---|---|---|
| `CONTENT_LLM_BASE_URL` | `http://localhost:11434/v1` | the provider's OpenAI-compatible base URL |
| `CONTENT_LLM_MODEL` | for example `llama3.2:3b` (small enough for a CI runner) | a free model the provider lists |
| `CONTENT_LLM_API_KEY` | not needed | the free key, as a masked CI secret only |

- With no model set, news is still collected, grouped and ranked by source weight and recency; summaries wait.
- Daily budget (default 3 stories, admin setting) keeps a free tier's rate limits and a CI runner's time in bounds.
- The model's answer must be JSON with `summary`, `script` and `relevance` (0 to 10); anything else is retried up to
  3 times, then the story shows the error in `/admin/content`. A relevance of 5 or more picks the story.

**Copyright:** we store links, titles and the feed's own excerpt only, and write summaries in our own words. Videos
never show article text, photos or logos as the main visual.

### 2.3 Story contract

Every story, whether made in-repo or sent by the old tool, has this shape (Zod schema in
`packages/shared/src/content.ts`):

| Field | Type | Notes |
|---|---|---|
| `external_id` | string | Source's own id (cluster id in-repo). Idempotency key: the same id never makes two videos. |
| `title` | string | Headline. |
| `summary` | string | 2 to 4 sentences of the news. |
| `script` | string | Voiceover script. |
| `source_urls` | string[] | Original articles, shown to the reviewer and named in captions. |
| `language` | `en` \| `hi` \| `hinglish` | Drives voice and caption style. |
| `video_url` | string? | Only when the old tool sends a finished, unbranded MP4. |
| `published_at` | timestamp | When the news happened. |

The old tool, if it can make an HTTP call, posts stories to `POST /api/content/stories`, HMAC-signed with the existing
`packages/shared` service signing.

## 3. Making the video

One render per story produces a 9:16 MP4 that fits **both** platforms' specs; only the caption, title and end card
differ. Two ways to get it:

| | **A. Reuse a finished video** | **B. Native render (default)** |
|---|---|---|
| What | Take an MP4 the old tool already made, re-encode to spec, add an Instagram caption and cover. | Render from the script: voiceover, word-by-word captions, branded visuals, cover. |
| When | Only while the old tool still runs, and only if its files carry no burned-in YouTube branding. | From stage C2 on. |

### 3.1 Native render pipeline (B)

All steps run in a container on a scheduled worker (see [section 7](#7-where-it-runs)); every tool is free.

1. **Script.** From the story: 90 to 130 words (about 30 to 45 seconds), hook in the first 2 seconds, 3 facts, one
   line on why it matters for learners, CTA to the academy.
2. **Voice.** [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0 weights, runs on CPU). Check its
   voice list for Hindi before choosing a Hindi or Hinglish voice. Paid upgrade if wanted later: ElevenLabs. Avoid
   unofficial TTS endpoints (for example scraped Edge voices), which can break or breach terms.
3. **Word timings.** [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (MIT) on the voiceover gives word
   timestamps for animated captions.
4. **Visuals.** Branded template: headline card, 3 fact cards, logo, progress bar, CTA end card, kept inside both
   apps' safe zones (no text in the bottom ~20% or right edge where the buttons sit).
   - Renderer: [Remotion](https://www.remotion.dev) (React/TypeScript, same stack as the web app). Its free license
     covers individuals and companies of **up to 3 people**; above that it needs a company license
     ($25 per creator per month, or $0.01 per render with a $100 monthly minimum for automated rendering). If Boldsage
     is larger, use the fallback.
   - Fallback renderer: FFmpeg + Pillow slides with ASS subtitles. Plainer but no license question.
   - B-roll (optional): [Pexels API](https://www.pexels.com/api/) videos, free (200 requests an hour, 20,000 a month);
     credit Pexels in the caption. **Do not** use article photos, company logos as the main visual, or news footage.
   - Music (optional): only tracks we own or that are CC0. Neither API can attach the apps' own music libraries.
5. **Encode** once to a target inside both specs (Instagram's limits from the IG User Media reference; YouTube
   accepts this file as is):

   | Item | Instagram limit | Our target |
   |---|---|---|
   | Container | MP4/MOV, moov atom at the front, no edit lists | MP4, `-movflags +faststart` |
   | Video | H.264 or HEVC, progressive, closed GOP, 4:2:0, 23 to 60 fps, max 1920 px wide, VBR up to 25 Mbps | H.264 High, 1080x1920, 30 fps, CRF about 23 |
   | Audio | AAC, up to 48 kHz, mono or stereo, 128 kbps | AAC 128 kbps, 48 kHz, stereo |
   | Aspect | 0.01:1 to 10:1, 9:16 recommended | 9:16 |
   | Duration | 3 s to 15 min | 20 to 59 s (a Short on every channel) |
   | File size | 300 MB | under 45 MB (Supabase free plan caps uploads at 50 MB per file) |
   | Cover | JPEG, sRGB, up to 8 MB, 9:16 recommended | JPEG 1080x1920 from the headline card |

6. **Captions and titles** (LLM-written, then checked by code):
   - Instagram: up to 2,200 characters, 30 hashtags, 20 @-mentions. Hook line, 2 to 3 short lines, "Sources:" with
     publication names, CTA "Learn this at AI Academy, link in bio", 3 to 5 hashtags.
   - YouTube: title (keep under 100 characters), description with source links (clickable on YouTube), CTA link to
     the academy with UTM tags, a few tags.
   - Both: a line saying the voice is AI-generated when it is.
7. **Quality gate** (automatic, before review): `ffprobe` checks the spec table; caption and title limits; duration;
   no empty audio; banned words list. A failure marks the video `failed` with the reason instead of sending it to
   review.

## 4. Posting to Instagram

### 4.1 Official API (recommended)

Use the **Instagram API with Instagram Login** (host `graph.instagram.com`):
- Needs an Instagram **professional** account (Business or Creator). **No Facebook Page needed** on this path.
- Permissions: `instagram_business_basic` and `instagram_business_content_publish`.
- **No App Review** for our case: Standard Access is enough when the app only serves an account you own or manage.
- Tokens: short-lived (1 hour) exchanged for a long-lived token valid **60 days**, refreshed with
  `GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token` once the token is at least
  24 hours old. A weekly job refreshes it and stores the new one.
- Publishing limit: **100 API-published posts per account in a rolling 24 hours**; check
  `GET /<IG_ID>/content_publishing_limit` before each publish.
- Not supported through the API: shopping tags, filters, Instagram's music library.

**Publish sequence** (one state change per worker run, so no step waits long):

```
1. GET  /<IG_ID>/content_publishing_limit                      -> defer if quota is used up
2. POST /<IG_ID>/media  media_type=REELS, video_url=<signed URL>, caption, cover_url   -> container id (saved)
3. GET  /<container_id>?fields=status_code   (each run: IN_PROGRESS -> wait, FINISHED -> go on, ERROR -> fail)
4. POST /<IG_ID>/media_publish  creation_id=<container_id>      -> media id (saved)
5. GET  /<media_id>?fields=permalink,media_product_type         -> permalink saved, REELS confirmed
```

- The video must be on a **public URL when Instagram fetches it**: a Supabase Storage signed URL valid for 24 hours.
- Containers **expire after 24 hours** if not published (`EXPIRED`): the worker makes a new one.
- Optional parameters to confirm when building: `share_to_feed`, `thumb_offset`, collaborators, and `trial_params`
  (trial Reels shown to non-followers first).

### 4.2 A scheduler instead (fallback)

Buffer's free plan (checked 2026-12-18) allows 3 channels, 10 scheduled posts per channel and 1,000 API requests per
channel a month. Workable as a stopgap if Meta app setup is blocked, but it adds a third-party account and hides error
codes. **Recommendation: official API.**

## 5. Posting to YouTube

Use the **YouTube Data API v3** `videos.insert` (resumable upload) from the same worker:
- OAuth scope `https://www.googleapis.com/auth/youtube.upload` on a Google Cloud project owned by sagebold99, signed
  in to the academy's YouTube channel once to get a **refresh token** (stored in Supabase Vault).
- Quota (checked 2026-12-18): uploads use their **own bucket of 100 `videos.insert` calls a day** per project; most
  other calls share **10,000 units a day**; `thumbnails.set` costs 50 units. Quotas reset at midnight Pacific time.
  Our 1 to 3 videos a day is far below this.
- **OAuth app status matters:** while the consent screen is in **Testing**, Google says a test user's authorisation
  expires **7 days** after consent, so the refresh token stops working weekly. For an unattended uploader the app
  must be moved to **In production**. `youtube.upload` is a sensitive scope, so Google may ask for verification
  before production; check this during C0 setup.
- Google's current `videos` reference says uploads from unverified API projects are **not** restricted to private
  viewing. Re-checked 2026-12-20 for C3: still true.
- Fields to set: `snippet.title`, `snippet.description`, `snippet.tags`, `snippet.categoryId`,
  `status.selfDeclaredMadeForKids=false`, and `status.containsSyntheticMedia` when the video contains realistic
  altered or synthetic content (YouTube's rule; decide per template, an AI voice reading news over cards is likely
  not "realistic" but check the current policy).
- **Timing (as built in C3):** the upload starts at the video's posting time, in the same 15-minute run as Instagram,
  with the privacy chosen in the settings. Uploading only at that time means moving a video back to review before its
  time leaves nothing on YouTube. See [c3-youtube.md](c3-youtube.md).
- A vertical video of 59 seconds or less is shown as a Short; no `#Shorts` tag is required.

## 6. Data model (new `content` schema)

Following [ADR 0001](../adr/0001-microservices.md): own schema, own role `content_service` (NOLOGIN, a LOGIN user granted
it out of band), RLS so only admins read it from the web app.

```sql
create schema content;
create type content.post_status as enum (
  'queued', 'rendering', 'review', 'approved', 'uploading', 'processing', 'published',
  'rejected', 'failed', 'expired');

content.sources     (id, url unique, kind 'rss'|'arxiv'|'hn', weight, enabled, last_fetched_at)
content.news_items  (id, source_id fk, url, canonical_url unique, title, excerpt, published_at, cluster_id, score)
content.stories     (id uuid pk, external_id text unique, title, summary, script, source_urls text[], language,
                     status 'picked'|'scripted'|'dropped', created_at)
content.videos      (id uuid pk, story_id fk unique, variant 'reused'|'native', status post_status,
                     video_path, cover_path, duration_s, attempts, last_error, created_at, updated_at)
content.posts       (id uuid pk, video_id fk, platform 'youtube'|'instagram', status post_status,
                     caption, title, hashtags text[], scheduled_for, approved_by, approved_at,
                     external_container_id, external_id, permalink, attempts, last_error,
                     unique (video_id, platform))
content.events      (id bigserial, subject_type, subject_id, at, kind, detail jsonb)   -- append-only
content.settings    (one row: ig_user_id, yt_channel_id, posting_slots, daily_cap, auto_render, llm_model)
```

- Tokens (Instagram long-lived token, YouTube refresh token, free AI API key if one is used): **Supabase Vault** or
  masked CI secrets.
  Never in a table, log or the repo.
- Storage: private bucket `content` (`videos/<id>/video.mp4`, `cover.jpg`). Files are deleted 7 days after both
  posts are published, to stay inside the free 1 GB.
- Admin actions go through `SECURITY DEFINER` RPCs (`content.approve_video`, `content.reject_video`,
  `content.update_post`) that re-check `has_role('admin')` and write `audit_log`, the same pattern as Phase 1.

## 7. Where it runs

| Piece | Runs on | Why |
|---|---|---|
| Story intake endpoint, `/admin/content` screens | `apps/web` on Vercel (already deployed) | Light requests only. |
| `services/content` worker (Python 3.12 + FFmpeg + Node for Remotion), jobs `ingest`, `rank`, `script`, `render`, `publish`, `refresh-tokens` | GitHub Actions, scheduled | Rendering needs CPU minutes and FFmpeg; Vercel Hobby functions stop at 300 seconds and Hobby cron runs once a day. Standard runners are free in public repos. |
| Later (production) | The MilesWeb server with Docker Compose, next to the other services | Same container image; Actions schedules become a cron in the container. |

Workflows:
- `content-ingest.yml`: every 4 hours; fetch, de-duplicate, rank, pick and script stories.
- `content-render.yml`: after ingest and on `repository_dispatch`; renders scripted stories.
- `content-publish.yml`: every 15 minutes; moves approved posts through each platform's sequence.
- `content-tokens.yml`: weekly Instagram token refresh and a YouTube token check, alert on failure.

**Public repo caution:** `sagebold99-gif/Ai-academy` is public, so Actions logs are public. Workers log ids and
statuses only, never tokens, signed URLs or draft captions. If Rishi wants drafts and logs private, the worker can
live in a private repo under sagebold99 (GitHub Free includes $12 a month of private-repo Actions compute).

## 8. Approval and scheduling

1. New video lands in `review`. Admin gets an email through the existing notifications outbox
   ("2 videos ready to review").
2. `/admin/content`: today's picked stories with sources; videos by status with preview (signed URL); per-platform
   caption/title editors with live limit counters; platform toggles (YouTube, Instagram); posting time;
   **Approve**, **Reject**, **Re-render**.
3. One approval schedules both platforms (default: the next free slot, for example 9:00 and 19:00 IST, at most
   `daily_cap` a day).
4. The publish worker posts at or after `scheduled_for`; each post shows its link once live.
5. Later option: auto-approve videos that pass every check, still with a daily summary. Not in v1, because news facts
   can be wrong.

## 9. Failure handling

| Failure | What happens |
|---|---|
| A source feed is down | Skip it this run, mark `last_fetched_at` unchanged; alert after 3 failed days. |
| Render fails | `failed` with the step and error; **Re-render** button; 2 automatic retries. |
| Instagram container `ERROR` | Read the error, mark the Instagram post `failed`, email admin. No blind retry. |
| Instagram container `EXPIRED` | Make a new container on the next run. |
| YouTube upload interrupted | Resume the resumable upload session; restart if the session has expired. |
| YouTube quota reached | Defer to the next day; Instagram is unaffected. |
| A publish call times out | Before retrying, list the channel's or account's latest uploads to check whether it went out, so nothing posts twice. |
| Token invalid or expired | Stop that platform, email admin with re-connect steps; the other platform carries on. |
| Same story sent twice | `external_id` unique key; the second call returns the existing story. |

Every step writes `content.events`, so the admin page shows each story's full history.

## 10. Stages and where they sit in the roadmap

This is a **side track (C)** next to P1 to P7, not a platform phase. It uses its own schema, service folder and one
admin page, so it doesn't block the Phase 2 to 6 build. See [section 11](#11-working-alongside-the-phase-2-to-6-build).

| Stage | Scope | Needs first |
|---|---|---|
| **C0** Setup | Rishi: Instagram professional account, Meta app, Google Cloud project with YouTube Data API, and a free AI API key only if not running Llama locally (section 13). Claude: none beyond this plan. | Rishi's decisions |
| **C1** News in (**in progress**) | `content` schema and RLS, sources, ingest/de-duplicate/rank/summarise/script jobs, `/admin/content` story list with sources. No video yet: Rishi can check story quality for a week. | A database login for the worker and a local Llama or free API key (section 13) |
| **C2** Video + Instagram | Native render, quality gate, review and approval, Instagram publish, token refresh. | C1, Instagram setup |
| **C3** YouTube | YouTube upload from the same video, scheduled publishing. The old Shorts tool can then retire. | C2, Google setup |
| **C4** Grow | Insights (views, reach, saves) on the admin page, trial Reels, posting-time tuning, an "AI news" page on the academy site fed by the same stories (SEO, link-in-bio landing page with UTM tracking to courses). | C3 |
| **C5** Production | Move the worker to the MilesWeb server with the other services; alerts; storage cleanup; runbook. | P7 hosting |

Each stage follows the same loop as the platform phases: Rishi approves the stage, a task thread builds it on a branch
with docs and tests, a PR with CI, Rishi reviews and merges.

## 11. Working alongside the Phase 2 to 6 build

The platform phases are being built in parallel by another task, one PR per phase. Shared touch points and the rule
for each:

| Touch point | Rule |
|---|---|
| Migrations (`supabase/migrations`) | Content migrations go in their own files named `*_content_*.sql` and take a timestamp after the latest one on `main` when the PR is opened; rebase and renumber before review if `main` moved. Never edit another phase's migration. |
| Schemas | The `content` schema and `content_service` role belong to track C only. Track C reads `public.has_role()` and writes `public.audit_log` through the existing helpers. Its only additions to `public` are admin functions named `public.content_admin_*` (the app can only call functions in `public`); each re-checks the admin role. |
| Admin nav (`apps/web` admin shell) | Track C adds one entry, "Content", in a single line; whichever PR lands second rebases. |
| `packages/shared` | Track C adds `src/content.ts` and one export line in the index; no changes to existing contracts. |
| CI and env vars | New workflows are prefixed `content-`; new env vars are prefixed `CONTENT_`, `IG_`, `YT_` and listed in `.env.example`. |
| Docs | Track C updates this file and its rows in [ROADMAP.md](../ROADMAP.md); the architecture doc gets a "content" box when C1 lands. |
| Order | Phase PRs go first when both are ready; track C rebases onto them. |

## 12. Decisions waiting for Rishi

1. **Old Shorts tool:** retire it once C3 runs, or keep it feeding stories (or finished videos) into the engine?
2. ~~**LLM for ranking, summaries and scripts:** paid API or free tier?~~ **Answered 2026-12-18:** a local Llama
   model or a free API key, no paid key (section 2.2).
3. **Worker in this public repo or a private one?** Public: free, one source of truth, public logs (kept clean).
   Private: private logs and drafts, uses the free $12 monthly Actions credit.
4. **Language, voice and cadence:** English, Hindi or Hinglish; how many videos a day and when (suggestion: up to 2,
   9:00 and 19:00 IST).
5. ~~**Remotion:** is Boldsage 3 people or fewer (free license)? If not, the FFmpeg template.~~ **Not needed for C2
   (2026-12-20):** the cards are SVG drawn with sharp and encoded with FFmpeg, so no license question. Revisit only
   if animated templates are wanted later.

## 13. What Rishi sets up (Claude doesn't create accounts or apps)

All on the sagebold99 email, to keep the one-account rule:
1. An Instagram **professional** account (Business or Creator) for the academy.
2. A Meta developer account and a **Business** type app with the Instagram product, set up with **Instagram business
   login**. Add the academy's Instagram account to the app. Standard Access is enough.
3. A YouTube channel for the academy (or the existing Shorts channel) and a Google Cloud project with **YouTube Data
   API v3** enabled, an OAuth client and consent screen, moved to **In production** (see section 5).
4. For the AI model: nothing if Llama runs locally (Ollama on the CI runner or a machine you own); otherwise a free
   API key from a provider you sign up with (for example Groq or Google AI Studio), stored as a masked CI secret.
5. A database login for the news worker, granted the `content_service` role (one SQL line, in the C1 docs).
6. Tokens and keys go in through the admin "Connect" steps built in C1 to C3 (into Supabase Vault), never in chat,
   email or the repo.

## 14. Costs and risks

**Costs for v1: none.** The AI model is a local Llama or a free tier (Rishi, 2026-12-18). GitHub Actions (public repo), Supabase free
(1 GB storage, 50 MB per file), RSS and arXiv feeds, the HN API, Kokoro, faster-whisper, FFmpeg, Pexels, the
Instagram and YouTube APIs and Remotion (if 3 people or fewer) are free. Optional paid items later: a better TTS
voice, a Remotion company license, more storage.

| Risk | Mitigation |
|---|---|
| Wrong or made-up facts | Summaries only from sources, sources shown in review, human approval on every video in v1. |
| Copyright or trademark claims | Links and own-words summaries only; own templates; Pexels B-roll with credit; no article photos, news footage or unlicensed music. |
| Platforms show recycled or watermarked clips less | One clean native render, no burned-in platform branding. |
| Instagram token expires after 60 days | Weekly refresh job and an alert on failure. |
| YouTube refresh token stops after 7 days | Move the Google OAuth app to production during C0. |
| APIs or limits change | One client module per platform, limits read from the APIs where possible, docs re-checked at each stage. |
| Public Actions logs leak something | Log ids and statuses only; tokens in the Vault and masked secrets. |
| Supabase free limits (storage, idle pausing) | Delete published files after 7 days; scheduled jobs keep the project active. |
| Clashes with the Phase 2 to 6 build | Rules in section 11. |
| Vercel Hobby is for non-commercial use | Already tracked: hosting moves before Razorpay goes live. The worker doesn't run on Vercel. |

## 15. Sources

- Meta, [Instagram Platform overview](https://developers.facebook.com/documentation/instagram-platform/overview) (login types, access levels, tokens)
- Meta, [Content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) (Reels flow, status codes, 100 posts per 24 hours, limitations)
- Meta, [IG User Media reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) (Reels specs, caption limits, trial Reels)
- Meta, [Refresh access token](https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token)
- Google, [YouTube Data API quota costs](https://developers.google.com/youtube/v3/determine_quota_cost) (upload bucket, 10,000 units, reset time)
- Google, [videos.insert reference](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert) (scopes, upload limits)
- Google, [videos resource](https://developers.google.cn/youtube/v3/docs/videos?hl=en) (privacy status, made-for-kids, synthetic media)
- Google, [Manage app audience](https://support.google.com/cloud/answer/15549945) (Testing status, 7-day authorisation expiry)
- Supabase, [Storage file limits](https://supabase.com/docs/guides/storage/uploads/file-limits)
- GitHub, [How use of GitHub Actions is measured](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- Vercel, [Hobby plan](https://vercel.com/docs/plans/hobby) and [cron job limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)
- Remotion, [License FAQ](https://www.remotion.dev/docs/license/faq)
- Hugging Face, [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)
- Pexels, [API documentation](https://www.pexels.com/api/documentation/)
- Buffer, [Free plan](https://buffer.com/pricing/free)
