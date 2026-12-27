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

The pictures are drawn by the site itself. Nothing is copied or loaded from the story's source, so there is no
question of rights and nothing to host.

1. **The topic picks the look.** `newsTopic()` in `apps/web/src/lib/news-topic.ts` counts topic words in the story.
   A word in the headline counts three times a word in the summary; the topic with the most wins, and on a tie the
   earlier one in this table wins. A paper always gets Research, with the label "Paper".

   | Topic | Words like | Drawing | Colours |
   |---|---|---|---|
   | Safety | safety, alignment, guardrails, risk, harm | slanted bands | rose to orange |
   | Agents | agent, agentic, MCP, sandbox | dots joined by lines | sky to indigo |
   | Chips and compute | GPU, chip, Nvidia, data center, hardware | circuit traces | slate |
   | Creative AI | music, image, video, animation, art | waves | fuchsia to purple |
   | Business and policy | funding, raises, regulation, law, ban, billion | rising bars | amber to orange |
   | Developer tools | code, Codex, developer, open source, GitHub, API | lines of code | blue to cyan |
   | Research | paper, arXiv, study, benchmark | points on a curve | emerald to teal |
   | Models | model, LLM, GPT, Claude, Gemini, weights | rings | indigo to violet |
   | AI news | nothing above matched | dot grid | indigo |

2. **The story's id varies the drawing.** `newsSeed(id)` turns the id into a number and `seededRandom()` uses it to
   place the shapes, so two cards of the same topic differ and a card looks the same on every visit.
3. **One mark is saffron gold** (`#F4A51C`, the brand's prompt colour), and the topic's icon sits in the corner.

The drawing code is `apps/web/src/components/news/news-cover.tsx`. To change which words mean which topic, edit the
`RULES` list in `news-topic.ts`; `apps/web/tests/news-topic.test.ts` checks the picks.

If you later want a real picture per story (for example the frame from the story's own video, or one the Designer
agent draws), the feeds would need an image address of our own; that is a database change and is not part of this.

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
| Topic and picture seed | `apps/web/src/lib/news-topic.ts` |
| Feeds | `apps/web/src/lib/news.ts` (unchanged) |
| Tests | `apps/web/tests/news-topic.test.ts` |
