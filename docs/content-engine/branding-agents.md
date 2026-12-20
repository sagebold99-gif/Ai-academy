# Track C, stage CB: LinkedIn and Instagram branding agents

- Status: **built, in review** in PR #16 (branch `feature/branding-agents`, based on C1 in PR #6). Nothing posts until the
  owner connects the accounts below and approves posts.
- Asked for by Rishi on 2026-12-19: "Branding agent which will post to LinkedIn about the academy. Instagram
  branding agent similarly, and set up the entire automated system."
- Owner: Rishi. Keep this file, [instagram-reels-plan.md](instagram-reels-plan.md) and the roadmap's track C rows
  in step in every track C pull request.

## 1. What it does

```
academy facts (admin) ─┐
picked AI news (C1) ───┼─> daily draft run ─> /admin/content/brand  ─> approve ─> publish run (every 15 min)
evergreen AI tips ─────┘   (Llama/free API)    review, edit, rewrite              ├─ LinkedIn: text + branded image
                                                                                  └─ Instagram: branded image + caption
```

1. **Schedule.** Each network has posting days and a time (IST) on `/admin/content/brand/settings`. Defaults:
   LinkedIn Mon, Wed, Fri at 10:00; Instagram Tue, Thu, Sat at 19:00. Both start **off**.
2. **Drafting** (`brand-draft`, daily at 05:30 IST). For every open slot in the next 3 days the agent picks what to
   talk about, in a repeating cycle of academy fact, AI news, academy fact, AI tip:
   - an **academy fact** that an admin entered (course, offer, announcement, milestone), least used first, at most
     once every 14 days per network, never after its "use until" date;
   - the best **picked AI news story** from C1 of the last 3 days not yet used on that network;
   - otherwise an evergreen **AI learning tip**.
   It writes the post with the same model as C1 (local Llama or a free API) in the brand's voice, then code checks
   it: length limits, hashtags, the brand's banned words. A draft that fails three times is skipped and logged.
   Code, not the model, adds the link (LinkedIn) and the news source credit.
3. **Review.** Admins get a daily email (through the notifications outbox) when posts wait. On
   `/admin/content/brand` each post shows the image card and the exact text that will go out. Admins can edit the
   text, hashtags and image lines, **Approve**, **Reject** or **Write another** (with an optional note, rewritten on
   the next daily run).
4. **Publishing** (`brand-publish`, every 15 minutes). Approved posts whose time has come are posted:
   - **LinkedIn:** Posts API (`POST /rest/posts`), text with LinkedIn's reserved characters escaped, optional image
     card uploaded through the Images API.
   - **Instagram:** API with Instagram Login. The image card is rendered to JPEG, put in a private Supabase Storage
     bucket (`brand-images`) behind a link that expires in an hour, sent as an image container, checked, then
     published. The file is deleted afterwards.
5. **Failures.** Rate limits, server errors and an expired Instagram container retry up to 3 times. An expired or
   revoked token stops that network and shows the problem on the admin page; the other network carries on. If a
   post call gets no answer, it is **not** retried, so nothing posts twice: it is marked failed for a human to check
   the account, then **Try again** if it isn't there.
6. **Token reminders.** Enter each token's end date in the schedule form; the admin page warns a week before.

**Auto-approve** (brand settings, off by default) sends drafts straight to Approved. With it on, posts go out with no
human review, so wrong facts or odd wording can go public. Recommended: leave it off for the first weeks.

## 2. Where things live

| Piece | Path |
|---|---|
| Tables and functions (`content.brand_*`, admin RPCs `public.content_admin_brand_*`) | `supabase/migrations/20261219100000_content_branding_agents.sql` |
| SQL tests (access rules, slots, approval, publishing states) | `supabase/tests/41_brand_test.sql` |
| Text rules, LinkedIn escaping, image card template (shared by web and worker) | `packages/shared/src/brand.ts` |
| Worker jobs `brand-draft`, `brand-publish` | `services/content/src/brand/` |
| Schedules | `.github/workflows/content-brand.yml` |
| Admin pages | `apps/web/src/app/(app)/admin/content/brand/` |
| Review email | `services/notifications/src/templates.ts` (`brand_review_ready`) |

Same rules as C1: the worker writes only through `content.brand_*` functions as `content_service`; admins only
through `public.content_admin_brand_*`, which re-check the admin role and write `audit_log`. Tokens are never stored
in the database or logged; the public Actions logs show ids, counts and statuses only.

## 3. Owner setup (Rishi; Claude doesn't create accounts or apps)

All on the sagebold99 account, as for the rest of the academy.

