# UX polish batch (Jan 2027)

Six small improvements to the web app (`apps/web`). No new npm packages: every component here is built in the repo.

## 1. Ctrl+K command palette

- Press Ctrl+K (Cmd+K on a Mac) anywhere, or the Search button in the site header, the signed-in sidebar and phone top
  bar, or the lesson player header.
- Searches published courses, their lessons (with course and module names as the hint) and the main pages. Every word
  typed must appear somewhere in the title or hint; titles that start with the query rank first. Case and accents are
  ignored.
- Arrow keys move, Enter opens, Esc closes. Tab stays inside the dialog and focus goes back to where it was on close.
  Roles: `dialog` with `aria-modal`, the input is a `combobox` with `aria-activedescendant`, results are a `listbox`.
- The last 8 items opened are kept in this browser (localStorage `aa:palette:recent:v1`) and shown first when the box
  is empty.
- Admin pages show only to admins, signed-in pages only when signed in. Same rule as the sidebar (`canAccess`).
- The index loads the first time the palette opens, from `GET /api/search-index`: course, module and lesson titles and
  slugs from the public catalog reads (anon key, published courses only, test courses left out). No lesson content.
  Cached for a few minutes. Roles come from the existing `/api/me`.
- Not shown on exam pages (same rule as Ada). Ctrl+K inside the code editor is left to the editor.

Files: `src/lib/command-palette.ts` (pages, matching, recent list), `src/components/command-palette.tsx`,
`src/components/search-button.tsx`, `src/lib/lms/search-index.ts`, `src/app/api/search-index/route.ts`,
tests in `tests/command-palette.test.ts`.

## 2. Onboarding tour

- Three steps on the dashboard the first time a signed-in learner (student role) opens it in a browser: the course
  card, Ada, and the progress stats. Each step outlines its part of the page (`data-tour="course" | "ada" | "progress"`).
- Skip, Esc and the close button end it. Once ended, it doesn't show again for that person in that browser
  (localStorage `aa:tour:v1:<user id>`). There is no profile flag yet, so a new browser shows it once more.
- Events `tour_started`, `tour_completed`, `tour_skipped` go through `src/lib/analytics.ts`. The app had no analytics
  helper, so this one only fires a browser event (`aa:track`) for a future analytics hook. It sends nothing over the
  network and logs nothing. Properties are counts only (number of steps, the step skipped at).

Files: `src/lib/onboarding.ts`, `src/components/onboarding-tour.tsx`, `src/lib/analytics.ts`, a small CSS rule in
`globals.css`, tests in `tests/onboarding.test.ts`.

## 3. Autosave drafts

- Kept in this browser 800 ms after the last key, with a small "Draft saved in this browser" line:
  - the lesson tutor question box,
  - lesson notes in the instructor lesson editor,
  - the course description in course details,
  - speaker notes and class notes when preparing a live class.
- Keyed by user, page and field (`aa:draft:v1:<user>:<page>:<field>`), so two people on one computer don't share a
  draft. Drafts older than 14 days are dropped.
- On load, an editor draft that differs from the saved text is put back with a note and a Discard draft button. The
  tutor box fills itself with its draft if it is empty.
- Cleared when the question is sent or the form saves. `useActionForm` now fires an `action-ok` event on its form
  after a successful save, which the autosave box listens for.
- localStorage only. There is no learner notes table to sync to (the live class `learner_notes_md` is written by
  instructors), so server sync is not built.

Files: `src/lib/drafts.ts`, `src/components/autosave.tsx`, `src/lib/use-action-form.ts`, tests in `tests/drafts.test.ts`.

## 4. Deep links

- Lessons: `alternates.canonical` on `NEXT_PUBLIC_SITE_URL`, a description, and Open Graph and Twitter tags (title,
  course, module). Lessons stay `noindex`. A Copy lesson link button sits under the lesson title.
- Tutor answers: Copy link to this answer under each answer makes a share link and copies it. Stop sharing turns it
  off. If the clipboard is blocked, the link shows in a box to copy.
