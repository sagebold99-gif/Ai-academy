# Track C, stage C2: news videos and Instagram Reels

- Status: **built, in review** in PR #27 (branch `feature/content-c2-video`). Nothing is made automatically and nothing is
  posted until the owner turns it on and approves each video.
- Asked for by Rishi on 2026-12-20: "Start C2", after C1 (news in) and CB (branding agents) merged in PR #6.
- Owner: Rishi. Keep this file, [instagram-reels-plan.md](instagram-reels-plan.md) and the roadmap's track C rows in
  step in every track C pull request.

## 1. What it does

```
picked story (C1) ─> video-render (every 4 h) ─────────────────────────> /admin/content/videos ─> approve ─> video-publish (every 15 min)
                     plan: hook, 3 points, closing line (Llama/free API,     watch, edit caption,           Instagram Reel at the
                           or the C1 script as it is)                         approve, reject, make again   next free slot (IST)
                     voice: Kokoro-82M            captions: faster-whisper
                     cards: 5 branded 9:16 cards  encode: one FFmpeg run
                     check: spec, length, size, silence
```

1. **Which stories.** "Make video" on any picked story (Content page), or turn on **automatic videos** in the video
   settings: the best picked stories of the last 2 days, up to the daily number (default 2).
2. **The plan.** The same model as C1 (local Llama or a free API) turns the story into a title, a spoken hook, three
   points (on-screen text and what the voice says) and a closing line with the call to action, plus a caption. Only
   facts from the story are allowed and the story text is treated as data, never instructions. With no model, or if
   its answer fails the checks, the C1 script is split over the cards as it is.
