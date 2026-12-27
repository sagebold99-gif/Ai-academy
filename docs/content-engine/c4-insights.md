# Track C, stage C4: video insights and the AI news page

- Status: **merged to main** in PR #33 (2026-12-20). Reads numbers only; nothing is posted. The AI
  news page stays off until an admin turns it on.
- Asked for by Rishi on 2026-12-20: "Start C4", after C2 and C3 merged in PR #27.
- Owner: Rishi. Keep this file, [instagram-reels-plan.md](instagram-reels-plan.md) and the roadmap's track C rows in
  step in every track C pull request.

## 1. What it does

1. **Daily numbers.** Every morning (06:10 IST) the `video-insights` job reads, for each video posted in the last 30
   days:
   - Instagram Reels: views, reach, likes, comments, saves, shares and average watch time (Reel media insights,
     Instagram API with Instagram Login). Instagram says its numbers can lag by up to 48 hours.
   - YouTube Shorts: views, likes and comments (`videos.list` statistics, one call for up to 50 videos).
   A number a network leaves out keeps its last value; a failed read shows its reason under the video and is tried
   again the next day.
2. **On the Videos page:**
   - a "Last 30 days" box with totals per network, average views by posting time (IST) and the five best videos, so you
     can move the posting times in the video settings to what works;
   - under each posted video, one line of numbers per network.
3. **The AI news page** at `/news` (public, no sign-in): each story whose video went out publicly, newest first, with the
   summary, the outlets and source links, links to the Short and the Reel, and a "Browse the courses" button tagged
   `utm_source=ai-news`. A YouTube upload shows only if it went up as Public. It suits the link in your Instagram bio
   and as the YouTube description link (C3's YouTube settings). Off until you turn it on under Videos → AI news page.
   Since 2026-12-27 the stories are cards you swipe through, each with a drawn picture, and the top section has the
   newsletter sign-up; the courses button moved to the end of the page. See [../news-page.md](../news-page.md).

4. **Trial Reels** (video settings, off by default): new Reels go to people who don't follow the account first. Choose
   whether Instagram shares a Reel with followers by itself when it does well (`SS_PERFORMANCE`), or you do it in the
   Instagram app (`MANUAL`). Sent as `trial_params` when the Reel is created (Meta's content publishing docs).

## 2. Where things live

| Piece | Path |
|---|---|
| Numbers table (`content.video_metrics`), trial Reels setting, worker `content.insights_*` and `content.reels_trial_mode`, admin `content_admin_reels_trial_save`, `content_admin_video_metrics` / `content_admin_video_insights` / `content_admin_news_save_settings`, public `news_feed` | `supabase/migrations/20261222100000_content_c4_insights.sql` |
| SQL tests (what is measured, totals, the public feed, access) | `supabase/tests/44_insights_test.sql` |
| Instagram and YouTube reads, the daily job | `services/content/src/video/insights.ts` |
| Schedule (daily, 06:10 IST) | `.github/workflows/content-video.yml` (`video-insights`) |
| Videos page (insights box, numbers per video, AI news page switch) | `apps/web/src/app/(app)/admin/content/videos/` |
| Public page | `apps/web/src/app/(site)/news/page.tsx`, data in `apps/web/src/lib/news.ts` |

`public.news_feed` is the only new function anonymous visitors can run (the hardening test lists it). It returns only
stories whose video already went out publicly, only while the page is on, and only the summary, outlets, https source
links and public video links.

## 3. Owner setup (Rishi)

1. **Database.** Apply `20261222100000_content_c4_insights.sql` after the C3 migration (`db-migrate-dev` does this
   once `DEV_DATABASE_URL` is set).
2. **Instagram:** the Meta app needs the permission `instagram_business_manage_insights` too (added to
   [branding-agents.md](branding-agents.md) section 3.3). Generate the token after adding it.
3. **YouTube:** the refresh token needs the `youtube.readonly` scope next to `youtube.upload` (added to
   [c3-youtube.md](c3-youtube.md) steps 3 and 5). If you already made a token with upload only, make a new one; until
   then the page shows "can't read statistics" for YouTube.
4. **AI news page:** Content → Videos → AI news page → tick and Save. Then use `https://<your site>/news` as the link
   in your Instagram bio if you like.

## 4. Limits and costs

- **Cost: none.** Both APIs are free; YouTube `videos.list` uses a tiny part of the daily quota.
- Numbers cover videos posted in the last 30 days and are read once a day.
- The news page updates within a few minutes of a post (cached for speed).

## 5. Sources (checked 2026-12-20)

- Meta, [Instagram Media insights](https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights)
  (REELS metrics `views`, `reach`, `likes`, `comments`, `saved`, `shares`, `ig_reels_avg_watch_time`; `plays` and
  `impressions` deprecated; permission `instagram_business_manage_insights`; up to 48 hours' delay)
- Meta, [Content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing) (trial Reels:
  `trial_params` with `graduation_strategy` `MANUAL` or `SS_PERFORMANCE`)
- Google, [videos.list](https://developers.google.com/youtube/v3/docs/videos/list) (scopes: `youtube.readonly` works,
  `youtube.upload` alone doesn't)