- Migration `supabase/migrations/20270101000000_shared_tutor_answers.sql`:
  - `public.shared_answers`: token (64 hex characters, 244 random bits), owner, question id, course and lesson, a copy
    of the question and answer, who answered, `created_at`, `revoked_at`. RLS on: the owner can read their rows and
    set `revoked_at`. No insert grant.
  - `learn_share_answer(_question)` makes the link by copying the caller's own answered question, so nobody can share
    text the tutor never wrote. Sharing the same answer again returns the same live link.
  - `learn_revoke_shared_answer(_token)` turns one off.
  - `shared_answer_by_token(_token)` is the only public read: question, answer, who answered, course and lesson names
    and slugs, and the share date, while the link is live and the course is published. Nothing about who asked.
  - Tested against a scratch Postgres 16: applies twice, owner-only reads, no forged inserts, revoked and draft-course
    links return nothing, another user can't share or revoke.
- Public page `/share/answer/[token]`: `noindex, nofollow`, no referrer, never cached (a turned-off link stops at once).
  Shows the Q and A, the course and lesson names and a link to the course.
- Share and stop-sharing are server actions through `action()` with a new `LIMITS.share` (20 per 10 minutes).
- Types are added by hand in `database.types.ts` (`ShareFunctions`, `SharedAnswer`), like the other functions added
  after the generated file. The app reads the table only through these functions, so `database.generated.ts` is
  unchanged.

Files: migration above, `src/app/learn/actions.ts` (`shareTutorAnswer`, `stopSharingAnswer`), `src/lib/share-links.ts`,
`src/lib/lms/shared-answers.ts`, `src/app/(site)/share/answer/[token]/page.tsx`, `src/components/copy-link-button.tsx`,
`src/components/lms/tutor-chat.tsx`, `src/app/learn/[course]/[lesson]/page.tsx`, tests in `tests/share-answer.test.ts`.

The migration needs applying to each database (dev, then prod) before share links work. Until then the button shows
an error and the share page says the link doesn't work; nothing else changes.

## 5. Tooltips

- `src/components/ui/tooltip.tsx`: `Tooltip` (wraps one focusable element and sets `aria-describedby`), `InfoTip` (a
  small "i" button) and `TermTip` (a dotted-underlined word). Opens on mouse hover, keyboard focus and tap; Esc, a
  second tap or a tap elsewhere closes it.
- Used on: GST on prices (course page, both tiers), the estimated GST line on the course page, CGST, SGST, IGST and
  taxable value at checkout and on order pages, the self-paced and cohort prices, course progress in the lesson header
  and the dashboard ring, and how the lesson tutor answers.
- Price wording is in one place: `src/lib/lms/price-terms.ts`. Course cards keep plain "+ GST" because a button can't
  sit inside the card's link.

## 6. Locale money and dates

- `src/lib/locale.ts`: `formatINR` (paise, unchanged: `10000000` reads `₹1,00,000.00`), `formatRupees` (whole rupees
  drop `.00`: `₹1,00,000`), `formatNumber` (Indian grouping), `formatDate` (`medium`, `long`, `short`, `weekday`),
  `formatDateTime`, `formatShortDateTime`, `formatTime`, all in Asia/Kolkata, and `formatDay` for bare dates (read as
  UTC so the day never shifts). `src/lib/utils.ts` re-exports them, so existing imports keep working.
- Replaced the separate `Intl` copies in: certificate page, image, PDF and document, invoice page, Ada's tools, the
  tutor chat, admin overview, users, courses, inbox, videos, learning and weekly plan pages, lesson blocks, course
  tiers and `LocalTime`. Output is the same as before.
- Left alone on purpose: `form-status.tsx` (shows the save time on the person's own clock), the `en-CA` parts in
  `IsoDateTimeInput` and `certificate-share.ts` (machine values, not display), and the `toFixed(2)` price defaults in
  the instructor form (input values).
- Receipts and invoices already used `formatINR`. Services (`services/content`, `services/notifications`) can't import
  the web app's helpers; their money and dates already use en-IN and IST (`report.ts` shows two decimals like
  `formatINR`), so they are unchanged.
- Tests in `tests/locale.test.ts`, including a time that is 31 December in UTC and 1 January in IST.

## Skipped

- Server sync of drafts: no notes table exists.
- A profile flag for the tour: localStorage is enough for now.
- Tooltips inside course cards: the card is a link.
