# Career page: scenes, skill check and practice plan

_Last updated 2026-12-25. Phase 1 of the career page plan; approved by Rishi on 2026-12-25._

Three soft skills to start with: giving bad news early, saying no and negotiating, listening and asking good questions.

| Part | Where | Who |
|---|---|---|
| A sample one-minute scene | `/careers` | Everyone |
| Skill check: 12 work situations, pick the best and the worst reply | `/dashboard/skills` | Signed-in adults who agree to the storage notice |
| Result and practice plan, weakest skill first | `/dashboard/skills`; the next step also shows on `/careers` | Only that learner |
| Free course "Soft Skills for AI Careers", 3 modules, 9 lessons | `/courses/soft-skills-for-ai-careers` | Everyone |
| Totals per skill | Admin > Learning | Staff, once 10 people have finished |

## Decisions

| Decision | Why |
|---|---|
| Called a "skill check", never a psychometric test | It is practice written by us and has not been validated. The page says so |
| Results are private and only order the practice | A learner answers honestly only if nothing depends on it. No email, certificate, leaderboard, employer or AI model gets a result |
| Points are worked out in Postgres (`skill_check_submit`) | The key never reaches the browser before the check is submitted. 1 point for the best reply, 1 for the worst, 8 a skill |
| The key lives only in the database | This repo is public. The situations and the course text are loaded with a private SQL file |
| Opens by itself | `skill_check_is_open()`: every active skill has 4 active situations and its course is published. Until then `/careers` shows only the scene, and staff can try the check |
| Deleted on request, with the account, or after 12 months | Consent-based data. The clock calls `skill_check_purge` on every tick. Backup copies go within 30 days after that |
| Scenes are files in `apps/web/public/scenes/` | No YouTube upload, cookies or ads, and the player can stop for the question. Trade-off: about 3 MB a scene in the repo and on the host's bandwidth. Move them to Storage once there are more than about 20 |
| The 1:1 session card shows only to learners who can book | Sessions come with a live cohort ([course-tiers.md](course-tiers.md)) |

## Data

Migration `20261228100000_career_skill_check.sql`: `career_skills`, `career_situations` (holds the key),
`skill_checks`, `skill_check_answers`. RLS is on with no grants, so everything goes through security-definer functions
that check the user. Tests: `supabase/tests/99_career_skill_check_test.sql`.

## Scenes

A scene is a `scene` block in a lesson ([interactive-lessons.md](interactive-lessons.md)). The video stops at `ask`,
the learner chooses, and "Watch a strong reply" plays from `reply`. Videos are drawn in code with synthetic voices, so
there are no actors or stock footage. The source is in the project files, not here. Add `name.mp4` (720p, H.264 + AAC)
and a poster `name.jpg`; the block accepts only `/scenes/` paths.

## Going live

1. Merge, and wait for the deploy.
2. GitHub > Actions > db-migrate-prod: dry run, then with "apply" ticked.
3. Supabase > SQL editor: paste the private load file. The course arrives as a draft, and running it again is safe.
4. Try the check at `/dashboard/skills` as staff, then publish the course. That opens the check to learners.

To close the check again, unpublish the course or set `active = false` on every skill.
