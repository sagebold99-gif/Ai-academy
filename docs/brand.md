# Brand: the Prompt Sail logo

_Chosen by Rishi on 2026-12-27 from eight original concepts. Colour version "B: saffron prompt" chosen the same day:
the prompt in saffron gold, the hull in white, on the brand blue._

The mark is the terminal prompt `>_` drawn as a sailboat: the `>` is the sail and the underscore is the hull. It stands for code you ship, which is what the academy teaches.

## Colours

| Use | Colour |
| --- | --- |
| Brand blue (tile, site accent) | `#4F46E5` |
| Saffron gold (the prompt `>`) | `#F4A51C` |
| Hull on the tile and on dark | `#FFFFFF` |
| Hull on light with no tile | `#4F46E5` |
| Ink (one-colour mark, text) | `#14142B` |

Saffron gold is for the mark only, not for text on white: it is too light to read there.

## Wordmark

Geist (the site font): "Ship AI" in bold, "Academy" in medium weight and the muted text colour. Below 400 px wide the site header shows "Ship AI" only, with the full name kept for screen readers.

## Files

- `apps/web/src/components/brand.tsx`: `LogoMark` (the tile) and `Logo` (tile plus wordmark), used by the site header, the app sidebar, sign-in and the 404 page.
- `apps/web/src/app/icon.svg`, `favicon.ico` (16, 32, 48 px) and `apple-icon.png` (180 px): browser and phone icons.
- `apps/web/src/app/opengraph-image.tsx`: link previews show the mark next to the domain.
- `apps/web/public/brand/`: SVGs for other uses.
  - `prompt-sail-tile.svg`: saffron prompt and white hull on a blue rounded square (app icon, favicon).
  - `prompt-sail-square.svg`: the same on a full blue square, sized to survive a circle crop (YouTube, Instagram, LinkedIn).
  - `prompt-sail-colour.svg`: saffron prompt with blue hull, transparent, for light backgrounds.
  - `prompt-sail-on-dark.svg`, `prompt-sail-one-colour.svg`, `prompt-sail-white.svg`.

- `brand/` at the top of the repo: the same SVGs, the 800 and 1024 px profile pictures, and the eight original
  concepts with the code that draws them. See [brand/README.md](../brand/README.md).

All shapes sit on a 64 x 64 grid; the SVGs are plain paths with no fonts, so they scale cleanly.

## Where the logo appears (2026-12-27, second PR)

- Payment: the invoice and credit note page (`/dashboard/invoices/...`, also when printed or saved as PDF) and the
  Razorpay checkout window (name "Ship AI Academy", logo `public/brand/prompt-sail-tile-256.png`, indigo theme).
  Cashfree takes its checkout logo from the Cashfree dashboard, not from code.
- Certificates: the page, the downloadable PDF, the seal and the link-preview picture. The seal ring reads
  "SHIP AI ACADEMY · VERIFIED CERTIFICATE".
- Emails: every mail from the notifications service opens with the logo and name
  (`public/brand/prompt-sail-tile-96.png`; mail apps don't show SVG). The sign-in email templates in
  `supabase/templates/` too; production's copy lives in the Supabase dashboard, see [sign-in-email.md](sign-in-email.md).
- Search results: the site's organization data names `prompt-sail-tile-512.png` as the logo.
- Phones: `app/manifest.ts` gives "Add to home screen" the name and icon.
- README: the logo at the top.

PNG copies for these uses: `prompt-sail-tile-96.png`, `-256.png`, `-512.png` in `public/brand/`.

## Social profile pictures

Upload the square version as the profile picture; the platforms crop it to a circle. PNG exports at 800 and 1024 px are in `brand/prompt-sail/` (`prompt-sail-avatar-800.png`, `prompt-sail-avatar-1024.png`).

## Social accounts

The accounts the site links to are one list, `apps/web/src/lib/social.ts`. The footer, "Follow us" on the contact page
and the `sameAs` line in Google's organization data all read it, so a new account is one new line there.

| Account | Address | On the site |
|---|---|---|
| YouTube | https://www.youtube.com/@shipaiacademy | yes |
| Instagram | not created yet | no |
| LinkedIn | no academy page confirmed | no |
| X | no academy account confirmed | no |

Add an account only once it exists and Rishi has confirmed the address: a similar handle can be someone else's.

## Not changed yet

Some running text still says "AI Academy" (legal pages, page titles, newsletter, email subjects other than sign-in).
The registered business name on invoices comes from billing settings and is not a logo, so it stays as entered.
