# The AI news page (/news)

_Redesigned 2026-12-27 at Rishi's request: richer cards with a picture and a header of their own, a row you swipe
left and right, and a newsletter sign-up in the top section. No database change._

Live page: https://shipaiacademy.com/news

## What is on the page

1. **Top section.** The page title and the newsletter sign-up (one email box and a Subscribe button). The sign-up
   appears only here. It uses the same action as [/newsletter](https://shipaiacademy.com/newsletter): the address gets
   a link to confirm first, the same limits apply, and every email has a link to unsubscribe. The newsletter itself is
   the Email marketer's Friday email, which still waits for your approval on the desk before it goes out.
2. **AI news.** One row of cards, newest first: stories whose video went out (`public.news_feed`) and the day's
   approved write-ups (`public.site_feed`), mixed by time.
3. **AI papers explained.** A second row, from `public.site_feed` (kind `paper`).
4. **Courses.** A "Browse the courses" button at the end, tagged `utm_source=ai-news` as before.

## A card

Top to bottom:

1. the picture (see below);
2. the header: the topic, the date and the headline, with the outlets when the story has them;
3. the write-up;
4. the links: "Watch on YouTube" and "Watch on Instagram" when there is a video, then each source by its site name.

## How each card's picture is chosen

_Changed 2026-12-28 at Rishi's request ("get relevant images for ai news section cards"): before, every topic had one
abstract pattern. Now the picture shows what the story is about._

The pictures are 29 drawings of our own in `apps/web/public/news-covers/`. Nothing is copied or loaded from the
story's source, so there is no question of rights, and a new story gets its picture without anybody drawing one.

1. **The story's words pick the drawing.** `scenesFor()` in `apps/web/src/lib/news-scene.ts` looks for words like
   laptop, patient, data center, sandbox, music, GPU or guardrails. The headline goes first, then the write-up (without
   its closing line for learners), then the topic's own drawing. On a tie the more particular drawing wins.
2. **A stop sign** appears on the two music drawings only when the headline says something is no longer allowed.
3. **Neighbours differ.** `withScenes()` doesn't use a drawing twice within the three cards in view when another one
   fits. It works from the oldest story to the newest, so a card keeps its picture when a new story arrives.
4. **The topic picks the label and the colours behind the drawing.** `newsTopic()` in
   `apps/web/src/lib/news-topic.ts` counts topic words; a word in the headline counts three times a word in the
   summary, and on a tie the earlier topic wins. A paper always gets Research, with the label "Paper".

   | Topic | Words like | Drawing when no word fits | Colours |
   |---|---|---|---|
   | Safety | safety, alignment, guardrails, risk, harm | a robot between guardrails | rose to orange |
   | Agents | agent, agentic, MCP, sandbox | two robots writing together | sky to indigo |
   | Chips and compute | GPU, chip, Nvidia, data center, hardware | a chip | slate |
   | Creative AI | music, image, video, animation, art | a picture being painted | fuchsia to purple |
   | Business and policy | funding, raises, regulation, law, ban, billion | coins and a chart | amber to orange |
   | Developer tools | code, Codex, developer, open source, GitHub, API | a code editor | blue to cyan |
   | Research | paper, arXiv, study, benchmark | a paper under a magnifying glass | emerald to teal |
   | Models | model, LLM, GPT, Claude, Gemini, weights | a network answering a question | indigo to violet |
   | AI news | nothing above matched | a newspaper | indigo |

To change which words mean which drawing, edit `RULES` in `news-scene.ts`; for the label and colours, `RULES` in
`news-topic.ts`. To add a drawing, see [brand/card-pictures](../brand/card-pictures/README.md).

## Swiping

- **Phone:** one card with the edge of the next showing; swipe left or right. A counter says "3 of 11".
- **Tablet and desktop:** two or three cards in view; the arrow buttons move one screen of cards, and the counter says
  "1 to 3 of 11".
- **Keyboard:** focus the row (Tab), then Left and Right arrows move a screen of cards, Home and End jump to the ends.
- The swiping is the browser's own (CSS scroll snap), so it also works with a trackpad or a touch screen on a laptop.
  People who ask their device for less motion get a jump instead of a slide.
- A link to one story (`/news#<story id>`) still opens on that card.

## Files

| Piece | Path |
|---|---|
| Page | `apps/web/src/app/(site)/news/page.tsx` |
| Card, picture, swipe row, sign-up form | `apps/web/src/components/news/` |
| Topic (label and colours) | `apps/web/src/lib/news-topic.ts` |
| Which drawing | `apps/web/src/lib/news-scene.ts` |
| Drawings | `apps/web/public/news-covers/`, drawn by `brand/card-pictures/news.py` |
| Feeds | `apps/web/src/lib/news.ts` (unchanged) |
| Tests | `apps/web/tests/news-topic.test.ts`, `news-scene.test.ts` |
