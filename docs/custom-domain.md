# The academy's own domain

_Updated 2026-12-22, 1:45 PM IST. Production runs on Vercel Hobby (project `ai-academy-prod`), so sections 1 and 2
are the current plan. Nothing has been bought yet: buying is Rishi's yes. The Cloud Run route further down is parked
with Cloud Run._

## 1. Which domain

Checked 2026-12-22 on Cloudflare's registrar (the sagebold99 Cloudflare account) and on Vercel Domains. Prices are
per year in US dollars; Cloudflare sells at cost with no markup.

| Domain | Free? | Cloudflare: first year / renewal | Vercel: first year / renewal | Note |
|---|---|---|---|---|
| **shipaiacademy.com** | Yes | **11.17 / 11.17** | 11.90 / 11.90 | Recommended. Same name as the growth plan; `.com` is what people type |
| buildaiacademy.com | Yes | 11.17 / 11.17 | 11.90 / 11.90 | Plainer, broader name |
| learnshipai.com | Yes | 11.17 / 11.17 | 11.90 / 11.90 | Short, but "learn" first |
| boldsageacademy.com | Yes | 11.17 / 11.17 | 11.90 / 11.90 | Matches the Boldsage organization name |
| shipaiacademy.dev | Yes | 8.20 / 12.20 | 9.99 / 13.00 | Cheapest first year; reads as a developer site |
| shipai.academy | Yes | 42.20 / 42.20 | 21.99 / 44.00 | Short, but about 4 times the yearly cost |
| shipaiacademy.io | Yes | 32.00 / 50.00 | 14.99 / 66.70 | Renewal is expensive |
| shipai.dev, aiacademyhq.com | Taken | | | |

`.in` names can't be bought at Cloudflare or Vercel (neither sells `.in`). If a `.in` is wanted later, buy it at
another registrar and forward it to the `.com`.

**Why Cloudflare:** lowest renewal price, the account already exists under sagebold99, DNS is free and stays there
(Cloudflare's registrar keeps DNS on Cloudflare), Email Routing gives a free `support@` address that forwards to Gmail,
and Resend's records go in the same place. Vercel's own registrar is 0.73 a year dearer and puts DNS on Vercel.

A custom domain works on Vercel Hobby at no cost. Hobby stays non-commercial, so the domain doesn't change that: a
paid host is still needed before real payments.

## 2. Connect it to production on Vercel (after it is bought)

1. **Add to the project.** Vercel > `ai-academy-prod` > Settings > Domains > Add `shipaiacademy.com` (and
   `www.shipaiacademy.com`, set to redirect to the main name). Claude can do this with the Vercel connector on
   Rishi's word.
2. **DNS in Cloudflare.** Vercel shows the records it wants (an `A` record for the main name and a `CNAME` for `www`,
   with project-specific values). Add exactly those in Cloudflare > the domain > DNS, with the proxy **off** (grey
   cloud, "DNS only") so Vercel can issue the certificate. Claude can add them with the Cloudflare connector on
   Rishi's word.
3. **Check.** Vercel shows "Valid Configuration"; `https://shipaiacademy.com/api/health` answers `{"ok":true}`.
4. **Point the app at it.** Vercel variable `NEXT_PUBLIC_SITE_URL` = `https://shipaiacademy.com` (production), then
   redeploy. Supabase > ai-academy-prod > Authentication > URL Configuration: Site URL `https://shipaiacademy.com`;
   keep `https://ai-academy-prod.vercel.app/**` and add `https://shipaiacademy.com/**` under Redirect URLs. GitHub
   variable `ACADEMY_SITE_URL` to the same address.
5. **Email.** Cloudflare > Email > Email Routing: `support@shipaiacademy.com` → the sagebold99 Gmail. Resend: add
   the domain, put its DNS records in Cloudflare, then switch Supabase's custom SMTP from Gmail to Resend (host
   `smtp.resend.com`, port `465`, username `resend`, password = a Resend API key, sender
   `noreply@shipaiacademy.com`). Resend free: 100 emails a day, 3,000 a month.
6. **Social sign-in apps** (if made before the domain): add the new address as an authorized origin or homepage. The
   Supabase callback address doesn't change.

The rest of this page is the earlier Cloud Run plan, parked until a paid host is needed.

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
