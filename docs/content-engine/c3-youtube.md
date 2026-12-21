# Track C, stage C3: YouTube Shorts

- Status: **merged to main** with C2 in PR #27 (2026-12-20; C3's own PR was #29).
  Nothing goes to YouTube until the owner connects the channel, turns YouTube on and approves each video.
- Asked for by Rishi on 2026-12-20: "Start YouTube Shorts", after C2 (videos and Instagram Reels).
- Owner: Rishi. Keep this file, [instagram-reels-plan.md](instagram-reels-plan.md) and the roadmap's track C rows in
  step in every track C pull request.

## 1. What it does

```
approved video (C2) ─> video-publish (every 15 min) ─> Instagram Reel   (if Instagram is on)
                                                   └─> youtube-publish ─> YouTube Short (if YouTube is on)
```

1. **One approval, both channels.** The video you approve on `/admin/content/videos` goes to Instagram and YouTube at
   the same posting time, each only if it is switched on. Turning YouTube on later doesn't send older videos: only
   videos whose posting time is after you switch it on.
2. **Its own title and description.** Each video is made with a YouTube title (the headline, up to 100 characters) and
   a description: the text, the sources with their links (YouTube makes them clickable), the call to action with the
   academy link and tracking tags (`utm_source=youtube&utm_medium=shorts`), "Voice: AI-generated." and three
   hashtags. Both can be edited on the Videos page until the upload starts. Tags come from the video's hashtags.
3. **Upload.** The worker uploads the same MP4 as the Reel through the YouTube Data API's resumable upload
   (`videos.insert`), as a Short (vertical and under 3 minutes; no `#Shorts` tag is needed). Settings: who can see it
   (public, unlisted or private), category (Science & Technology by default), not made for kids, and the
   altered or synthetic content disclosure (on by default because the voice is AI-made).
4. **Never twice.** The upload link Google gives is kept in the database before any bytes are sent. A run that stops
   part-way asks that link how far the upload got: a finished upload is just recorded, a partial one carries on from
   where it stopped. If the link has expired (Google keeps it about a week) and the upload started more than 6 days
   ago, it stops for a human to check the channel rather than risk a copy.
5. **When things go wrong.** Network and server errors try again (30 minutes, then an hour), 3 tries in all, then the
   video shows "YouTube failed" with the reason and a **Try YouTube again** button. A refused sign-in or the daily
   upload limit stops the run and shows on the page without counting against the video; it carries on next time.
   Instagram is unaffected either way.
6. **Guards.** A video that is uploading or on YouTube can't be moved back to review, rejected or made again here (the
   copy on YouTube would be left behind); delete it on YouTube first. Files stay in storage until YouTube is done with
   them.

## 2. Where things live

| Piece | Path |
|---|---|
| Upload tracking (`content.video_youtube`), settings and text columns, worker `content.yt_*`, admin `public.content_admin_youtube_*`, the guard | `supabase/migrations/20261221100000_content_c3_youtube.sql` |
| SQL tests (settings, text, uploads, resume, retries, guards, clean-up, access) | `supabase/tests/43_youtube_test.sql` |
| Title, description, tags and checks (shared by the admin page and the worker) | `packages/shared/src/video.ts` |
| Google sign-in and resumable upload | `services/content/src/video/youtube.ts` |
| Publish job (`runYoutubePublish`) and text made with each video | `services/content/src/video/jobs.ts` |
| Schedule (runs right after the Instagram step every 15 minutes) | `.github/workflows/content-video.yml` |
| Admin page (YouTube text, status, retry, settings) | `apps/web/src/app/(app)/admin/content/videos/` |

Same rules as C1 and C2: the worker writes only through `content.yt_*` as `content_service`; admins only through
`public.content_admin_youtube_*`, which re-check the admin role and write `audit_log`. The Google client secret and
refresh token live only in masked GitHub secrets; they are never stored in the database or logged, and error messages
leave out links and tokens.

## 3. Owner setup (Rishi; Claude doesn't create accounts or apps)

1. **Database.** Apply `20261221100000_content_c3_youtube.sql` after the C2
   migration (it adds a table, columns and functions only). The `db-migrate-dev` workflow does this once
   `DEV_DATABASE_URL` is set.
