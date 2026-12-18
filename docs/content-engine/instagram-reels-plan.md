# Instagram Reels from the AI news feed: implementation plan

- Status: **proposed**, waiting for Rishi's decisions (see [section 11](#11-decisions-waiting-for-rishi)). Plan only; nothing is built, no accounts or apps are created and nothing is posted.
- Owner: Rishi. Written 2026-12-18. Keep this file in step with [ROADMAP.md](../ROADMAP.md) (track **C**).
- Instagram facts below were checked on Meta's developer docs on 2026-12-18 (links in [section 13](#13-sources)). Meta changes limits often, so re-check them when building.

## 1. Goal

Rishi already has a pipeline that extracts AI-world news and turns it into YouTube Shorts. This feature reuses that
output to make **Instagram Reels** and post them to the academy's Instagram account, with a human approval step,
built alongside the AI Academy platform without slowing the 7 platform phases.

Success for v1:
- Every news item the Shorts pipeline produces can become a Reel draft without manual editing.
- Rishi approves (or edits, or rejects) each Reel in the academy admin console before it goes out.
- Approved Reels post themselves at a chosen time, and failures are visible and retried.
- Runs on free tiers under the one Boldsage (sagebold99) owner account.

Non-goals for v1: other networks (LinkedIn, X, Facebook), paid ads, DMs or comment automation, auto-posting with no
human approval.

## 2. Where the existing Shorts pipeline fits

The news-to-Shorts pipeline was **not found** in `sagebold99-gif/Ai-academy`, `rushipanchal2/Ai-academy-`, Rishi's
other GitHub repos, Claude Code sessions or Drive (searched 2026-12-18). Rishi has been asked where it runs and what
it's built with. The plan does not depend on the answer: the content engine takes a **story** through one small
contract, and an adapter maps the pipeline's output onto it.

**Story contract** (Zod schema in `packages/shared/src/content.ts`):

| Field | Type | Notes |
|---|---|---|
| `external_id` | string | Pipeline's own id for the item. Idempotency key: the same id never makes two Reels. |
| `title` | string | Headline. |
| `summary` | string | 2 to 4 sentences of the news. |
| `script` | string | The voiceover script used for the Short, if any. |
| `source_urls` | string[] | Original articles. Shown in the caption and to the reviewer. |
| `language` | `en` \| `hi` \| `hinglish` | Drives voice and caption style. |
| `shorts_video_url` | string? | Finished Short (MP4), if the pipeline keeps the file. |
| `voiceover_url` | string? | Voiceover audio alone, if available. |
| `published_at` | timestamp | When the news happened or the Short went out. |

**Adapters** (pick one when we know the pipeline):

| Pipeline looks like | Adapter |
|---|---|
| Something that can make an HTTP call (n8n, Make, Python script) | Pipeline calls `POST /api/content/stories` on the academy web app, HMAC-signed with the existing `packages/shared` service signing. Preferred. |
| Writes files or rows somewhere (Drive folder, Google Sheet, its own DB) | A scheduled `ingest` job in the content engine reads new items and upserts them. |
| Only uploads to YouTube | Ask it to also keep the MP4 and script (YouTube's API doesn't hand back the video file). |

## 3. Two ways to make the Reel

| | **A. Cross-post the Short** | **B. Native Reel render** |
|---|---|---|
| What | Reuse the Short's MP4, re-encode to Instagram spec, write an Instagram caption and cover. | Render a new 9:16 video from the story: voiceover, word-by-word captions, branded visuals, cover. |
| Effort | Small. | Medium. |
| Needs | The Short's MP4 without YouTube branding. | Script (from the pipeline or written by an LLM). |
| Quality on Instagram | Same as YouTube. Clips carrying another platform's watermark or end screen tend to be shown less on Instagram, so the file must be clean. | Built for Instagram: academy branding, CTA, safe zones for the Reels UI. |

**Recommendation:** ship **A** first (stage C1) so Reels go out early, then switch to **B** (stage C2) as the default
and keep A as a fallback.

### 3.1 Native render pipeline (B)

