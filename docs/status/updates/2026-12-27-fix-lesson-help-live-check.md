# 2026-12-27: lesson help, fixes from the live check

Checked on https://shipaiacademy.com with the [TEST] instructor account after PR #161 and its migration.

- Works: Ada explains the open lesson, **Read** finds and opens real pages (they wait on Approvals), and a [TEST] lesson question went
  through the help desk with the lesson look-up and the Quality gate in under a minute, to Approvals.
- Fixed: **Try it** found nothing because the GitHub search words were too narrow. It now runs one short and one broad search.
- Fixed: a lesson question that mentions a word like account or price was filed as an account or money matter, so it counted as
  critical.
- Fixed: help replies are plain text in short paragraphs, without `*` marks. Ada's chat shows *italics* and keeps step numbers.
- An empty **Try it** result is kept for a week for that lesson, so test the fix on another lesson. No migration.