3. **The video** (all free, on the GitHub runner):
   - voice: [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) through
     [kokoro-onnx](https://pypi.org/project/kokoro-onnx/) 0.6.1, default voice `af_heart` (the best-graded English
     voice), with a short pause between parts so cards change between sentences;
   - word captions: [faster-whisper](https://pypi.org/project/faster-whisper/) 1.2.1 (`base.en`) times every spoken
     word; up to 3 words show at a time with the spoken word highlighted;
   - cards: title, three points and an end card with the call to action, in the brand colour and academy name from
     Social posts → Brand and schedule, kept out of the areas Instagram covers with buttons and text;
   - one FFmpeg encode: H.264 High 1080x1920, 30 fps, closed GOP, 4:2:0, AAC 48 kHz stereo 128 kbps, moov atom
     first, no edit lists (Instagram's Reels spec; YouTube Shorts takes the same file), plus a thin progress bar;
   - a JPEG cover from the title card.
4. **Automatic check** before review: codec, size, frame rate, audio, 10 to 90 seconds, under 45 MB (Supabase's free
   plan takes 50 MB per file), bit rate, moov atom first, and a voice-over that isn't silent. A failure is retried
   twice, then shown under Rejected or failed with the reason.
5. **Review** on `/admin/content/videos`: watch the video, read what the voice says, edit the caption and hashtags
   (with live limits and the brand's words to avoid), then **Approve** (next free posting slot, or a time you pick),
   **Reject**, or **Make again** with a note. Admins get one email a day when videos wait.
6. **Posting.** With Instagram turned on in the video settings, approved videos go out at their time as Reels
   (shown in Reels and the feed) with the cover. The caption names the outlets the news came from, says the voice is
   AI-generated, and has no links (Instagram doesn't make them clickable). Rate limits and server errors retry up to
   3 times; an expired token stops posting and shows on the page. If a post call gets no answer, it is **not**
   retried, so nothing posts twice: it shows as failed for a human to check the account.
7. **Clean-up.** Files are deleted 7 days after posting (2 days after a rejection), to stay on free storage.

YouTube Shorts from the same file is stage C3: [c3-youtube.md](c3-youtube.md).

## 2. Where things live

| Piece | Path |
|---|---|
| Tables and functions (`content.videos`, `content.video_settings`, worker `content.video_*`, admin `public.content_admin_video_*`) | `supabase/migrations/20261220100000_content_c2_video.sql` |
| SQL tests (queueing, rendering, review, slots, publishing, clean-up, access) | `supabase/tests/42_video_test.sql` |
| Cards, caption rules, limits (shared by the admin page and the worker) | `packages/shared/src/video.ts` |
| Plan, captions, FFmpeg, quality check, render, storage, jobs | `services/content/src/video/` |
| Voice and word timings | `services/content/py/narrate.py`, pinned in `services/content/py/requirements.txt` |
| Reels publishing call | `services/content/src/brand/networks.ts` (`createInstagramReelContainer`) |
| Schedules | `.github/workflows/content-video.yml`; tools in `.github/actions/video-tools` |
| Sample video on every pull request that changes the video code | `.github/workflows/content-video-sample.yml` (run artifact `video-sample`) |
| Admin page | `apps/web/src/app/(app)/admin/content/videos/` (also "Make video" on picked stories) |
| Review email | `services/notifications/src/templates.ts` (`video_review_ready`) |

Same rules as C1 and CB: the worker writes only through `content.video_*` as `content_service`; admins only through
`public.content_admin_video_*`, which re-check the admin role and write `audit_log`. Tokens are never stored in the
database or logged; the public Actions logs show ids, counts and statuses only. Video files live in a private
Storage bucket (`content-videos`) and are reached only through links that expire (1 hour for the admin preview,
3 hours for Instagram to fetch the file).

## 3. Owner setup (Rishi; Claude doesn't create accounts or apps)

Everything from C1 and the branding agents is reused; C2 adds no new account.

1. **Database.** Merge this pull request and apply `20261220100000_content_c2_video.sql` after the C1 and CB
   migrations (it adds tables and functions only). The `db-migrate-dev` workflow does this once
   `DEV_DATABASE_URL` is set.
2. **Worker secrets** (repo Settings → Secrets and variables → Actions), the same ones as the branding agents:
   `CONTENT_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and for posting `IG_ACCESS_TOKEN`, `IG_USER_ID`
   (see [branding-agents.md](branding-agents.md) section 3.3 for the Instagram app and token). Optional variable
   `CONTENT_VIDEO_PER_RUN` (default 2).
3. **Video preview in the admin page.** Add `SUPABASE_SECRET_KEY` to the web app's environment variables in Vercel
   (server only; it is already listed for Razorpay test mode). Without it the page works but shows "Preview needs
   SUPABASE_SECRET_KEY" instead of the video.
4. **Try it.** On Content → Picked, press **Make video** on a story; run Actions → content-video → Run workflow →
   `video-render` (or wait for the next 4-hourly run); watch it on Content → Videos.
5. **Turn on** in the video settings, when you're happy: automatic videos (how many a day, posting times, voice),
   then Instagram posting.

## 4. Limits and costs

- **Cost: none.** Kokoro, faster-whisper and FFmpeg run on the free GitHub runner (public repo); the model files
  (about 340 MB) are cached between runs. One video takes a few minutes of runner time.
- Instagram allows 100 API posts per account in 24 hours; this posts at most 6 videos a day.
- English only for now. Kokoro's Hindi voices are graded C (its best English voices are A); Hindi or Hinglish can
  come later with captions in Devanagari (decision 4 in the plan).
- The cards use one template and a still background; no stock footage or music yet (both optional in the plan).
- The publish run is every 15 minutes, so a Reel can go out up to 15 minutes after its time (GitHub may delay
  scheduled runs further at busy times). Instagram takes a few minutes to process a video before it can be posted.
- Instagram tokens last 60 days; enter the end date in Social posts → Brand and schedule (Instagram) for a reminder.

## 5. Open points for Rishi

1. Voice: `af_heart` (female, US) by default; seven other English voices in the settings.
2. Posting times: 9:00 and 19:00 IST by default, up to 2 videos a day.
3. Remotion (decision 5 in the plan) isn't used: the cards are drawn with the same SVG and sharp tools as the
   branding agents and encoded with FFmpeg, so no license question.

## 6. Sources (checked 2026-12-20)

- Meta, [IG User Media reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media)
  (REELS containers, `video_url`, `cover_url`, `share_to_feed`, Reels video and cover specs)
- Meta, [Content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
  (public URLs, container status codes, check once a minute for up to 5 minutes, 100 posts in 24 hours)
- [kokoro-onnx on PyPI](https://pypi.org/project/kokoro-onnx/) and its
  [example](https://github.com/thewh1teagle/kokoro-onnx/blob/main/examples/save.py) (model files v1.1)
- [Kokoro-82M voices](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) (voice grades)
- [faster-whisper on PyPI](https://pypi.org/project/faster-whisper/) (word timestamps; no FFmpeg needed)
