# Animated video script format (one JSON file per week)

{
  "week": 1,
  "title": "What a forward deployed engineer does",      // shown on the title card, <= 48 chars
  "voice": "af_heart",                                 // any Kokoro voice; bf_/bm_ voices are read with a British accent
  "course": "Forward Deployed AI Engineer",            // footer text (optional, this is the default)
  "unit": "Week",                                      // footer unit word, e.g. "Module" (optional, default "Week")
  "beats": [ ... 7 to 10 beats ... ]
}

Every beat has "narration": 1 to 3 spoken sentences (about 15 to 45 words). Write it the way a warm, clear teacher talks.
Write numbers the way they should be spoken where it matters ("thirty eight lakh rupees", "eleven hubs"). No abbreviations the
voice would misread (write "for example", not "e.g."; "F D E" not "FDE"; "S Q L"; "A P I"; "M C P"; "L L M"). Plain text, no markdown.
On-screen text is short: headings <= 42 characters, items <= 38 characters, at most 4 items (flow: at most 5 steps, each <= 16 characters).
Write on-screen text normally (FDE, SQL, API, ₹38 lakh are fine on screen).

Beat types:
- {"type":"title", "kicker":"Week 1", "title":"...", "narration":"..."}                       first beat
- {"type":"bullets", "heading":"...", "items":["..",".."], "narration":"..."}               items appear one by one
- {"type":"flow", "heading":"...", "steps":["Land","Discover","Scope"], "narration":"..."}  boxes and arrows appear left to right
- {"type":"compare", "heading":"...", "left":{"label":"..","items":[..]}, "right":{"label":"..","items":[..]}, "narration":"..."}
- {"type":"number", "value":"₹38 lakh", "caption":"late penalties last quarter", "narration":"..."}
- {"type":"quote", "text":"...", "who":"Meera, operations director", "narration":"..."}   text <= 110 chars
- {"type":"checklist", "heading":"...", "items":[..], "narration":"..."}                    items get ticked one by one
- {"type":"end", "title":"Your move this week", "text":"one short line <= 60 chars", "narration":"..."}   last beat

Total narration 220 to 320 words (about 90 to 130 seconds). Structure: hook (a moment from the running case or the job),
the core idea, the method in steps, one mistake to avoid, what to do this week. Teach the week's most important skill so a
student who only watches the video still learns something real. Don't give away quiz answers word for word.
