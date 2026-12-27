# Guides

This folder holds the long-form guides shown at `/guides` on the site. One markdown file is one guide.
This README is the folder's manual. It is never shown on the site.

The full rules are in [docs/guides.md](../../../../docs/guides.md). The short version:

- The file name is the address: `evaluating-rag-answers.md` becomes `/guides/evaluating-rag-answers`.
  Use lower-case words joined by hyphens.
- The file starts with a front-matter block, then the article in markdown.
- Start sections at `##`. The page prints the title as the main heading, so the text must not contain a `#` heading.
- A guide with `draft: true` is not shown, listed or put in the sitemap.

```markdown
---
title: The title shown on the page and in search results
description: One or two sentences that say what the reader will learn. At most 200 characters.
date: 2027-01-15
updated: 2027-02-01
course: shipping-rag-to-production
draft: true
---

The article starts here.

## First section
```

`title`, `description` and `date` are required. `updated`, `course` and `draft` are optional.
A mistake in the block (an unknown field, a date that is not a real day, a missing title) fails the tests and the
build, so it is caught in the pull request and never reaches the site.

Every guide is first-hand material and is approved by Rishi in the pull request that adds it.
