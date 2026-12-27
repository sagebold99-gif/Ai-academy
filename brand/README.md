# Brand files

The Ship AI Academy logo is **Prompt Sail**: the terminal prompt `>_` drawn as a sailboat. Colours, rules and where it
is used are in [docs/brand.md](../docs/brand.md).

## prompt-sail/

The chosen logo, ready to use anywhere.

| File | Use |
| --- | --- |
| `prompt-sail-tile.svg` | White mark on an indigo rounded square: app icon, favicon, small spaces |
| `prompt-sail-square.svg` | White mark on a full indigo square, safe for a circle crop |
| `prompt-sail-avatar-800.png`, `-1024.png` | Profile pictures for YouTube, Instagram, LinkedIn and others (they crop to a circle) |
| `prompt-sail-colour.svg` | Indigo sail, amber hull, transparent, for light backgrounds |
| `prompt-sail-on-dark.svg` | Light sail, amber hull, on ink |
| `prompt-sail-one-colour.svg` | Ink only, for print, stamps and embossing |
| `prompt-sail-white.svg` | White only, for photos and dark backgrounds |

The site serves its own copies (and PNG sizes 96, 256, 512) from `apps/web/public/brand/`.

## concepts/

The eight original concepts shown on Dec 27, 2026, kept for reference. `sail` became the logo. `shapes.py` holds the
shapes of all eight on a 64 x 64 grid; each function takes a main colour and an accent colour and returns SVG markup.
