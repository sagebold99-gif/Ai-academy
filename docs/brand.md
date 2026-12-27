# Brand: the Prompt Sail logo

_Chosen by Rishi on 2026-12-27 from eight original concepts._

The mark is the terminal prompt `>_` drawn as a sailboat: the `>` is the sail and the underscore is the hull. It stands for code you ship, which is what the academy teaches.

## Colours

| Use | Colour |
| --- | --- |
| Brand indigo (tile, mark) | `#4F46E5` |
| Ink (one-colour mark, text) | `#14142B` |
| Accent hull on light | `#D97706` |
| On dark: sail / hull | `#C7D2FE` / `#F59E0B` |

## Wordmark

Geist (the site font): "Ship AI" in bold, "Academy" in medium weight and the muted text colour. Below 400 px wide the site header shows "Ship AI" only, with the full name kept for screen readers.

## Files

- `apps/web/src/components/brand.tsx`: `LogoMark` (the tile) and `Logo` (tile plus wordmark), used by the site header, the app sidebar, sign-in and the 404 page.
- `apps/web/src/app/icon.svg`, `favicon.ico` (16, 32, 48 px) and `apple-icon.png` (180 px): browser and phone icons.
- `apps/web/src/app/opengraph-image.tsx`: link previews show the mark next to the domain.
- `apps/web/public/brand/`: SVGs for other uses.
  - `prompt-sail-tile.svg`: white mark on an indigo rounded square (app icon, favicon).
  - `prompt-sail-square.svg`: white mark on a full indigo square, sized to survive a circle crop (YouTube, Instagram, LinkedIn).
  - `prompt-sail-colour.svg`: indigo sail with amber hull, transparent, for light backgrounds.
  - `prompt-sail-on-dark.svg`, `prompt-sail-one-colour.svg`, `prompt-sail-white.svg`.

All shapes sit on a 64 x 64 grid; the SVGs are plain paths with no fonts, so they scale cleanly.

## Social profile pictures

Upload the square version as the profile picture; the platforms crop it to a circle. PNG exports at 800 and 1024 px are kept in the project's shared files (`brand/prompt-sail-avatar-800.png`, `brand/prompt-sail-avatar-1024.png`), not in this repo.

## Not changed yet

Other places still say "AI Academy" in text (certificates and their seal, legal pages, sign-in titles, newsletter). Renaming them is a separate decision.
