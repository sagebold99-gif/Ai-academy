# Status updates, one file per PR

Each pull request adds one file here instead of a line at the top of [../../STATUS.md](../../STATUS.md).
When every PR wrote its line in the same place, the second PR to merge always hit a merge conflict
("This branch has conflicts that must be resolved").

Name: `YYYY-MM-DD-<branch-name>.md`, for example `2026-12-27-feat-prompt-sail-logo.md`.

Content: one or two plain sentences, the same kind of line the Summary used to hold.

```md
_2026-12-27: new logo PR open (Prompt Sail mark on the header, favicon and link previews; no database change): [brand.md](../../brand.md)._
```

When the PR merges, edit your own file if the wording should change (for example "PR open" to "merged (#147)").
Never edit another PR's file. Files sort by date, oldest first.
