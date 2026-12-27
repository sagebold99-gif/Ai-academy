# Admin cards: one entry, one card, its details as labels

Asked for by Rishi on 2026-12-27, for Admin > Agent memory ("the visual should be better, keep cards metadata labels")
and Admin > Weekly plan ("too much info is repeated").

## The card

`apps/web/src/components/ui/meta-card.tsx`:

- `MetaCard`: what the entry is on top (with an optional picture and badge), its text in the middle, and its details
  as labels in the foot, next to its buttons.
- `MetaList`: the labels on their own, a small name with the value under it. Columns fit the width, so it works on a
  phone. It is a real description list (`dl`), so screen readers read each label with its value.

Rules: show only details the entry really has, leave out a label with nothing to show, and don't say in the text what a
label already says. Write `border-border` next to `border`: without it Tailwind draws the line in the text colour.

## Agent memory

- Notes sit under who uses them, with links at the top to jump to each group (`lib/ops/memory-view.ts`).
- A note written as "Q: ... A: ..." shows its question as the title. The name it is saved under is the "Saved as" label.
- The Curriculum reviewer's note on a course used to show as raw data under the course's id. It now has the course's
  title, "Passed" or "3 to fix", and what to fix as a list.
- A note with a shape the page doesn't know shows each of its fields as a label, so nothing is hidden.
- **Delete works on course notes.** The button was there, but the form check refused their scope. Only the superadmin can
  delete, as before. A published course with no review note becomes due for a new review.

## Weekly plan

The page used to print the channel, the time and the kind on every slot, so a normal week said "Video (Reel and Short),
Top AI story of the day" 14 times. Now (`lib/ops/plan-view.ts`):

- There is one card a channel. Its labels say once when it goes out and what goes out.
- A day says only what is its own: a skipped slot, a brief, an academy fact, or a time, kind or status that differs.
- If every slot has the same status, the card says it once under "Now".
- While the week waits for approval, each slot has a Skip (or Keep) button that saves at once, and each post has its
  brief. Before, Skip was a tick box that needed Save.
- An approved week shows the day it was approved.
