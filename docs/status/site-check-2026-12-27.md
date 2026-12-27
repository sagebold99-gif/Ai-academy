# Site check and pending list, 2026-12-27

Checked at about 1:30 PM IST on https://shipaiacademy.com at phone width (600 px) and desktop width (1280 px):
home, courses, the course pages, free preview lessons, playground, career help, AI news, contact and the
policy pages. The browser used for the check was already signed in from an earlier task, so the sign-in page
itself wasn't looked at as a visitor.

## What works

- Every public page loads, the new Prompt Sail logo shows in the header, and prices show with "+ GST".
- Free preview lessons open for visitors; the Data Science week 1 video plays.
- The playground loads its editor and examples. AI news has new stories again (27 Dec).
- Test courses stay out of the catalogue and are marked noindex for search engines.

## Fixed in this PR (no database change)

- Running text said "AI Academy" on the sign-in page, certificate check pages, newsletter pages, terms, privacy,
  contact, career help, shared tutor answers, the skill check consent and Ada's prompt. It now says
  "Ship AI Academy". Left as they are: the LinkedIn certificate issuer name (`CERTIFICATE_ISSUER`, it has to
  match what LinkedIn shows), the legal-name fallback in `lib/legal.ts`, and email templates in
  `services/notifications`.
- Career help listed interview topics for 3 of the 6 courses. It now covers FDE, Data Science and Machine Learning too.
- AI news (`/news`) had no link anywhere. It is now in the phone menu and the footer.
- On phones the floating "Ask Ada" button covered the last footer link. The footer now leaves room under it.
- AI news summaries guessed at things the sources didn't say (for example "Machine Control Platform" for MCP).
  The writer prompt now says not to spell out abbreviations or guess who released something.

## Found, needs a decision or a database change (not changed here)

| What | Where | Whose |
|---|---|---|
| Five database updates are not on production: `20261231000000` career skill check, `20261231100000` live sim clock jobs, `20261231300000` course video lessons, `20270101000000` shared tutor answers, `20270101100000` security hardening. The `db-migrate-prod` runs at 12:32 PM IST failed because the `PROD_DATABASE_URL` secret doesn't start with `postgresql://`. | GitHub secret | Rishi |
| RAG and Agentic System Design show ₹49,999 + GST; the planned price is ₹1,50,000 + GST each. | Admin > Courses | Rishi |
| RAG and Agentic descriptions end with "Live weekend sessions included", but the page says self-paced and no live cohort is open. | Course details | Rishi |
| "[TEST] Functional test course" is published, so it opens by direct link (it is hidden from the catalogue and from search). | Admin > Courses | Rishi |
| Lessons still set in Pune: Machine Learning 13, FDE 10, Data Science 5 (the whole case study), Intro 1. | Course content | course threads |
| No course has an instructor bio; "About the instructor" shows only the name. | Course details | Rishi |
| Agentic System Design has no lesson videos on production; its module videos wait on the `20261231300000` update. | Database | after the secret fix |
| AI papers section on `/news` is empty. | Content engine | agent team |
| Course and lesson pages take about 3 to 5 seconds before content shows. Functions already run in Mumbai (bom1), so this is page work, not distance. | App | later |
| Contact address has no PIN code or state, which payment gateways usually ask for. | Billing settings | Rishi |
