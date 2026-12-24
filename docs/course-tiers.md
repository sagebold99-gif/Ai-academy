# Two tiers per course: self-paced and live cohort

_Added 2026-12-24 (Rishi picked "Two tiers per course" from the pricing options after the market gap report).
Migration `supabase/migrations/20261226300000_course_tiers.sql`, tests `supabase/tests/95_course_tiers_test.sql`._

A course can now be sold two ways. Nothing changes for a course until its editor adds a cohort price.

| | Self-paced | Live cohort |
|---|---|---|
| Price | `courses.price_paise` (the existing price field, now called "Self-paced price") | `courses.cohort_price_paise`; empty means no cohort tier |
| Lessons, labs, quizzes, exams, certificate | Yes | Yes |
| AI tutor and course discussion | Yes | Yes |
| Live classes marked "Everyone enrolled" | Yes | Yes |
| Live classes marked "Live cohort only" | Listed, no link or recording | Yes |
| 1:1 sessions (capstone review, mock interview, resume review, career chat, doubt session) | No | Yes |

## Setting it up

1. Course builder > course > Details: set the self-paced price in the main form.
2. Same page, "Live cohort tier": the cohort price, and optionally the start date, a seat cap and one or two lines on
   what the cohort includes. Leave the price empty to sell self-paced only.
3. Course builder > course > Live: schedule the cohort's classes with "Live cohort only".

## How buying works

- The course page shows both tiers with "Buy self-paced" and "Join the live cohort". The cohort checkout is
  `/checkout/<course>?tier=cohort`; coupons work on either tier.
- A cohort order's invoice line reads "<course> (live cohort)". Paying enrolls the learner with `tier = 'cohort'`.
- Seats: cohort enrollments plus other people's open cohort orders (inside their payment window) hold a seat. When
  the cohort is full, cohort checkout stops and self-paced stays on sale.
- Someone who already has the self-paced course is pointed to the Help page to move to the cohort. Moving them is a
  manual step for now (a coupon for the difference, or an admin change).
- Paid checkout of either tier still waits for the seller GSTIN and state (Admin > Billing).

## On production

Merged as #93 and applied to `ai-academy-prod` on 2026-12-24 (Rishi: "Apply after merge"). The migration was first
numbered 20261226200000, the same version as `20261226200000_ops_r4_stop_switch.sql`; it was renamed to 20261226300000
so the two don't collide in `supabase_migrations.schema_migrations`.

What's left is setting the prices (step "Setting it up" above). The current price of each paid course stays as its
self-paced price until you change it.
