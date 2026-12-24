# Test accounts on production

_Updated 2026-12-24. Rishi chose these for role and email testing ("fine for testing = Gmail test accounts")._

The site has no passwords: each sign-in emails a code and a link. These accounts use Gmail plus-addresses, so every
code lands in the rushipanchal2 Gmail inbox, which Claude can read through the connected Gmail. That lets a test run
sign in as any role without Rishi.

| Role | Email | Name on the site |
|---|---|---|
| Student | `rushipanchal2+aa-student@gmail.com` | [TEST] Student |
| Instructor (also student) | `rushipanchal2+aa-instructor@gmail.com` | [TEST] Instructor |
| Admin (also student) | `rushipanchal2+aa-admin@gmail.com` | [TEST] Admin |

Real accounts, not for tests: `sagebold99@gmail.com` (admin and the agent team's superadmin) and
`rushipanchal50@gmail.com` (student).

## How a test run signs in

1. Open `https://shipaiacademy.com/login`, type the test email and press **Email me a sign-in link**.
2. Search Gmail for `to:<test email> newer_than:1h`. The mail comes from `noreply@shipaiacademy.com`, subject
   "Your AI Academy sign-in code".
3. Type the newest code. Each code works once and expires in an hour.
4. Sign out when done, because the test browser is shared.

Each sign-in uses one of Resend's 100 free emails a day.

## Superadmin

There is no test superadmin. PR #100 locked superadmin control to Rishi's own account (sagebold99), and a second
superadmin would let anyone who reads that inbox approve the agent team's outgoing work. Superadmin pages are tested
only as sagebold99, with Rishi.

## Domain addresses

`student@`, `instructor@` and `admin-test@shipaiacademy.com` are Zoho aliases into `rishi@shipaiacademy.com`. They are
for checking that business mail arrives, not for sign-in tests: Zoho's free plan has no forwarding or IMAP, so Claude
can't read codes sent there.
