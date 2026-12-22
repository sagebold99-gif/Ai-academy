# Research Shorts: recent AI papers as animated 60-second videos, by topic

- Status: **R0 merged** (PR #65, 2026-12-22); **R2 in review** (daily research videos in the review queue, admin
  page Admin > Content > Research), off until switched on. The sample flow is built (papers → checked plan → animated video) and
  three sample videos were made on 2026-12-22. Nothing is stored in the database, nothing posts, nothing changes in
  production. Each phase below starts only on Rishi's word.
- Asked for by Rishi on 2026-12-22 (3:13 PM IST), and "Start R2" at 3:36 PM IST: "i want recent reserch paper summary with animated video, and based
  on topics of interest selected"; "I want this service up with [the Instagram account armadillo.14245158]"; "one
  more youtube channel will link later on, now make insta channel up"; "Lets make some sample video … setup end to
  end workflow and meanwhile let me test the video quality, content etc. give samples".
- Owner: Rishi. Keep this file, [instagram-reels-plan.md](instagram-reels-plan.md) (progress log) and the roadmap's
  track C rows in step in every Research Shorts pull request.

## 1. What was planned before ("AI Shorts")

"AI Shorts" is track C of the roadmap: AI **news** turned into one 9:16 video per story and posted as an Instagram
Reel and a YouTube Short after admin approval. All of it is merged and switched off until the owner setup is done:

