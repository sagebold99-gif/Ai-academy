# Each icon: function(fg, ac) -> inner SVG markup on a 64x64 grid.
# fg = main glyph colour, ac = accent colour (same as fg for one-colour use).
def sail(fg, ac):  # A: ">_" prompt that is also a sailboat
    return (f'<path d="M19 10 L41 25.5 L19 41" fill="none" stroke="{fg}" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="M9 47 H55 L49.5 55 H14.5 Z" fill="{ac}" stroke="{ac}" stroke-width="2" stroke-linejoin="round"/>')

def chevrons(fg, ac):  # B: two launch chevrons, lower one as a trail
    return (f'<path d="M15 33 L32 16 L49 33" fill="none" stroke="{ac}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="M15 50 L32 33 L49 50" fill="none" stroke="{fg}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>')

def nodes(fg, ac):  # C: an S drawn as an agent path: start node, hand-off, finish node
    return (f'<path d="M45 17 C45 9 19 9 19 20 C19 31 45 30 45 43 C45 55 19 55 19 47" fill="none" stroke="{fg}" stroke-width="6" stroke-linecap="round"/>'
            f'<circle cx="45" cy="17" r="7" fill="{ac}"/>'
            f'<circle cx="32" cy="31.6" r="5.5" fill="{fg}"/>'
            f'<circle cx="19" cy="47" r="7" fill="{fg}"/>')

def arrow_a(fg, ac):  # D: an A whose crossbar ships forward, breaking through the right leg
    mid = "aa" + fg.strip("#") + ac.strip("#")
    return (f'<defs><mask id="{mid}" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">'
            f'<rect width="64" height="64" fill="#fff"/><path d="M37 39 H47" fill="none" stroke="#000" stroke-width="16"/></mask></defs>'
            f'<path d="M12 54 L30 11 L48 54" fill="none" stroke="{fg}" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round" mask="url(#{mid})"/>'
            f'<path d="M20 39 H54" fill="none" stroke="{ac}" stroke-width="7" stroke-linecap="round"/>'
            f'<path d="M45 30 L54.5 39 L45 48" fill="none" stroke="{ac}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>')

def package(fg, ac):  # E: a closed shipping box with the release arrow leaving it
    mid = "pk" + fg.strip("#") + ac.strip("#")
    return (f'<defs><mask id="{mid}" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">'
            f'<rect width="64" height="64" fill="#fff"/><path d="M32 36 V6" stroke="#000" stroke-width="14" stroke-linecap="round"/></mask></defs>'
            f'<g mask="url(#{mid})"><path d="M32 24 L52 33 L32 42 L12 33 Z" fill="none" stroke="{fg}" stroke-width="5" stroke-linejoin="round"/></g>'
            f'<path d="M12 33 V48 L32 57 L52 48 V33 M32 42 V57" fill="none" stroke="{fg}" stroke-width="5" stroke-linejoin="round"/>'
            f'<path d="M32 33 V7 M23 16 L32 7 L41 16" fill="none" stroke="{ac}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>')

def pipeline(fg, ac):  # F: data -> model -> production
    return (f'<path d="M11 47 L26 36 L37 41 L53 22" fill="none" stroke="{fg}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<circle cx="11" cy="47" r="5.5" fill="{fg}"/><circle cx="26" cy="36" r="5.5" fill="{fg}"/><circle cx="37" cy="41" r="5.5" fill="{fg}"/>'
            f'<path d="M41 19 H55 V33" fill="none" stroke="{ac}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>')

def cursor(fg, ac):  # G: terminal "s" with block cursor (wordmark-first option)
    return (f'<text x="11" y="45" font-family="JetBrains Mono, Geist Mono, DejaVu Sans Mono, monospace" font-weight="700" font-size="36" fill="{fg}">s</text>'
            f'<rect x="36" y="20" width="15" height="27" rx="1.5" fill="{ac}"/>')

def crest(fg, ac):  # H: an academy crest: open book with a launch chevron above it
    return (f'<path d="M32 6 L53 13 V31 C53 45 43 53 32 58 C21 53 11 45 11 31 V13 Z" fill="none" stroke="{fg}" stroke-width="5" stroke-linejoin="round"/>'
            f'<path d="M23 29 L32 20 L41 29" fill="none" stroke="{ac}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="M19 36 L30 39.5 V47 L19 43.5 Z M45 36 L34 39.5 V47 L45 43.5 Z" fill="{fg}" stroke="{fg}" stroke-width="2" stroke-linejoin="round"/>')

ICONS = {
    "sail": sail, "chevrons": chevrons, "nodes": nodes, "arrow_a": arrow_a,
    "package": package, "pipeline": pipeline, "cursor": cursor, "crest": crest,
}