All steps run in a container on a scheduled worker (see [section 6](#6-where-it-runs)); every tool is free.

1. **Script.** Use the pipeline's script. Otherwise an LLM turns `summary` into a 90 to 130 word script (about
   30 to 45 seconds): hook in the first 2 seconds, 3 facts, one line on why it matters for learners, CTA to the
   academy. Reuse whatever LLM the Shorts pipeline uses, or a free tier (Groq, Gemini). The prompt forbids facts that
   aren't in the sources; the reviewer sees the sources side by side.
2. **Voice.** Reuse the Short's voiceover when available (same voice across platforms). Otherwise
   [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0 weights, runs on CPU). Check Kokoro's voice
   list for Hindi before choosing a Hindi or Hinglish voice. Paid upgrade if wanted later: ElevenLabs.
   Avoid unofficial TTS endpoints (for example scraped Edge voices), which can break or breach terms.
3. **Word timings.** [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (MIT) on the voiceover gives word
   timestamps for animated captions.
4. **Visuals.** Branded template: headline card, 3 fact cards, logo, progress bar, CTA end card, kept inside the
   Reels safe zone (no text in the bottom ~20% or right edge where Instagram's buttons sit).
   - Renderer: [Remotion](https://www.remotion.dev) (React/TypeScript, same stack as the web app). Its free license
     covers individuals and companies of **up to 3 people**; above that it needs a company license
     ($25 per creator per month, or $0.01 per render with a $100 monthly minimum for automated rendering). If Boldsage
     is larger, use the fallback.
   - Fallback renderer: FFmpeg + Pillow slides with ASS subtitles. Plainer but no license question.
   - B-roll (optional): [Pexels API](https://www.pexels.com/api/) videos, free (200 requests an hour, 20,000 a month);
     credit Pexels in the caption. **Do not** use article photos, company logos as the main visual, or news footage:
     copyright and trademark risk.
   - Music (optional): only tracks we own or that are CC0. The API can't attach songs from Instagram's music library.
5. **Encode to Instagram's Reels spec** (from the IG User Media reference, checked 2026-12-18):

   | Item | Instagram limit | Our target |
   |---|---|---|
   | Container | MP4/MOV, moov atom at the front, no edit lists | MP4, `-movflags +faststart` |
   | Video | H.264 or HEVC, progressive, closed GOP, 4:2:0, 23 to 60 fps, max 1920 px wide, VBR up to 25 Mbps | H.264 High, 1080x1920, 30 fps, CRF about 23 |
   | Audio | AAC, up to 48 kHz, mono or stereo, 128 kbps | AAC 128 kbps, 48 kHz, stereo |
   | Aspect | 0.01:1 to 10:1, 9:16 recommended | 9:16 |
   | Duration | 3 s to 15 min | 20 to 60 s |
   | File size | 300 MB | under 45 MB (Supabase free plan caps uploads at 50 MB per file) |
   | Cover | JPEG, sRGB, up to 8 MB, 9:16 recommended | JPEG 1080x1920 from the headline card |

6. **Caption.** LLM-written from the story, then checked by code against Instagram's limits: up to 2,200 characters,
   30 hashtags and 20 @-mentions. House style: hook line, 2 to 3 short lines, "Sources:" with publication names
   (links aren't clickable in captions), CTA "Learn this at AI Academy, link in bio", 3 to 5 hashtags, and a line
   saying the voice is AI-generated when it is.
7. **Quality gate** (automatic, before review): `ffprobe` checks the spec table; caption limits; duration; no empty
   audio; banned words list. A failure marks the Reel `failed` with the reason instead of sending it to review.

## 4. Posting to Instagram

### 4.1 Official API (recommended)

Use the **Instagram API with Instagram Login** (host `graph.instagram.com`):
- Needs an Instagram **professional** account (Business or Creator). **No Facebook Page needed** on this path.
- Permissions: `instagram_business_basic` and `instagram_business_content_publish`.
- **No App Review** for our case: Standard Access is enough when the app only serves an account you own or manage.
  Advanced Access (App Review plus Business Verification) is only for serving other people's accounts.
- Tokens: short-lived (1 hour) exchanged for a long-lived token valid **60 days**, refreshed with
  `GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token` once the token is at least
  24 hours old. A weekly job refreshes it and stores the new one.
- Publishing limit: **100 API-published posts per account in a rolling 24 hours**; check
  `GET /<IG_ID>/content_publishing_limit` before each publish. Our cadence (1 to 3 a day) is far below it.
- Not supported through the API: shopping tags, filters, Instagram's music library.

The Facebook Login path (Page-linked account, `graph.facebook.com`) is only worth it if we later need resumable
uploads of local files; Meta documents that feature only for Facebook Login for Business. We don't need it, because
we give Instagram a URL.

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
- Meta suggests polling status about once a minute for up to 5 minutes; our worker checks each run and gives up
  after 24 hours.
- Optional parameters to confirm in the reference when building: `share_to_feed`, `thumb_offset`, collaborators,
  and `trial_params` (trial Reels shown to non-followers first, `MANUAL` or `SS_PERFORMANCE` graduation). Trial Reels
  are a cheap way to test hooks later.

### 4.2 A scheduler instead (fallback)

Tools like Buffer can post Reels to Business/Creator accounts. Buffer's free plan (checked 2026-12-18) allows 3
channels, 10 scheduled posts per channel and an API with 1,000 requests per channel a month. That's workable as a
stopgap if Meta app setup is blocked, but it adds a third-party account and its limits, and we lose direct status
and error codes. **Recommendation: official API.**

## 5. Data model (new `content` schema)

Following [ADR 0001](../adr/0001-microservices.md): own schema, own role `content_service` (NOLOGIN, a LOGIN user granted
it out of band), RLS so only admins read it from the web app.

```sql
create schema content;
create type content.reel_status as enum (
  'queued', 'rendering', 'review', 'approved', 'container_created', 'published',
  'rejected', 'failed', 'expired');

content.stories   (id uuid pk, external_id text unique, title, summary, script, source_urls text[],
                   language, shorts_video_url, voiceover_url, published_at, created_at)
content.reels     (id uuid pk, story_id fk, variant 'crosspost'|'native', status reel_status,
                   video_path, cover_path, duration_s, caption, hashtags text[],
                   scheduled_for timestamptz, approved_by uuid, approved_at,
                   ig_container_id, ig_media_id, ig_permalink,
                   attempts int default 0, last_error text, created_at, updated_at,
                   unique (story_id, variant))
content.reel_events (id bigserial, reel_id fk, at, kind, detail jsonb)   -- append-only, like audit_log
content.settings  (one row: ig_user_id, posting_slots, auto_render bool, daily_cap int)
```

- Instagram access token: **Supabase Vault** (it rotates every refresh, so it can't live in a GitHub secret that a
  workflow can't update). Never in a table, log or the repo.
- Storage: private bucket `reels` (`reels/<id>/video.mp4`, `cover.jpg`). Files are deleted 7 days after publishing to
  stay inside the free 1 GB.
- Admin actions go through `SECURITY DEFINER` RPCs (`content.approve_reel`, `content.reject_reel`,
  `content.update_caption`) that re-check `has_role('admin')` and write `audit_log`, the same pattern as Phase 1.

## 6. Where it runs

| Piece | Runs on | Why |
|---|---|---|
| `POST /api/content/stories` (ingest), admin review screens | `apps/web` on Vercel (already deployed) | Light requests only. |
| `services/content` worker (Python 3.12 + FFmpeg + Node for Remotion), jobs `ingest`, `render`, `publish`, `refresh-token` | GitHub Actions, scheduled | Rendering needs CPU minutes and FFmpeg; Vercel Hobby functions stop at 300 seconds and Hobby cron runs only once a day. Standard GitHub runners are free in public repos. |
| Later (production) | The MilesWeb server with Docker Compose, next to the other services | Same container image; Actions schedules become a cron in the container. |

Workflows:
- `content-render.yml`: on `repository_dispatch` from the ingest endpoint and a daily schedule; renders queued stories.
- `content-publish.yml`: every 15 minutes; moves approved Reels through the publish sequence. GitHub may delay
  scheduled runs, which is fine for social posts.
- `content-token.yml`: weekly token refresh, alerts if it fails.

**Public repo caution:** `sagebold99-gif/Ai-academy` is public, so Actions logs are public. Workers log ids and
statuses only, never tokens, signed URLs or captions in draft; secrets are GitHub secrets (masked) and the Vault.
If Rishi wants the drafts and logs private, the worker can live in a private repo under sagebold99 instead (GitHub
Free includes $12 a month of private-repo Actions compute, which covers this load).

## 7. Approval and scheduling

1. New Reel lands in `review`. Admin gets an email through the existing notifications outbox
   ("2 Reels ready to review").
2. `/admin/content` in the admin console: list by status, video preview (signed URL), sources, caption editor with
   live limit counter, posting time picker, **Approve**, **Reject**, **Re-render**.
3. Approve sets `approved` and `scheduled_for` (default: the next free slot, for example 9:00 and 19:00 IST,
   at most `daily_cap` a day).
4. Publish worker posts at or after `scheduled_for`; the Reel shows its permalink once live.
5. Later option: auto-approve for Reels that pass every check, still with a daily summary. Not in v1, because news
   facts can be wrong.

## 8. Failure handling

| Failure | What happens |
|---|---|
| Render fails | `failed` with the step and error; **Re-render** button; 2 automatic retries. |
| Container `ERROR` | Read the error, mark `failed`, email admin. No blind retry (usually a spec problem). |
| Container `EXPIRED` | Make a new container on the next run. |
| Publish call times out | Before retrying, list the account's latest media to check whether it went out, so nothing posts twice. |
| Token invalid or expired | Stop publishing, email admin with the re-connect steps. |
| Quota reached | Defer to the next run. |
| Ingest sends the same story twice | `external_id` unique key; second call returns the existing story. |

Every step writes `content.reel_events`, so the admin page shows the full history of each Reel.

## 9. Stages and where they sit in the roadmap

This is a **side track (C)** next to P1 to P7, not a new platform phase. It touches its own schema, its own service
folder and one new admin page, so it doesn't block Phase 2. Shared touch points with other threads are the admin nav,
`packages/shared` exports and migration ordering; each C stage takes a migration timestamp after the latest one on
`main` and rebases before review.

| Stage | Scope | Needs first |
|---|---|---|
| **C0** Setup | Rishi: Instagram professional account and Meta app (section 10). Claude: find and read the Shorts pipeline, pick the adapter. | Rishi's answers |
| **C1** Cross-post MVP | `content` schema and RLS, ingest endpoint, cross-post render (re-encode + caption + cover), `/admin/content` review page, publish worker, token refresh. | C0, Phase 1 admin shell (done) |
| **C2** Native Reels | Script, voice, captions, branded template, quality gate; native becomes the default. | C1 live |
| **C3** Grow | Insights (views, reach, saves per Reel) on the admin page, trial Reels, posting-time tuning, "AI news" page on the academy site fed by the same stories (SEO and a link-in-bio landing page with UTM tracking to course pages). | C2 |
| **C4** Production | Move the worker to the MilesWeb server with the other services; alerts; storage cleanup; runbook. | P7 hosting |

Each stage follows the same loop as the platform phases: Rishi approves the stage, a task thread builds it on a
branch with docs, a PR with CI, Rishi reviews and merges.

## 10. What Rishi sets up (Claude doesn't create accounts or apps)

1. An Instagram **professional** account (Business or Creator) for the academy, on the sagebold99 email to keep the
   one-account rule.
2. A Meta developer account on sagebold99 and a **Business** type app with the Instagram product, set up with
   **Instagram business login**. Add the academy's Instagram account to the app and generate a token there.
   Standard Access is enough; no App Review.
3. Put the token into Supabase Vault for `ai-academy-dev` through the admin "Connect Instagram" step built in C1
   (not in chat, email or the repo).
4. Tell us where the Shorts pipeline runs and what it's built with.

## 11. Decisions waiting for Rishi

1. **Start with cross-posting the Shorts, or render native Reels from the start?** I suggest cross-posting first if
   the Shorts have no YouTube branding burned in.
2. **Worker in this public repo or a private one?** Public: free, one source of truth, public logs (kept clean).
   Private: private logs and drafts, uses the free $12 monthly Actions credit.
3. **Language and voice:** English, Hindi or Hinglish; reuse the Shorts voice or a new one.
4. **Cadence:** how many Reels a day and at what times (suggestion: up to 2, 9:00 and 19:00 IST).
5. **Remotion:** is Boldsage 3 people or fewer (free license)? If not, the FFmpeg template.

## 12. Costs and risks

**Costs for v1: none.** GitHub Actions (public repo), Supabase free (1 GB storage, 50 MB per file), Kokoro,
faster-whisper, FFmpeg, Pexels, the Instagram API and Remotion (if 3 people or fewer) are all free. Optional paid
items later: a better TTS voice, a Remotion company license, more storage.

| Risk | Mitigation |
|---|---|
| Wrong or made-up facts in a Reel | Script only from sources, sources shown in review, human approval on every Reel in v1. |
| Copyright or trademark claims | Own templates and visuals, Pexels B-roll with credit, no article photos, news footage or unlicensed music. |
| Instagram shows recycled or watermarked clips less | Clean files only; native render (C2) as the default. |
| Token expires after 60 days | Weekly refresh job and an alert on failure. |
| Meta changes the API or limits | One `instagram.ts` client module, limits read from the API, docs re-checked at each stage. |
| Public Actions logs leak something | Log ids and statuses only; tokens in the Vault and masked secrets. |
| Supabase free limits (storage, idle pausing) | Delete published files after 7 days; daily jobs keep the project active. |
| Vercel Hobby is for non-commercial use | Already tracked: hosting moves before Razorpay goes live. The worker doesn't run on Vercel. |

## 13. Sources

- Meta, [Instagram Platform overview](https://developers.facebook.com/documentation/instagram-platform/overview) (login types, access levels, tokens)
- Meta, [Content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) (Reels flow, status codes, 100 posts per 24 hours, limitations)
- Meta, [IG User Media reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) (Reels video and cover specs, caption limits, trial Reels)
- Meta, [Resumable uploads](https://developers.facebook.com/documentation/instagram-platform/content-publishing/resumable-uploads)
- Meta, [Refresh access token](https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token)
- Supabase, [Storage file limits](https://supabase.com/docs/guides/storage/uploads/file-limits)
- GitHub, [How use of GitHub Actions is measured](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- Vercel, [Hobby plan](https://vercel.com/docs/plans/hobby) and [cron job limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)
- Remotion, [License FAQ](https://www.remotion.dev/docs/license/faq)
- Hugging Face, [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)
- Pexels, [API documentation](https://www.pexels.com/api/documentation/)
- Buffer, [Free plan](https://buffer.com/pricing/free)