| Stage | What | Where it stands (2026-12-22) |
|---|---|---|
| C1 | Collect, group, rank and summarise AI news | Merged (PR #6), off |
| CB | Branding posts for LinkedIn and Instagram | Merged (PR #6), off |
| C2 | Voice, captions, five still cards, one FFmpeg encode, review page, Instagram Reels | Merged (PR #27), off |
| C3 | YouTube Shorts from the same file | Merged (PR #27), off |
| C4 | Views and reach per video, posting-time view, public `/news` page | Merged (PR #33), off |

The steps to switch it on are row 7 of [../NEXT-STEPS.md](../NEXT-STEPS.md). Research papers were not part of it:
arXiv cs.AI is listed as a news source but switched off (too many entries).

## 2. What Research Shorts adds

```
topics learners follow ──> arXiv (by category + keywords, newest first) ──> rank ──> best paper per topic
                           Hugging Face Daily Papers (upvotes)                          │
                                                                                         ▼
           plan through the LLM hub (hub-long): hook, problem, before/after, 3 steps, result chart, takeaway
           fact check: every number shown or spoken must appear in the paper; one retry, then a human
                                                                                         ▼
           animated video: Kokoro voice, word captions, scenes drawn frame by frame (SVG → sharp → FFmpeg)
                                                                                         ▼
           review on /admin/content/videos (C2's page) ──> Instagram Reel (armadillo.14245158) ──> YouTube later
                                                    └──> academy site: "Research" feed filtered by each learner's topics
```

Personalisation lives on the academy site, not on Instagram: an Instagram account shows the same Reels to everyone.
So videos are made **per paper**, not per learner (one render serves everyone), and each learner's feed on the site
shows only the papers on their topics. Instagram gets the best paper of the day across all topics.

## 3. Topics

Starting list in `services/content/src/research/topics.ts` (an admin page can replace it in phase R2):
LLM agents, RAG and retrieval, AI safety, small and efficient models, fraud and risk, vision and multimodal, AI in
education, reinforcement learning. Each topic is a set of arXiv categories plus keywords that must appear in the
abstract. Learners pick topics at sign-up and in their profile (phase R3); papers rank by keyword hits in the title,
Hugging Face upvotes and freshness (halved every 3 days, nothing older than 10 days).

## 4. The animated video

Each video is 45 to 75 seconds, 1080x1920, 30 fps, inside the Reels and Shorts spec (the C2 quality check runs on it).
Six scenes, each timed to its sentence of voice-over:

| Scene | Animation |
|---|---|
| Hook | Headline appears word by word; a "new paper" page draws its lines; institution and date fade in |
| The problem | Lines slide in one by one; a pulsing question mark |
| What's new | "Usual way" card slides in, a VS badge pops, the paper's idea slides in from the other side |
| How it works | Three numbered steps appear in turn, joined by a line that grows; the current step lights up |
| The result | Bars grow to the paper's numbers with values counting up; the paper's method is highlighted |
| Why it matters | Takeaway lines slide in, then "Read the paper: arxiv.org/abs/…" |

Always on screen: moving background, academy name, arXiv id, topic chip, scene dots, a progress bar and spoken-word
captions (the word being said in yellow). Nothing is drawn where Instagram and YouTube put their buttons.

### Tools compared (all free for now)

| Option | What it's good at | Cost and licence | Choice |
|---|---|---|---|
| **SVG frames + sharp + FFmpeg** (built) | Text, charts, diagrams; same tools as C2, runs on the free GitHub runner | Free; already in the repo | **Use now** |
| Manim Community | Maths, equations, plotted functions | MIT; needs Cairo (and LaTeX for formulas) | Later, for formula-heavy papers |
| Motion Canvas | Code-driven animation in TypeScript | MIT (a GPL switch was proposed in 2024 and postponed) | Not needed yet |
| Remotion | React-based video | Free for individuals and teams of up to 3; a company licence is needed from 4 people (automation costs $0.01 a render, $100 a month minimum) | Avoid, so growth never triggers a fee |
| AI image models (for example Cloudflare Workers AI) | Background illustrations | Free daily allowance | Optional, never for charts or numbers |

Rendering one 70-second video takes about 2 to 3 minutes on a 4-core machine (about 0.14 s a frame).

## 5. The samples (2026-12-22)

Made with the built flow from three plans Claude wrote by hand from the papers (in
`services/content/research-samples/`), because the LLM hub key isn't set for this repo yet. Once it is, the
`research-sample` workflow's **live** mode writes the plans through the hub instead; its free models may write less
well than these, which is what the review step is for. Captions in the samples are timed by sentence length, not by
speech recognition; the GitHub workflow uses faster-whisper for exact word timing.

| Sample | Paper | Length |
|---|---|---|
| `rag-2612.02851` | LLM-Compiled Wiki vs. Vector RAG for Classroom Question Answering (University of Virginia, 1 Dec 2026) | 67 s |
| `agents-2612.16400` | B-MEM: Belief-Grounded Procedural Knowledge Use for LLM Agents (Seoul National University, 10 Dec 2026) | 70 s |
| `fraud-2609.27287` | SR-Fraud: reflective LLM agent for payment fraud (Coinbase and Ohio State, 23 Sep 2026; no December fraud paper ranked well) | 72 s |

### Storyboard of the RAG sample

| # | On screen | Voice |
|---|---|---|
| 1 | "Is RAG the best way to build an AI tutor?" · University of Virginia · 1 Dec 2026 | Most AI tutors use RAG to look things up in course notes. A new paper tested a different idea, and it could change how you build one. |
| 2 | The problem: a tutor must answer from the course itself, but plain retrieval often misses part of what a question needs | An AI tutor has to stick to the course material. But plain retrieval grabs a few similar chunks, and questions that link several topics often miss a piece. |
| 3 | Vector RAG (10 most similar chunks) vs LLM-compiled wiki (linked concept pages) | The usual way searches raw notes at question time. This paper first compiles the whole course into a wiki of linked concept pages, and the tutor navigates it. |
| 4 | 81 course files → 14 concept pages → links and citations → the tutor reads 2 to 3 pages | First, a model turns 81 course files into 14 concept pages. … |
| 5 | Grounded answers on cross-topic questions at half the token budget: RAG 73%, wiki 93% | On questions that connect topics, with half the token budget, 93 percent of the wiki's answers stayed grounded, against 73 percent for RAG. |
| 6 | Why it matters + arxiv.org/abs/2612.02851 | How you organise knowledge can matter more than how much you retrieve. RAG still won narrowly on single-topic questions, so test both. |

## 6. Instagram first: armadillo.14245158

The C2 publisher already posts Reels through Instagram's official API after you approve each one. To point it at
this account (all steps are Rishi's; Claude doesn't create accounts or apps, and never sees a token):

1. In the Instagram app, switch **armadillo.14245158** to a **professional** account (Creator or Business). The API
   can't post to a personal account.
2. In Meta for Developers, create a **Business** app, add the Instagram product with **Instagram business login**, add
   this account as a tester or connect it, and ask for `instagram_business_basic`,
   `instagram_business_content_publish` and `instagram_business_manage_insights`. Standard access is enough because
   the app only posts to your own account; no Facebook Page is needed.
3. Generate the long-lived token (it lasts 60 days) and find the account id, as in
   [branding-agents.md](branding-agents.md) section 3.3.
4. Put them in the repo's Actions secrets `IG_ACCESS_TOKEN` and `IG_USER_ID`, never in chat. Today one Instagram
   account serves all of track C, so the news Reels and brand posts would go to this account too once switched on
   (decision 1, answered: news and research both go to this account).
5. The other C2 prerequisites stay the same: `CONTENT_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and the
   LLM hub settings ([../llm-hub.md](../llm-hub.md)).

Every post still waits for your Approve on the Videos page; captions say the voice is AI-generated and name the paper.
YouTube: when the channel is ready, C3's setup ([c3-youtube.md](c3-youtube.md)) connects it and the same approved
videos go there too.

## 7. Phases (each waits for Rishi's approval)

| Phase | Scope | Who | Status |
|---|---|---|---|
| R0 | This plan, the sample flow (`research-render`, `research-sample`, workflow `research-sample`), three samples | Claude | **Merged** (PR #65, 2026-12-22) |
| R1 | Instagram account setup (section 6) and the C1/C2 secrets on the production database | Rishi | Waiting |
| R2 | Store papers (`content.papers`, `content.research_topics`, `content.research_settings`); a daily job finds and plans papers; research videos join the C2 review queue; admin page for topics (section 11) | Claude | **In review** (2026-12-22) |
| R3 | Learners pick topics (sign-up and profile); "Research" page on the academy site with summary, video and paper link, filtered by topic | Claude | After R2 |
| R4 | Posting: the best research video of the day as an Instagram Reel at a set time, after approval; YouTube once the channel is linked | Claude builds, Rishi approves each post | After R1 and R2 |
| R5 | Insights per topic (C4 numbers), weekly topic digest by email once the email sender exists (NEXT-STEPS row 9), optional Manim scenes for maths papers | Claude | Later |

## 8. Rules, costs and limits

- **Abstracts only in R2:** the daily job writes each plan from the title and abstract (arXiv metadata, CC0), not the
  PDF, so the fact check compares every number with the abstract. A paper whose abstract has no comparable numbers
  gets a video without the result chart. Reading the full text is a later choice, under arXiv's terms.

- **Cost: none.** arXiv API, Hugging Face's public Daily Papers list, the LLM hub's free routes, Kokoro, FFmpeg and
  the GitHub runner (public repo). Videos are deleted from storage 7 days after posting, as in C2.
- **arXiv terms:** at most one request every 3 seconds on one connection; metadata (title, authors, abstract) is CC0
  and can be stored; PDFs are not stored or served, videos link to the arXiv page; nothing may suggest arXiv endorses
  the academy.
- **Accuracy:** every number shown or spoken must appear in the paper text or the abstract, or the plan fails and goes
  back to the model once, then to a human. Every video is reviewed before posting.
- **Copyright:** summaries are in our own words and figures from papers are not reused (only a few papers have a
  licence that allows it). Each video names the paper and its institution and links to it.
- **Public repo:** this repo and its Actions logs and artifacts are public, so sample videos and logs are visible to
  anyone with the link. They only contain public papers. If you'd rather keep drafts private, decision 3 in
  [instagram-reels-plan.md](instagram-reels-plan.md) section 12 still applies.
- Instagram allows 100 API posts a day per account; Research Shorts would post at most 1 or 2.

## 9. Decisions for Rishi

1. ~~**Which Instagram account carries what?**~~ **Answered 2026-12-22 (Rishi: "News and research"):**
   armadillo.14245158 carries the research Reels and the AI news Reels, through the existing `IG_ACCESS_TOKEN` and
   `IG_USER_ID` secrets, so no code change is needed.
2. **How many research videos a day and when** (suggestion: 1 a day at 19:00 IST).
3. **Voice:** `af_heart` (US female) in the samples; others include `am_michael` (US male) and `bm_george` (UK male).
   English only for now.
4. **Topics:** keep the eight starting topics or change them.

## 11. R2: daily research videos (how it works and how to switch it on)

```
05:50 IST  research-find (content-video workflow)
           topics in turn (least recently used first) → arXiv + Hugging Face upvotes → best unseen paper
           → plan through the LLM hub (hub-long) → schema + number check (one retry) → story (origin research) + video
           a failed plan is kept on the Research page with its reason, and the next topic's paper is tried
every 4 h  video-render (C2): sees the research story, animates its stored plan (scenes renderer), saves the video
           for review; caption names the paper ("Sources: arXiv <id>") and says the voice is AI-generated
review     /admin/content/videos, the same Approve, Reject and Make again as news videos
posting    C2 Instagram (armadillo.14245158, decision 1) and C3 YouTube once connected, after your approval only
```

| Piece | Path |
|---|---|
| Tables (`content.papers`, `content.research_topics`, `content.research_settings`), worker `content.research_*`, admin `public.content_admin_research*`, research stories (`origin = 'research'`) | `supabase/migrations/20261224100000_content_research_r2.sql` |
| SQL tests (storing, queueing, topics in turn, admin, access) | `supabase/tests/46_research_test.sql` |
| Daily job, repo | `services/content/src/research/jobs.ts` (`runResearchFind`), `services/content/src/research/db.ts` |
| Render branch for research stories | `services/content/src/video/jobs.ts` (`renderResearchJob`) |
| Schedule | `.github/workflows/content-video.yml` (`research-find`, 05:50 IST) |
| Admin page | `apps/web/src/app/(app)/admin/content/research/` (Admin > Content > Research) |

Switching it on (Rishi):
1. Merge the R2 pull request, then apply the new migration to production with `db-migrate-prod` (dry run first, then
   apply), as for every migration.
2. The C1 and C2 setup must be in place: `CONTENT_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and the LLM hub
   variables ([../llm-hub.md](../llm-hub.md)). Without the hub the job logs "no AI model set" and plans nothing.
3. Admin > Content > Research: tick **Make research videos every day**, pick 1 to 3 a day, and edit the topics if you
   like. To try it at once: Actions > content-video > Run workflow > `research-find`, then `video-render`.
4. Approve each video on the Videos page. Instagram posting needs section 6 done and Instagram turned on in the video
   settings.

## 12. Sources (checked 2026-12-22)

- arXiv, [Terms of Use for arXiv APIs](https://info.arxiv.org/help/api/tou.html)
- Remotion, [License FAQ](https://www.remotion.dev/docs/license/faq)
- Motion Canvas, [Switching to the GNU General Public License #1015](https://github.com/orgs/motion-canvas/discussions/1015)
- Manim Community, [repository and licence](https://github.com/ManimCommunity/manim)
- Hugging Face Daily Papers API as used by [hf_papers_tool.py](https://huggingface.co/spaces/evalstate/hf-papers/blob/main/hf_papers_tool.py)
- The three sample papers: [2612.02851](https://arxiv.org/abs/2612.02851), [2612.16400](https://arxiv.org/abs/2612.16400),
  [2609.27287](https://arxiv.org/abs/2609.27287)