2. **Google Cloud** (the academy's project, for example the `ai-acedemy` project you made for Cloud Run, or a separate
   one): APIs and services → Library → **YouTube Data API v3** → Enable. Uploads use their own free quota (100 a day).
3. **OAuth consent screen** (Google Auth Platform): External, app name and support email; under Data access add the
   scopes `https://www.googleapis.com/auth/youtube.upload` and `https://www.googleapis.com/auth/youtube.readonly` (the
   second lets C4 read each Short's views). Then **Publish app** so its status is **In production**:
   while it is in Testing, Google ends the sign-in after 7 days and uploads stop. Google may show "Google hasn't
   verified this app" when you sign in; as the owner you can continue. Verification is only needed if Google asks.
4. **OAuth client:** Clients → Create client → Web application. Under Authorised redirect URIs add
   `https://developers.google.com/oauthplayground`. Keep the client ID and secret for step 6.
5. **Refresh token:** open Google's [OAuth 2.0 Playground](https://developers.google.com/oauthplayground), press the
   settings (gear) icon, tick **Use your own OAuth credentials** and enter the client ID and secret. In Step 1 type
   both scopes, `https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly`
   (separated by a space), press **Authorize APIs** and sign in with the Google
   account that owns the academy's channel (if it has several channels, pick the academy's). In Step 2 press
   **Exchange authorization code for tokens** and copy the **refresh token**. Don't paste it anywhere but step 6.
6. **Worker secrets** (repo Settings → Secrets and variables → Actions): `YT_CLIENT_ID`, `YT_CLIENT_SECRET`,
   `YT_REFRESH_TOKEN`. `SUPABASE_URL` and `SUPABASE_SECRET_KEY` from C2 are reused to read the video files.
7. **Try it.** On Content → Videos → YouTube settings, turn YouTube on with **Unlisted** for a first test and save.
   Approve a video for a few minutes ahead, then run Actions → content-video → Run workflow → `youtube-publish` (or
   wait for the 15-minute run). It shows "On YouTube" with an Open on YouTube link. Switch to Public when you're happy.
8. **Old Shorts tool** (decision 1 in the plan): turn it off for the stories this engine posts, so the channel doesn't
   get the same news twice.

## 4. Limits and costs

- **Cost: none.** The YouTube Data API is free; uploads have their own bucket of 100 `videos.insert` calls a day per
  project (reset at midnight Pacific time), far above the 6 videos a day this makes.
- Title up to 100 characters and description up to 5,000 (4,900 kept for safety), neither with `<` or `>`; tags up to
  500 characters in all. The page checks these as you type, and the worker checks them again with the brand's words
  to avoid.
- No custom thumbnail: YouTube picks the Short's frame (the title card opens every video). Custom thumbnails need a
  verified channel and an extra API call; they can come in C4.
- Uploads from an unverified API project are not limited to private viewing (Google's `videos` reference, checked
  2026-12-20).
- Like Instagram, a Short can go up to 15 minutes after its time; YouTube then processes it for a few minutes.

## 5. Open points for Rishi

1. Which channel: the existing Shorts channel or a new one for the academy (plan section 13, step 3).
2. The altered or synthetic content label: on by default. YouTube asks for it when content looks realistic; an AI
   voice over cards may not need it. Switch it off in the YouTube settings if you decide it doesn't apply.
3. The old Shorts tool: retire it, or keep it for stories the engine doesn't post.

## 6. Sources (checked 2026-12-20)

- Google, [videos.insert](https://developers.google.com/youtube/v3/docs/videos/insert) (upload quota bucket, file types)
- Google, [videos resource](https://developers.google.com/youtube/v3/docs/videos) (title and description limits, tags,
  `privacyStatus`, `selfDeclaredMadeForKids`, `containsSyntheticMedia`, unverified projects)
- Google, [resumable uploads](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol)
  (session link, `Content-Range: bytes */size` status check, 308 and resuming)
- Google, [YouTube Data API errors](https://developers.google.com/youtube/v3/docs/errors) (401, `quotaExceeded`,
  `forbidden`)
- Google, [OAuth 2.0 for web server apps](https://developers.google.com/identity/protocols/oauth2/web-server)
  (refresh tokens, Testing apps' 7-day limit)
