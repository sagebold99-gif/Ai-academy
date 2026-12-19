# Instagram and YouTube on autopilot (track C, whole-channel plan)

- Status: **plan only**, written 2026-12-19. Nothing here is built by this document; it extends the content-engine
  plan in [instagram-reels-plan.md](instagram-reels-plan.md) (PR #4) and builds on what PR #6 already contains
  (news collector C1 and branding agents CB).
- Asked for by Rishi on 2026-12-19: a fully automated plan for running the academy's Instagram and YouTube channels,
  shown as an architecture infographic. Rishi also asks that every post waits for their approval, and that docs and
  the roadmap stay current in the repo.
- Owner: Rishi. Update this file with the track C rows in [STATUS.md](../STATUS.md) in every track C pull request.
- Costs of making the videos, with local models first: [video-costs-local-first.md](video-costs-local-first.md).

![Architecture: Instagram + YouTube on autopilot](social-channels-architecture.png)

## 1. The pipeline in six stages

| # | Stage | What happens | Status |
|---|---|---|---|
| 1 | **Find stories** | AI news from 7 feeds every 4 hours; academy facts typed into admin; evergreen AI tips; optionally Rishi's old Shorts tool hands stories in. | Built (PR #6), Shorts tool hook planned |
| 2 | **Write** | Local Llama or a free API ranks and summarises news, writes 90 to 130 word Short scripts and brand posts. New: a weekly roundup script (top 5 stories, 6 to 8 minutes, chapters). Captions, titles and descriptions per platform. | Built for summaries, scripts and brand posts; captions planned (C2); roundup new |
| 3 | **Make** | Kokoro voice, faster-whisper word captions, Remotion or FFmpeg templates. One 9:16 file serves the Short and the Reel. New: 16:9 long video, thumbnails and covers, carousels. Automatic quality check before review. | Planned (C2), long video, thumbnails and carousels new |
| 4 | **Approve** | One review screen in Admin > Content: preview, edit, Approve, Reject, Remake. One tap approves YouTube and Instagram together. Comment replies wait here too. Alerts by email, phone alerts after PR #19. Auto-approve stays off. | Built for brand posts; planned for video and comments |
| 5 | **Publish** | A scheduler every 15 minutes posts what is approved and due: Shorts (up to 2 a day), weekly long video (Sunday), Reels, image posts (Tue, Thu, Sat), 2 carousels a week, a Story pointing to each new Reel. Retries without double posting; one platform failing never stops the other. | Image posts built; the rest planned or new |
| 6 | **Grow** | Comment inbox (pull every 30 minutes, sort questions, praise and spam, draft replies for approval); daily analytics; best topics and posting times feed back into ranking and slots; links lead to an academy news page that tracks course sign-ups. | New (funnel planned in C4) |

## 2. Where Rishi approves

| Approval point | Default | Can it be automated later? |
|---|---|---|
| Story picks | Automatic at relevance 5 or more; Rishi can pick or drop | Already automatic |
| Videos (Short, Reel, long video) with captions | Rishi approves each | Per type, after a trial, with the quality check passing |
| Brand image posts and carousels | Rishi approves each (auto-approve off) | Tips first, news last |
| Comment replies | Rishi approves each | Only canned answers to common questions; spam is hidden, never answered |

Nothing is published, replied to or deleted on either platform without an approval unless Rishi switches
auto-approve on for that type.

## 3. Platform facts used (checked 2026-12-19)

- **Instagram API with Instagram Login** publishes single images (JPEG), videos, Reels, carousels of up to 20 items,
  and Stories (`media_type=STORIES`). Limit: 100 API posts per account in 24 hours (the carousel section of the same
  page says 50; check `content_publishing_limit` before each post). Media must sit at a public URL when Instagram
  fetches it; upload from a local file is only on the Facebook Login path. Source: Meta, Content publishing.
- **YouTube Data API v3**: 10,000 quota units a day for most calls, plus separate buckets of 100 `videos.insert` and
  100 `search.list` calls a day. `thumbnails.set`, `videos.update`, `comments.insert` and
  `comments.setModerationStatus` cost 50 units each; `commentThreads.list` costs 1. Our plan uses well under
  1,000 units a day. Source: Google, YouTube Data API quota costs.
- Custom thumbnails and videos longer than 15 minutes need a phone-verified YouTube channel.
- Comments and insights need extra Instagram permissions (`instagram_business_manage_comments`,
  `instagram_business_manage_insights`) and the YouTube Analytics API (`yt-analytics.readonly`). Confirm the exact
  scopes when building C5.

## 4. Build order

| Stage | Scope | Status |
|---|---|---|
| C1 + CB | News in, LinkedIn and Instagram brand posts | Built, in review in PR #6 |
| C2 | Voice, captions, 9:16 render, quality check, video review, Instagram Reels | Planned in PR #4 |
| C3 | YouTube Shorts; **new:** weekly 16:9 roundup, template thumbnails, chapters | Planned + new |
| C4 | **New:** carousels and Stories; academy news page with tracked links | New |
| C5 | **New:** comment inbox with approved replies; daily analytics; learning loop | New |
| C6 | Move the jobs to the Phase 7 server | Planned |

Each stage starts only when Rishi says so, is built on its own branch with docs and tests, and waits for Rishi's
review and merge.

## 5. Where it runs and what it costs

- GitHub Actions (free in this public repo) runs every job now; at launch the same container runs on the Phase 7
  server. Logs stay clean because the repo is public: ids and statuses only.
- Supabase keeps data, approvals and tokens (Vault); video files are deleted after both posts are live.
- Running cost: **₹0 a month** with local models (details and the paid comparison in
  [video-costs-local-first.md](video-costs-local-first.md)). A rented GPU, about ₹800 a month, is only needed once
  AI-made background clips start.

## 6. Rishi's one-time setup (Claude doesn't create accounts or apps)

All on the sagebold99 account:
1. Instagram professional account and a Meta app with Instagram business login (see PR #6 branding-agents doc).
2. YouTube channel for the academy, phone-verified.
3. Google Cloud project with YouTube Data API v3 and YouTube Analytics API, OAuth consent screen moved to
   **In production** (a Testing app's tokens stop after 7 days).
4. Merge PR #6 and add its secrets; pick local Llama or a free API key.

## 7. Open points for Rishi

1. Cadence: up to 2 Shorts and Reels a day, 1 long video a week, 3 image posts and 2 carousels a week. Keep or change?
2. Language and voice: English, Hindi or Hinglish?
3. Old Shorts tool: retire it once C3 runs, or keep it feeding stories?
4. Comment replies: always approve, or allow canned answers for common questions later?

## 8. Sources

- Meta, [Content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
- Google, [YouTube Data API quota costs](https://developers.google.com/youtube/v3/determine_quota_cost)
- Earlier plan and its sources: [instagram-reels-plan.md](instagram-reels-plan.md) (PR #4), branding agents doc (PR #6)
- Image source: `social-channels-architecture.png`, rendered with Pillow from a script kept in the project files.
