# Policy pages: terms, privacy, refunds, contact

_Status: drafted 2026-12-24 (branch `feat/policy-pages`), waiting for Rishi's review. Rishi asked for them on
2026-12-24 ("Draft the pages") because Cashfree reviews these pages before it activates an account (see
[cashfree.md](cashfree.md)). This closes item G2 in [SETUP-CHECKLIST.md](SETUP-CHECKLIST.md) once reviewed._

| Page | Path | File |
| --- | --- | --- |
| Terms of use | `/terms` | `apps/web/src/app/(site)/terms/page.tsx` |
| Privacy policy | `/privacy` | `apps/web/src/app/(site)/privacy/page.tsx` |
| Refund and cancellation policy (includes delivery) | `/refunds` | `apps/web/src/app/(site)/refunds/page.tsx` |
| Contact us (and grievance officer) | `/contact` | `apps/web/src/app/(site)/contact/page.tsx` |

All four are linked in the site footer. Checkout says that buying a course means accepting the terms and the
refund policy. The last-updated date is `POLICIES_UPDATED` in `apps/web/src/lib/legal.ts`; change it whenever the
wording changes.

## Business details (Rishi fills these in Vercel)

The pages read the business details from server env vars in the Vercel project (not secrets). Anything unset is left
out, so no page shows a placeholder. The pages read them when each page is requested (since 2026-12-24, branch `fix/policy-pages-runtime`), so after changing them a redeploy of the current build is enough. Before that fix, the page HTML kept the defaults from build time even after a redeploy.

| Variable | Shown as | Example |
| --- | --- | --- |
| `LEGAL_NAME` | The business that runs AI Academy (default "AI Academy") | your name as sole proprietor, or the registered business name |
| `LEGAL_ADDRESS` | Address on terms and contact pages | full postal address |
| `SUPPORT_EMAIL` | Support and grievance email | a mailbox you read |
| `SUPPORT_PHONE` | Support phone | `+91 …` |
| `GRIEVANCE_OFFICER` | Name on the grievance section (section hidden if unset) | your name |
| `JURISDICTION_CITY` | "the courts at {city}, India" (default "the courts in India") | your city |

Cashfree's reviewers usually expect a real email, phone and address on the contact page.

## Choices in the draft that are Rishi's to confirm

These are proposals, not decisions. Change them in the page files before merging if they don't fit.

- **Refunds (decided by Rishi, 2026-12-24 and 25):** course fees are non-refundable. Money still goes back for a
  duplicate or wrong charge, a payment with no course access, or where the law requires it. The checkout says so next
  to the button, and Ada's help article (`apps/web/src/lib/ada/knowledge.ts`) says the same: change them together.
  Have a lawyer or CA read this before real sales. (`/refunds`)
- **Course retirement:** paid access lasts while the course is offered, with at least 60 days' notice before a paid
  course is retired. (`/terms`)
- **Liability cap:** the amount paid for the course concerned. (`/terms`)
- **Reply times:** 2 working days for support; grievances acknowledged within 48 hours and resolved within 30 days.
- **Data retention:** invoices and payment records 8 years (Indian tax law); other data deleted or anonymised within
  90 days of an account-closing request; certificates stay verifiable unless the learner asks to cancel them.
- **Soft-skills check:** answers and results deleted on request or after 12 months; adults only
  ([career-skills.md](career-skills.md)). (`/privacy`)
- **Under-18s:** adults only, or with a parent or guardian's consent.

## What the privacy page says about services (checked against the code on 2026-12-24)

Supabase (database), Vercel (website), Cashfree and Razorpay (payments; they get name, email, phone and amount),
Gmail SMTP (emails), Cloudflare AI Gateway and the model providers behind the LLM hub (AI tutor: the question,
course and lesson text are sent; the tutor prompt carries no name or email, see `packages/shared/src/tutor.ts`).
Cookies and measurement (2026-12-27, [marketing-tracking.md](marketing-tracking.md)): visits may be counted with
Cloudflare Web Analytics, which uses no cookies; Google and Meta advertising cookies are set only after a visitor
presses Allow on the cookie notice, and both are off until their ids are set in Vercel. Public data: certificate pages (name, course, score) and course
leaderboards. Update this list and the page if a service is added.

This is a plain-language draft, not legal advice. Having a lawyer or CA read it before real sales is worth it.

## Values set (2026-12-24, on Rishi's message)

`LEGAL_NAME` Boldsage Pvt Ltd, `LEGAL_ADDRESS` Green Park, Lohegaon, Pune, `SUPPORT_PHONE` +91 8237989947,
`GRIEVANCE_OFFICER` Rishi P, `JURISDICTION_CITY` Pune, in both Vercel projects. `SUPPORT_EMAIL` is not set yet: it
waits for the support mailbox on shipaiacademy.com.
