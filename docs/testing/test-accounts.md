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

## Domain test accounts (Zoho aliases)

_Added 2026-12-25 at Rishi's request: 5 students and 3 instructors on the site's own domain._

Each address is a Zoho alias of the one mailbox `rishi@shipaiacademy.com`, so every mail lands in that inbox. There are
no passwords anywhere: the aliases have none of their own, and the site signs in by emailed code.

| Role | Email | Name on the site |
|---|---|---|
| Student | `student1@shipaiacademy.com` | [TEST] Student 1 |
| Student | `student2@shipaiacademy.com` | [TEST] Student 2 |
| Student | `student3@shipaiacademy.com` | [TEST] Student 3 |
| Student | `student4@shipaiacademy.com` | [TEST] Student 4 |
| Student | `student5@shipaiacademy.com` | [TEST] Student 5 |
| Instructor (also student) | `instructor1@shipaiacademy.com` | [TEST] Instructor 1 |
| Instructor (also student) | `instructor2@shipaiacademy.com` | [TEST] Instructor 2 |
| Instructor (also student) | `instructor3@shipaiacademy.com` | [TEST] Instructor 3 |

All 8 exist on production with confirmed email; leaderboards are off for them. The instructor role was added by SQL
with an `audit_log` row (`role.granted`, reason "test account setup").

### Known problem: Zoho uses up the sign-in code

Zoho scans every link in incoming mail. About 8 seconds after a sign-in email lands, a bot (user agent
"Windows Chrome 121") opens the Supabase `/auth/v1/verify` link, which uses up the one-time token. The code in the
same email then fails with "That code is invalid or has expired". Seen in the Supabase edge logs for every one of the
8 addresses on 2026-12-25.

Until that is fixed, use these addresses for "does the mail arrive" checks and for role checks set up by SQL, and use
the Gmail plus-address accounts above for sign-in tests.

The same thing happens to real learners behind company mail scanners (Outlook Safe Links, Mimecast). The usual fix is
to point the email link at a site page that needs a button press before it verifies, for example
`/auth/confirm?token_hash={{ .TokenHash }}&type=email` with a "Sign in" button, so a scanner's GET verifies nothing.

### Reading the inbox

Zoho's free plan has no IMAP, POP or forwarding, so the inbox is only readable in Zoho Mail on the web while signed in
as `rishi@shipaiacademy.com`. The project's cloud browser was signed in on 2026-12-25; if Zoho signs it out, Rishi signs in again (Claude never holds the password).

`student@`, `instructor@` and `admin-test@shipaiacademy.com` are older aliases into the same mailbox, kept for checking
that business mail arrives.