### 3.1 Database
1. Merge C1 (PR #6) and this PR, then apply `20261219100000_content_branding_agents.sql` to the database after the
   C1 migration (it adds tables only and changes no existing data).
2. The worker uses the same `CONTENT_DATABASE_URL` secret as C1. Nothing new.

### 3.2 LinkedIn
Posting as a **personal profile** works the same day. Posting as a **company page** needs LinkedIn's approval.
1. Create an app at the LinkedIn developer portal (it must be linked to a LinkedIn company page; the academy's page
   works).
2. Add the products **Share on LinkedIn** (gives `w_member_social`) and **Sign In with LinkedIn using OpenID
   Connect** (`openid`, `profile`).
3. Generate a token with those scopes in the portal's OAuth token tool, signed in as the account that should post.
   Tokens last **60 days** and can't be refreshed automatically for this kind of app, so set a reminder.
4. Find the author: call `GET https://api.linkedin.com/v2/userinfo` with the token; the `sub` value gives
   `urn:li:person:<sub>`.
5. Company page instead: apply for the **Community Management API** product, use a token with
   `w_organization_social` from a page admin, and `urn:li:organization:<page id>` as the author.

### 3.3 Instagram
1. An Instagram **professional** account (Business or Creator) for the academy.
2. A Meta developer app (Business type) with the Instagram product set up for **Instagram business login**, the
   academy account added, permissions `instagram_business_basic` and `instagram_business_content_publish`, plus
   `instagram_business_manage_insights` so the Videos page can show each Reel's views and reach (stage C4).
   Standard access is enough because the app only posts to an account you own. No Facebook Page needed.
3. Generate the long-lived token in the app dashboard (valid **60 days**). Find the account id with
   `GET https://graph.instagram.com/v24.0/me?fields=user_id,username`.
4. Before 60 days, refresh it (`GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token`)
   or generate a new one, update the secret and the end date on the schedule form.

### 3.4 Supabase Storage
Project Settings → API keys: copy the project URL and create a **secret** key (`sb_secret_…`). It stays in GitHub
secrets only, never in the browser or the repo. The worker creates the private `brand-images` bucket itself.

### 3.5 GitHub secrets and variables (repo Settings → Secrets and variables → Actions)
| Name | Kind | Value |
|---|---|---|
| `CONTENT_DATABASE_URL` | secret | already set up for C1 |
| `CONTENT_LLM_MODE`, `CONTENT_LLM_MODEL`, `CONTENT_LLM_BASE_URL` / `CONTENT_LLM_API_KEY` | variables / secret | already set up for C1 |
| `LINKEDIN_ACCESS_TOKEN`, `LINKEDIN_AUTHOR_URN` | secrets | from 3.2 |
| `IG_ACCESS_TOKEN`, `IG_USER_ID` | secrets | from 3.3 |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | secrets | from 3.4 |
| `LINKEDIN_API_VERSION` | variable, optional | default `202611`; LinkedIn retires each version after about a year |
| `IG_API_VERSION` | variable, optional | default `v24.0` |
| `BRAND_DRAFT_DAYS` | variable, optional | how many days ahead to draft, default 3 |

### 3.6 Turn it on
1. `/admin/content/brand/settings`: fill in the brand voice, website and hashtags; add a few academy facts; turn on
   a network and pick its days and time.
2. Run the `content-brand` workflow by hand with `brand-draft` to get the first drafts now.
3. Review on `/admin/content/brand` and approve.

## 4. Limits and costs

- **Cost: none.** GitHub Actions (public repo), the free model setup from C1, Supabase free storage (files deleted
  after posting), LinkedIn and Instagram APIs.
- Instagram allows 100 API posts per account per day; this posts at most once a day per network.
- LinkedIn's commentary limit used here is 3,000 characters with 5 hashtags at most; Instagram's caption limit is
  2,200 characters, our cap is 10 hashtags. Instagram doesn't make links clickable, so links are taken out of
  captions ("link in bio").
- The publish run is every 15 minutes, so a post can go out up to 15 minutes after its time (GitHub may delay
  scheduled runs further at busy times).
- Images are one branded template (4:5 portrait). Carousels, Reels and video for these agents are not in this stage;
  Reels from AI news are stage C2.

## 5. Open points for Rishi

1. LinkedIn: post as your **personal profile** now, or wait for LinkedIn's approval to post as the **company page**?
2. Posting days and times: the defaults above, or others?
3. Keep auto-approve off (recommended) or turn it on after a trial period?

## 6. Sources (checked 2026-12-19)

- LinkedIn, [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11) (endpoint, headers, author URNs, permissions, `x-restli-id`)
- LinkedIn, [little text format](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format?view=li-lms-2026-03) (reserved characters to escape)
- LinkedIn, [Images API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-10&tabs=http)
- LinkedIn, [Share on LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin) (self-serve `w_member_social`)
- Meta, [Content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) (image containers, JPEG only, status codes, publishing limit)
