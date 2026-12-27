# Agent team, stage S2: the Planner and the weekly plan

- Status: **merged** to `main` on 2026-12-20 (PR #40). Nothing changes until a week's plan is approved:
  without an approved plan, the writer and the video maker work exactly as before.
- Asked for by Rishi on 2026-12-20 ("Start S2"), after S1 (PR #36) merged. Plan: [agent-team.md](agent-team.md).
- Owner: Rishi. Keep this page, [agent-team.md](agent-team.md), [ROADMAP.md](../ROADMAP.md) and
  [RELEASE-PLAN.md](../RELEASE-PLAN.md) in step in every agent-team pull request.

## 1. How a week works

1. **Sunday 18:00 IST, the Planner** (workflow `ops-plan`, job `plan-week`) drafts next week's plan, unless one
   exists already:
   - one item per LinkedIn and Instagram posting slot from the channel schedules, each marked academy news (with
     the academy fact chosen now, least used first, never the same fact twice on one network in a week), AI news
     (the freshest picked story when the writer drafts it) or a learning tip. The mix keeps the writer's cycle;
   - one item per video posting time, up to the daily number in the video settings. Each video is the day's best
     picked AI story, chosen when the video is made;
   - the Analyst's numbers for the week before: posts and videos that went out, video views, the best video and the
     posting hour that did best (from the C4 insights).
2. **You look at it** on Admin > Weekly plan (it also shows in Admin > Inbox and the daily digest). Press "Skip" on any
   slot, add a short brief for the writer ("mention the 3 Jan workshop"), or press "Make again" for a fresh draft.
3. **Approve this week**, once. From their next runs:
   - the **Writer** drafts each post with the planned kind, fact and brief, and leaves skipped slots empty;
   - the **video maker** (with automatic videos on) makes only as many videos a day as the plan keeps.
4. Every post and video **still waits for your approval** before it goes out, as before. Approving the plan only
   decides what gets drafted.
5. **Reopen for changes** turns an approved week back into a draft; approve it again when done.

You can also press "Plan this week" or "Plan next week" on the page at any time; slots already in the past are left
out.

## 2. Where things live

| Piece | Path |
|---|---|
| Tables `ops.plans`, `ops.work_items`; Planner `ops.plan_build`, `ops.plan_week`; Analyst `ops.week_report`; writer hand-off `ops.plan_slot`; plan checks added to `content.brand_open_slots` and `content.video_queue_picked`; inbox line; admin `public.ops_admin_plan*` | `supabase/migrations/20261222300000_ops_s2_planner.sql` |
| SQL tests (planning, edits, approval, writer and video hand-off, report, access) | `supabase/tests/45_planner_test.sql` |
| Writer following the plan (kind, fact, brief, skipped slots) | `services/content/src/brand/jobs.ts`, `brand/db.ts`, `brand/writer.ts` |
| Planner job | `services/content/src/ops.ts` (`runPlanWeek`), `.github/workflows/ops-plan.yml` |
| Admin page | `apps/web/src/app/(app)/admin/plan/`, layout in [admin-cards.md](../admin-cards.md) |

The plan tables can't be read directly by anyone: the worker (`content_service`) and admins use the functions, and
every admin change writes `audit_log` (`ops.plan_made`, `ops.plan_approved`, `ops.plan_reopened`,
`ops.plan_item_changed`). The brief goes to the language model as the owner's note, next to the academy facts; it
never changes links or source credits, which code adds.

## 3. Rishi's steps

1. Review and merge this pull request.
2. The migration reaches `ai-academy-dev` with the next `db-migrate-dev` run (needs `DEV_DATABASE_URL`).
3. Open Admin > Weekly plan and press "Plan next week" to try it. The Sunday run needs `CONTENT_DATABASE_URL`, like
   the other content jobs.

No new accounts, secrets or costs.

## 4. Limits for now

- A video item decides how many videos a day are made, not which story: the day's best picked story is chosen when
  the video is made, because news for next week doesn't exist on Sunday. Skipping a video slot doesn't move the
  posting times; approving a video still takes the next free time in the video settings.
- The Planner uses rules, not a language model: the schedule, the writer's cycle and the facts you entered.
  Topic ideas from the Analyst's numbers (which subjects did best) come later, once there are a few weeks of data.
