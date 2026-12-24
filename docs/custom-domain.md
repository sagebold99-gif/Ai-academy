# The academy's own domain

_Updated 2026-12-24, 11:50 PM IST. **shipaiacademy.com is live.** The site, the LLM hub, business mail (Zoho) and app
mail (Resend) all run on it, on free plans. The domain itself is the only paid item._

## What is live

| Piece | Where | Notes |
|---|---|---|
| Domain | Namecheap (sagebold99 account) | Bought 2026-12-24, renews 2027-12-24 at about $19.98, auto-renew on, WHOIS privacy on |
| DNS | Cloudflare Free (sagebold99 account), zone `shipaiacademy.com` | Namecheap nameservers set to `piers.ns.cloudflare.com` and `sandy.ns.cloudflare.com`. SSL mode Full (strict) |
| Website | Vercel `ai-academy-prod` | `shipaiacademy.com` is the main address; `www` redirects to it; `ai-academy-prod.vercel.app` still works. Vercel issues and renews the certificates |
| LLM hub | Cloudflare Worker `llm-hub-dashboard` | `https://hub.shipaiacademy.com` (custom domain on the Worker). The old `*.workers.dev` address still works |
| Business mail | Zoho Mail Forever Free (India data centre, mailadmin.zoho.in) | One mailbox `rishi@shipaiacademy.com` (super admin) with aliases `hello@`, `support@`, `billing@`, `noreply@`, `student@`, `instructor@`, `admin-test@` |
| App mail | Resend free (sagebold99 account, region Ireland) | Sends as `noreply@shipaiacademy.com` for sign-in codes (Supabase SMTP) and app emails (GitHub job) |

### DNS records in Cloudflare (all "DNS only", grey cloud)

| Type | Name | Value | For |
|---|---|---|---|
| A | `@` | `216.198.79.1` and `64.29.17.1` | Vercel |
| CNAME | `www` | the project-specific `*.vercel-dns-017.com` name Vercel shows | Vercel |
| AAAA | `hub` | `100::` (proxied, made by the Worker custom domain) | LLM hub |
| MX | `@` | `mx.zoho.in` 10, `mx2.zoho.in` 20, `mx3.zoho.in` 50 | Zoho incoming mail |
| TXT | `@` | `v=spf1 include:zohomail.in ~all` | SPF for Zoho |
| TXT | `@` | `zoho-verification=...` | Zoho domain check |
| TXT | `zmail._domainkey` | Zoho's DKIM key | DKIM for Zoho |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:rishi@shipaiacademy.com` | DMARC, report-only for now |
| TXT | `resend._domainkey` | Resend's DKIM key | DKIM for Resend |
| CNAME | `send` | `send.forge.rmta.net` | Resend sending (SPF and bounces on the `send` subdomain) |
| CNAME | `rsend` | `rsend-euw1.forge.rmta.net` | Resend sending |

Resend's optional receiving MX was **not** added: Zoho owns incoming mail for the root domain, and a second MX would
split it.

### App settings that point at the domain

- Vercel `ai-academy-prod`: `NEXT_PUBLIC_SITE_URL=https://shipaiacademy.com`, `TUTOR_HUB_URL=https://hub.shipaiacademy.com/v1`.
- Supabase `ai-academy-prod` > Authentication > URL Configuration: Site URL `https://shipaiacademy.com`, with
  `https://shipaiacademy.com/**` and the old `https://ai-academy-prod.vercel.app/**` under Redirect URLs (set by Rishi).
- Supabase > Authentication > SMTP: `smtp.resend.com`, port 465, user `resend`, password = a Resend API key, sender
  `AI Academy <noreply@shipaiacademy.com>` (set by Rishi).
- GitHub secret `RESEND_API_KEY` and variable `EMAIL_FROM=AI Academy <noreply@shipaiacademy.com>` for the notify-email job.
- Google OAuth client for the hub: `https://hub.shipaiacademy.com/auth/callback` added as a redirect URI.
- Still on the old address: GitHub variable `ACADEMY_SITE_URL` (change it to `https://shipaiacademy.com`).

### Tests on 2026-12-24

- `https://shipaiacademy.com` and `https://www.shipaiacademy.com` load the site over HTTPS.
- `https://hub.shipaiacademy.com/auth/login` reaches Google's account chooser with no redirect error.
- Mail from Gmail to all 7 Zoho addresses arrived. Mail from `rishi@` to Gmail landed in the inbox with SPF, DKIM and
  DMARC all passing.
- A sign-in code sent through Resend to the test student reached the Gmail inbox from `noreply@shipaiacademy.com`
  within 25 seconds, and the code signed in.

### Free-plan limits and things to watch

- **Renewal price:** Namecheap renews `.com` at about $19.98 a year, against $11.17 at Cloudflare's registrar. Moving
  the domain to Cloudflare is allowed 60 days after purchase (from about 2027-02-22) and adds a year.
- **Zoho free:** 5 users, 5 GB each, one domain, web and mobile apps only. No IMAP, POP, SMTP or automatic forwarding,
  so an app can't send or read through Zoho. Codes sent to Zoho addresses can't be read by Claude.
