# Launch costs, storage and requirements

_Status: plan for review. Prices checked on each provider's own pricing page on 2026-12-19. Last updated 2026-12-19._
_US dollar prices are converted at about ₹92 per US$ (Bank of England rate, 17 Dec 2026). Card charges in dollars can
carry your bank's foreign-currency markup. Indian prices exclude 18% GST unless they say otherwise._

Nothing in this document has been bought or signed up for. Every item is Rishi's to buy.

## 1. Summary

- **Storage is small.** The code stores no files today: course videos are YouTube links, certificates and invoices are
  web pages printed from the browser, and assignments are submitted as links. The database grows by about
  0.2 to 0.3 MB per learner.
- **The size that matters is video.** While videos stay on YouTube (unlisted), video costs ₹0. Hosting paid videos
  yourself is the one choice that turns storage and bandwidth into a real bill (section 3.4).
- **Why pay at all:** Supabase Free has no backups and pauses a project after a week without activity, and Vercel
  Hobby is for non-commercial use only. Both have to change before real learners pay.
- **Recommended lean launch: about ₹3,400 a month** (₹3,800 once the server's first-term price ends), plus
  Razorpay's 2% + GST on each sale. Details in section 5.

## 2. What the app stores today (from the code)

| Data | Where it lives | Grows with |
|---|---|---|
| Users, roles, profiles, audit log | Supabase Postgres + Auth | learners |
| Courses, lessons (markdown), quizzes, exams | Postgres | courses (fixed size) |
| Enrolments, lesson progress, quiz and exam attempts, assignment links | Postgres | learners × lessons |
| Orders, GST invoices, credit notes, payment events | Postgres (invoices are pages, no PDF files) | sales |
| Certificates | Postgres row + public `/certificates/<code>` page (no PDF files) | completions |
| Referrals, commissions, payouts | Postgres | affiliates |
| Email queue (`notify.outbox`), rate-limit counters | Postgres | activity |
| Course videos | **YouTube (unlisted)** or any direct video link | nothing on our side |
| Live classes | Meet, Zoom, Jitsi or YouTube Live links | nothing on our side |
| Content engine news (PR #6) | Postgres `content` schema | about 50 to 150 articles a day |
| Reels videos (plan in PR #4) | Supabase Storage bucket, deleted 7 days after posting | 1 to 3 videos a day |

Measured on `ai-academy-dev` today: **12 MB database, 0 files, 0 storage buckets** (almost all of the 12 MB is
Supabase's own tables).

## 3. Estimates for 100, 1,000 and 10,000 learners

### Assumptions

- Each learner takes about 3 courses of 40 lessons, makes about 30 quiz attempts, 3 exams, 10 assignment
  submissions and 3 orders a year, and gets 5 to 10 emails a month (sign-in links, receipts, reminders).
- Course catalogue: about 20 courses, 20 to 30 MB of lesson text and questions.
- An active learner opens the site about 30 times a month at about 2 MB per visit (pages, scripts, images; video
  not included).
- If you host video yourself: a learner watches about 10 hours a month at 720p (about 0.5 GB an hour).

### 3.1 Database (Postgres)

| Learners | Learner data | With catalogue and Supabase tables | Fits Supabase Free (500 MB)? | Fits Supabase Pro (8 GB)? |
|---|---|---|---|---|
| 100 | 20 to 30 MB | **about 70 MB** | Yes | Yes |
| 1,000 | 200 to 300 MB | **about 350 MB** | Only just | Yes |
| 10,000 | 2 to 3 GB | **about 3 GB** | No | Yes |

Two things to keep in check: the content engine's news table (up to about 100 MB a year if never cleaned) and the
email queue. A monthly clean-up of news older than 90 days and sent emails older than 90 days keeps both small.

### 3.2 File storage

| What | 100 learners | 1,000 | 10,000 |
|---|---|---|---|
| Course images and thumbnails | 50 MB | 100 MB | 200 MB |
| Reels videos (rolling 7 days) | 0.5 GB | 0.5 GB | 0.5 GB |
| Profile photos (not built yet) | 5 MB | 50 MB | 0.5 GB |
| Assignment file uploads (not built yet; links today) | 1 GB | 10 GB | 100 GB |
| **Total without uploads** | **under 1 GB** | **under 1 GB** | **about 1.2 GB** |

Recommendation: keep assignment submissions as links (GitHub, Google Drive, Colab) or cap uploads at 5 MB, because
uploads are the only thing that makes file storage grow fast.

### 3.3 Bandwidth

| Learners | Web pages a month | Supabase data a month | Emails a month |
|---|---|---|---|
| 100 | about 6 GB | about 2 GB | 500 to 1,000 |
| 1,000 | about 60 GB | about 20 GB | 5,000 to 10,000 |
| 10,000 | about 600 GB | about 200 GB | 50,000 to 100,000 |

Supabase Free includes 5 GB of data out a month, Pro includes 250 GB. A small Indian server includes 4 TB or more.

### 3.4 Video, if you move off YouTube

Only needed when paid course videos must not be shareable. Example with Bunny Stream (pay per use):

| Learners | Video watched a month | Delivery cost (Asia standard, $0.03/GB) | Delivery cost (volume network, $0.005/GB) |
|---|---|---|---|
| 100 | 0.5 TB | about ₹1,400 | about ₹230 |
| 1,000 | 5 TB | about ₹13,800 | about ₹2,300 |
| 10,000 | 50 TB | about ₹1,38,000 | about ₹23,000 |

Storing a 50-hour course library costs under ₹100 a month there. Video delivery is the one cost that grows with
learners, so stay on YouTube unlisted until paid videos need protection, then decide.

## 4. What to buy or set up

When: **Now** = cheap or slow to get, do before launch work; **Launch** = before the first paying learner;
**Later** = when a feature or size needs it.

| # | Item | Why the app needs it | When | Option and price (checked 2026-12-19) |
|---|---|---|---|---|
| 1 | **Domain** | Real address for the site, sign-in emails, Razorpay, certificates | Now | `.in`: Hostinger ₹899 a year at renewal (first year ₹1 on a 3-year term, ₹1,799 paid upfront), + GST. `.com`: Cloudflare Registrar $11.17 a year, same at renewal (about ₹1,030). Buy both and redirect one to the other, about ₹2,100 a year. |
| 2 | **DNS and CDN in front of the site** | Fast pages in India, hides the server, free SSL | Now | Cloudflare Free plan, ₹0 |
| 3 | **Business email** (hello@, support@) | Contact address for learners and Razorpay | Now | Zoho Mail Forever Free: up to 5 users, 5 GB each, one domain, ₹0 (no IMAP). Mail Lite ₹59 per user a month, billed yearly, if you need IMAP. |
| 4 | **Transactional email sender** | Sign-in links and app emails from your own domain; Supabase's built-in sender is for testing only | Now (before inviting real users) | Resend Free: 3,000 emails a month, 100 a day, ₹0. Resend Pro $20 a month (about ₹1,840) for 50,000, once you pass 100 a day. |
| 5 | **Server (VPS)** | Runs the web app, the notifications service (a long-running process that Vercel can't host) and later the content worker. The Docker + Caddy deploy path in `docs/deploy.md` targets this. | Launch | MilesWeb SM-L2 (India): 2 vCPU, 8 GB RAM, 100 GB NVMe, 8 TB transfer, ₹799 a month at first, ₹1,149 at renewal, + GST. SM-L1 (1 vCPU, 4 GB) is ₹599 / ₹949. |
| 6 | **Supabase Pro** | Daily backups kept 7 days, never paused, 8 GB database, 100 GB files, 250 GB data out | Launch | $25 a month (about ₹2,300) for the organisation, includes one Micro compute. Each extra project in a Pro organisation costs from $10 a month, so keep `ai-academy-dev` in a separate free organisation. |
| 7 | **SSL certificate** | HTTPS | Launch | ₹0: Caddy gets Let's Encrypt certificates automatically; Cloudflare also covers it |
| 8 | **Razorpay live account** | Real payments | Start KYC now (free, takes days) | No setup or yearly fee. 2% per payment for UPI, cards, netbanking and wallets; 3% for Amex, Diners, corporate and international cards; 18% GST on the fee (so 2.36% in all). A ₹199 KYC processing fee may apply. Needs personal PAN, Aadhaar, bank account and business name; GST is optional. Review takes about 3 to 4 business days after video KYC. |
| 9 | **Error monitoring** | See crashes before learners report them | Launch | Sentry Developer, ₹0 (1 user, 5,000 errors). Team $26 a month billed yearly if needed. |
| 10 | **Uptime checks** | Alert when the site is down | Launch | UptimeRobot Free, ₹0 (50 checks every 5 minutes, commercial use allowed) |
| 11 | **Off-site backups** | A second copy outside Supabase, and a restore drill | Launch | Weekly database dump to Cloudflare R2: first 10 GB free, then $0.0185 per GB a month, no download fees. Skip Supabase point-in-time recovery ($100 a month) for now. |
| 12 | **Video hosting** | Protected paid videos | Later | YouTube unlisted ₹0 now; Bunny Stream pay per use later (section 3.4) |
| 13 | **WhatsApp messages** | Reminders on WhatsApp (code is a stub today) | Later | Meta charges per message by type; utility messages inside a 24-hour customer chat window are free. Needs a WhatsApp Business account and approved templates. |
| 14 | **Bigger plans** | Growth | Later | At about 1,000 learners: Resend Pro. At about 10,000: a larger Supabase compute and a bigger server (MilesWeb SM-L3: 4 vCPU, 16 GB, ₹1,099 at first, ₹2,349 at renewal). |

Not needed: Vercel Pro ($20 a month for one seat, about ₹1,840) if you use the server, because the server path costs
less and also runs the notifications service. Keep Vercel Hobby only as the free test site.

## 5. Recommended lean launch setup

| Item | Monthly cost |
|---|---|
| MilesWeb SM-L2 server | ₹943 with GST (₹1,356 at renewal) |
| Supabase Pro | about ₹2,300 |
| Domains (.in + .com, yearly cost spread over 12 months) | about ₹180 |
| Cloudflare, Let's Encrypt SSL, Zoho Mail Free, Resend Free, Sentry, UptimeRobot, R2, YouTube | ₹0 |
| **Total** | **about ₹3,400 a month (about ₹3,800 after renewal)** |
| Razorpay | 2.36% of each sale, no fixed fee |

As it grows: about ₹5,600 a month at 1,000 learners (adds Resend Pro), and roughly ₹10,000 to ₹15,000 a month at
10,000 learners before any self-hosted video.

### Order to buy

1. **Domain** (check the name is free as both `.in` and `.com` first).
2. **Cloudflare DNS, Zoho Mail Free and Resend Free** on the domain, then switch Supabase Auth emails to Resend.
3. **Start Razorpay KYC** (free; runs in parallel).
4. **Server and Supabase Pro** a week before real learners, then point the domain at the server.

## 6. Other requirements to plan for

These are not purchases, but launch depends on them. Check tax and legal points with a CA or lawyer.

| Area | What it means here | When |
|---|---|---|
| **Policy pages** | Terms of use, privacy policy, refund and cancellation policy, contact page with a real address, phone and email, and clear prices. Razorpay no longer checks these at onboarding, but learners, banks and India's e-commerce consumer rules expect them, including a named grievance officer. | Before launch |
| **GST** | Registration is required once yearly turnover from services passes ₹20 lakh (₹10 lakh in a few north-eastern states); selling to other states has its own relief rules. The invoice pages need the seller name, GSTIN (if any) and state, which are still to be filled in. | Decide before launch |
| **Data privacy (DPDP Act)** | Consent notices, security safeguards, breach reporting, data deletion and verified parental consent for learners under 18 come into force in May 2027. Plan a consent notice at sign-up, an account deletion path and a breach plan. | Before May 2027 |
| **Learners under 18** | If school students can enrol, parental consent is needed (see above). | Decide before launch |
| **Affiliate payouts** | Commissions paid to affiliates may need tax deducted at source above set limits; ask the CA. | Before turning on payouts |
| **Account security** | Two-step sign-in on GitHub, Supabase, the registrar, the server host, Razorpay and email. Turn on Supabase's leaked-password check. | Now |
| **Production database** | `ai-academy-prod` gets the migrations, the admin bootstrap and the auth settings; dev migrations 000500 to 000800 are still waiting. | Launch |
| **Content rights** | Your own course videos and text, Pexels credits for Reels, and the Remotion licence if the company has more than 3 people. | Before publishing |
| **Support** | A support inbox and a response time stated on the site. | Launch |
| **Name and brand** | Check that the academy's name isn't someone else's trademark before buying the domain; a trademark filing can come later. | Now |

## 7. Sources (providers' own pages, checked 2026-12-19)

Supabase pricing; Vercel Pro plan docs; Resend pricing; Razorpay pricing, pricing explainer blog (updated
2026-12-16), account activation and FAQ docs; Hostinger `.in` domain page; Porkbun's `.com` price comparison
(lists Cloudflare Registrar); MilesWeb VPS price page; Hetzner Singapore page (CPX12 €15.99 a month, more than
MilesWeb); Zoho Mail pricing (India); Bunny Stream pricing docs; Cloudflare R2 pricing docs; Sentry pricing;
UptimeRobot help centre; Meta WhatsApp Business Platform pricing docs; Razorpay's GST registration guide
(2026-12-16); Taxmann summary of the DPDP Rules 2025 timeline.

Prices change; re-check each one on the day you buy.
