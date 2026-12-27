# Guides

Guides are long articles on the site, at `https://shipaiacademy.com/guides`. They are there for people who search
for how to do something in AI engineering and are better served by a full write-up than by a course page.

Status on 2026-12-27: the plumbing is built and there are no guides yet. Until the first guide is published,
`/guides` answers 404, the sitemap lists no guide address and nothing on the site links to it.

## Rules

1. A guide contains first-hand material: something we built, measured, broke or taught, with the real numbers,
   code or decisions. A guide that only restates what other pages already say is not published.
2. Guides are never mass-produced. No batches of articles written to cover a list of keywords, and no page made by
   swapping a few words in another page. One guide is written because there is one thing worth explaining.
3. Every guide is approved by Rishi. The approval is the pull request that adds the file: nothing is published
   until Rishi merges it.
4. A guide never states a price, and never describes a course in its own words beyond what the course page says.
   The link to a course at the end of a guide takes its title from the catalogue.

## How to add a guide

1. Create a markdown file in `apps/web/content/guides/`. The file name is the address:
   `evaluating-rag-answers.md` becomes `https://shipaiacademy.com/guides/evaluating-rag-answers`. Use lower-case
   words joined by hyphens. Do not rename a file after it is published, because that changes its address.
2. Start the file with the front-matter block described below, then write the article in markdown.
3. Start sections at `##`. The page prints the title as the main heading, so a `#` heading in the text is refused.
4. While you are still writing, add `draft: true`. A draft is not shown, not listed and not in the sitemap.
5. Run the checks from the repo root: `pnpm --filter @academy/web test`. A mistake in the front matter fails here
   with a message that names the file and the problem.
6. To read it as it will look, run `pnpm --filter @academy/web dev` and open
   `http://localhost:3000/guides/<file-name-without-.md>`. A draft does not show there either, so remove
   `draft: true` to preview it.
7. Remove `draft: true`, open a pull request and ask Rishi to review it. Merging publishes the guide with the
   next production deploy.
8. After the deploy, check `https://shipaiacademy.com/guides` lists it and
   `https://shipaiacademy.com/sitemap.xml` contains its address.

## Front matter

```markdown
---
title: Evaluating RAG answers without fooling yourself
description: How we score retrieval and answers separately, and the three checks that caught real regressions.
date: 2027-01-15
updated: 2027-02-01
course: shipping-rag-to-production
draft: true
---

The article starts here.
```

| Field | Required | What it is |
| --- | --- | --- |
| `title` | yes | The heading on the page, the page title in search results and the title in link previews. At most 110 characters. |
| `description` | yes | One or two sentences for search results and link previews, also shown in the list. At most 200 characters; about 150 reads best. |
| `date` | yes | The day it is published, written `YYYY-MM-DD`. The list is ordered by this, newest first. |
| `updated` | no | The day of the last real change, written `YYYY-MM-DD`. Not earlier than `date`. Shown as "Updated" on the page. |
| `course` | no | The slug of the course the guide leads to, for example `shipping-rag-to-production`. The page links to it under "Keep learning". |
| `draft` | no | `true` or `false`. A draft is never rendered, listed or put in the sitemap. |

The format is strict on purpose. One `key: value` per line, only the fields above, each at most once. A value may
be wrapped in quotes, which is useful when a title contains a colon. An unknown field, a date that is not a real
day, a missing title or description, an empty article or a file name with capitals or spaces fails the tests and
the build, so the mistake is caught in the pull request.

`apps/web/content/guides/README.md` explains the folder to whoever opens it. It is never treated as a guide.

## What the site does with a guide

- `/guides` lists the published guides, newest first. `/guides/<slug>` shows one.
- The article page has the title as its `h1`, the line "By Rishi Panchal" (the instructor named on the course
  pages) with the date, the text, and a "Keep learning" box that links to the guide's course (if `course` is set
  and that course is published), to the intro course (labelled "Free course" only while its price is 0) and to
  all courses.
- Each article has a canonical address, Open Graph tags of type `article` with the site-wide preview image, and
  `Article` structured data (headline, dates, author, publisher).
- Once at least one guide is published, `/guides` and every published guide are in `/sitemap.xml`.
- The header and footer do not link to `/guides`. Adding a menu link is a separate decision for when there are
  enough guides to be worth a menu entry.
- An address that is not a published guide shows the "not found" page and tells search engines not to index it.

## How it is built

- `apps/web/src/lib/guides.ts` reads and checks the files. Tests are in `apps/web/tests/guides.test.ts`.
- Pages are `apps/web/src/app/(site)/guides/page.tsx` and `apps/web/src/app/(site)/guides/[slug]/page.tsx`.
  Every published guide is built ahead of time with the deploy.
- The markdown files are read from disk, so `apps/web/next.config.ts` lists them in `outputFileTracingIncludes`
  for the two guide routes and the sitemap. That copies them into the Vercel functions and into the standalone
  Docker build. If the folder ever moves, change that setting and `GUIDES_DIR` together.
- Markdown is rendered by the same component as lessons (`apps/web/src/components/markdown.tsx`): tables, code
  blocks with highlighting and links work; raw HTML does not.