- **Resend free:** 100 emails a day and 3,000 a month, shared by sign-in codes and app emails. One domain.
- **DMARC** is `p=none` (reports only). Move to `p=quarantine` after a few weeks of clean reports.
- **Vercel Hobby** is for non-commercial use; a paid host is still needed before real sales.
- **Cloudflare SSL** is Full (strict). Keep the Vercel records grey-clouded, or certificates can't renew.

## Parked: in front of Cloud Run

_How a domain bought for AI Academy reaches the web app on Cloud Run in Mumbai (`asia-south1`). Last updated
2026-12-20. Nothing here has been bought or set up yet: every account, purchase and DNS change is Rishi's step._

### Why a Cloudflare Worker

Three simpler routes don't work for this app (each checked on the provider's own docs on 2026-12-20):

| Route | Why not |
|---|---|
| Cloud Run domain mapping | Not offered in `asia-south1`, and still Preview where it is offered. |
| Cloudflare DNS record proxied straight to `*.run.app` | Google routes on the Host header, and only Cloudflare Enterprise can rewrite it (Origin Rules). |
| Firebase Hosting rewrite to Cloud Run | Firebase strips every cookie except `__session`, which breaks Supabase sign-in cookies. |

So a small Worker (`deploy/cloudflare-worker/`) receives each request on the domain and forwards it to the Cloud Run
address with the method, body and cookies unchanged. It adds `x-forwarded-host` (Next.js checks server actions
against it, and the affiliate page builds links from it), rewrites redirects that name the `run.app` address back to
the domain, and sends `www` and any second domain (for example the `.in`) to the one main domain with a 301.

Cost: Workers Free covers 100,000 requests a day. The other working route is Google's global external Application
Load Balancer with a serverless network endpoint group: about $0.025 an hour per forwarding rule (around ₹1,990 a
month with GST), a Google-managed certificate, more setup. Switch to it if the site outgrows the Worker's free limit
or Cloudflare.

The web app also lists the host of `NEXT_PUBLIC_SITE_URL` in `experimental.serverActions.allowedOrigins`
(`apps/web/next.config.ts`), so server actions keep working even if a proxy rewrites `x-forwarded-host`. That value is
baked in at build time, so rebuild (re-run the Cloud Run deploy) after changing the site URL.

### Setup (Rishi), once the domain is bought

Assumes the main domain is `shipaiacademy.com`, registered on Cloudflare (so its DNS is already there), and the
first Cloud Run deploy has passed its health check on the `run.app` address. Replace the names with the ones you
bought.

1. **Second domain (optional).** If you also own `shipaiacademy.in` elsewhere, add it as a site in the same
   Cloudflare account (Free plan) and set its nameservers at its registrar to the two Cloudflare shows.
2. **Remove old records.** In Cloudflare DNS, delete any `A`, `AAAA` or `CNAME` record on `shipaiacademy.com`,
   `www`, and the `.in` names. Leave `MX` and `TXT` (email) records alone. A Worker custom domain can't be added
   where a record already exists.
3. **Deploy the Worker.** Either way works:
   - **Dashboard:** Workers & Pages → Create → start from Hello World → name it `ai-academy-domain` → Deploy →
     Edit code → replace the code with `deploy/cloudflare-worker/src/index.js` → Deploy. Then Settings →
     Variables: add `ORIGIN_URL` = `https://ai-academy-web-395335161231.asia-south1.run.app` and
     `CANONICAL_HOST` = `shipaiacademy.com` (plain text, not secrets). Then Settings → Domains & Routes → Add →
     Custom domain, once each for `shipaiacademy.com`, `www.shipaiacademy.com`, and the `.in` names if you have
     them. Menu names may differ slightly.
   - **Command line (Cloud Shell or your computer):** in `deploy/cloudflare-worker/`, edit the hosts in
     `wrangler.jsonc`, then `npx wrangler login` and `npx wrangler deploy`.
4. **Check it.** `https://shipaiacademy.com/api/health` answers like the `run.app` address does, and
   `https://www.shipaiacademy.com/` redirects to `https://shipaiacademy.com/`.
5. **Point the app at the domain.**
   - GitHub variable `NEXT_PUBLIC_SITE_URL` = `https://shipaiacademy.com` (and `EMAIL_FROM` once Resend has
     verified the domain), then Actions → Deploy to Cloud Run → Run workflow.
   - `ai-academy-prod` → Authentication → URL Configuration: Site URL `https://shipaiacademy.com`; keep the
     `run.app` address in the redirect URLs and add `https://shipaiacademy.com/**`.
   - Supabase custom SMTP with Resend, and the `resend-api-key` secret, as in `docs/cloud-run.md`.
6. **Smoke test** with `scripts/smoke-test.sh https://shipaiacademy.com` once that script is on `main` (PR #38).

Claude can check steps 4 to 6 from the outside once they're done.

### Day to day

- The Worker needs no change on deploys: it always forwards to the same Cloud Run address.
- If the Cloud Run address ever changes, update `ORIGIN_URL` on the Worker.
- Roll back the Worker from its Deployments tab in Cloudflare; roll back the app as in `docs/cloud-run.md`.
- Tests: `node --test deploy/cloudflare-worker/index.test.mjs` (Node 22, no install needed).
