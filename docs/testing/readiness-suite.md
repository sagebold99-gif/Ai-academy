# Readiness suite: what is still missing before AI Academy is fully up

_Added 2026-12-24 for Rishi's ask: "plan a testing suite to find out what all services are remaining to fully make
AI Academy up". The latest results are in [readiness-2026-12-24.md](readiness-2026-12-24.md)._

## 1. What it is

`scripts/readiness/readiness.mjs` checks every service the academy depends on and gives each check one result:

| Result | Meaning |
|---|---|
| PASS | working |
| FAIL | should work and doesn't (a bug or an outage) |
| TODO | not switched on yet (a key, an account, a purchase or a decision is missing) |
| SKIP | could not check (the setting that lets the suite look is not given) |
| INFO | a number worth knowing |

It is **read only**: GET requests to public pages and read-only APIs, and SELECT queries inside a read-only
transaction (`default_transaction_read_only=on` and `begin read only`). It never signs in, submits a form, pays,
calls a model, sends an email or posts anything. The database query refuses any statement that is not a SELECT.

## 2. What it checks

| Area | Checks | Needs |
|---|---|---|
| Website | pages answer, health endpoint, security headers, TLS certificate days left, home page speed | nothing |
| Courses | every public course page opens, no `[TEST]` course is public, exams published, cohort price and start date set | nothing / database |
| Sign-in | email sign-in on, sign-ups open, Google / GitHub / LinkedIn on; custom SMTP, email rate limit, Site URL | publishable key / `SUPABASE_ACCESS_TOKEN` |
| Payments | checkout asks visitors to sign in, Cashfree and Razorpay webhook addresses exist, business details, paid checkout open, Cashfree keys | nothing / database / Vercel |
| LLM hub | dashboard answers, refuses calls without a key, an app key lists models (no model call), private route answered in the last 7 hours, instant tutor on | nothing / `READINESS_HUB_KEY` / database |
| Operations | the clock's public probe, and every health check of `ops.health_eval()` (clock, GitHub starts, private route, help desk, tutor, emails, news, agents, backup, restore) | nothing / database |
| Agents | superadmin, stop switch, agents on and off, agents on that never succeeded, Telegram desk, digest, the latest run of each agent workflow | database / `GITHUB_TOKEN` |
| Email | app emails sent and none gave up; with a domain: MX, SPF, DKIM, DMARC | database / `READINESS_DOMAIN` |
| Social | LinkedIn, Instagram, YouTube switched on; the latest run of the posting workflows | database / `GITHUB_TOKEN` |
| Backups, Database | latest backup run, migrations applied, production and test migration workflows | `GITHUB_TOKEN` / database |
| Domain | registered and delegated, apex and `www` point at Vercel, site answers over HTTPS on it, attached in Vercel | `READINESS_DOMAIN` / Vercel |
| Legal, Launch | policy pages, support email and phone shown, `LEGAL_*` variables, robots.txt, sitemap, `ALLOW_INDEXING` | nothing / Vercel |
| Hosting | Vercel variable names (never values), latest production deployment, plan allows commercial use | `VERCEL_TOKEN` |

## 3. How to run it

**In GitHub** (workflow `readiness`): Actions > readiness > Run workflow. It also runs every Monday at 09:00 IST
and on any pull request that changes the suite. The report is on the run's summary page and as an artifact.

Optional settings, all under https://github.com/sagebold99-gif/Ai-academy/settings (Secrets and variables > Actions).
Each one lets the suite check more; without it that group shows SKIP, never FAIL.

| Kind | Name | Lets the suite check | How to get it |
|---|---|---|---|
| variable | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | which sign-in methods are on | already used by other workflows (public values) |
| secret | `READINESS_DATABASE_URL` | all database checks | the read-only login below |
| secret | `SUPABASE_ACCESS_TOKEN` | custom SMTP, email rate limit, Site URL | supabase.com > Account > Access Tokens (read only use) |
| secret | `READINESS_HUB_KEY` | the hub's app key works | LLM hub dashboard > Apps > a key limited to listing models |
| secret + variables | `VERCEL_TOKEN`, `VERCEL_PROJECT_ID` (`prj_WPm4nygZx6maFLMxH73WwsIVUy5D`), `VERCEL_TEAM_ID` (`team_bCMGFjpNdMHfyAC5tYEtmZ3w`) | Vercel variable names, domains, plan | vercel.com > Account Settings > Tokens |
| variable | `READINESS_DOMAIN` | DNS, mail records, HTTPS on the domain | the domain, once bought (for example `shipaiacademy.com`) |

**A read-only database login** for `READINESS_DATABASE_URL` (Rishi, in Supabase > ai-academy-prod > SQL Editor; pick
the password yourself and never paste it into a chat):

```sql
create role readiness_ro login password 'CHOOSE-A-LONG-PASSWORD' nosuperuser nocreatedb nocreaterole;
alter role readiness_ro set default_transaction_read_only = on;
grant usage on schema public, ops, content, learn, notify, supabase_migrations to readiness_ro;
grant select on public.courses, public.exams, public.certificates, public.billing_settings, public.orders,
  public.payment_events, ops.settings, ops.agents, ops.desk_link, ops.beats, learn.settings, content.news_items,
  content.brand_channels, content.video_settings, notify.outbox, notify.subscribers,
  supabase_migrations.schema_migrations to readiness_ro;
grant execute on function ops.health_eval(), public.paid_checkout_open() to readiness_ro;
```

It reads only the tables the checks count (no learner profiles). Then the secret is the Session pooler connection string with user `readiness_ro.svspqgjnfktwywpcgcta` and that
password (same shape as `BACKUP_DATABASE_URL` in [../prod-setup.md](../prod-setup.md) section 1). Don't reuse the
backup login: it is the full `postgres` login and belongs to the `backups` environment only.

**On a computer** (Node 22 and `psql`):

```bash
node scripts/readiness/readiness.mjs --md report.md      # what the settings above allow
node scripts/readiness/readiness.mjs --print-db-sql       # the database query, to paste into the SQL editor
node --test scripts/readiness/readiness.test.mjs          # the suite's own tests
```

Exit code: 1 when any check is FAIL; `--strict` also fails on TODO (use it on launch day).

## 4. Adding a check

Database checks go in `scripts/readiness/db-checks.sql` (one SELECT per check, six text columns: area, check,
status, detail, owner, how to fix). Everything else goes in the matching group of `readiness.mjs`. Keep every check
read only.
