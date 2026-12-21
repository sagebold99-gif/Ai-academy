#!/usr/bin/env bash
# Quick check that a deployed AI Academy site answers. Reads only: no sign-in, no forms, no data written.
#   bash scripts/smoke-test.sh https://ai-academy-web-395335161231.asia-south1.run.app
# Exits non-zero if any check fails. Used after every production deploy (docs/RELEASE-PLAN.md).
set -uo pipefail
base="${1:?usage: smoke-test.sh <site-url>}"
base="${base%/}"
fail=0
check() { # path, expected codes (space separated), label
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$base$1")"; code="${code:-000}"
  if [[ " $2 " == *" $code "* ]]; then echo "ok    $code  $3 ($1)"; else echo "FAIL  $code  $3 ($1), expected $2"; fail=1; fi
}
check /api/health        "200"         "health"
check /                  "200"         "home page"
check /courses           "200"         "course catalogue (reads the database)"
check /certificates      "200"         "certificate lookup page"
check /login             "200"         "sign-in page"
check /news              "200"         "AI news page"
check /dashboard         "200 302 303 307 308" "dashboard sends visitors to sign-in"
check /admin             "200 302 303 307 308 403 404" "admin is not open to visitors"

headers="$(curl -s -D - -o /dev/null --max-time 30 "$base/")"
for h in strict-transport-security content-security-policy x-content-type-options; do
  if grep -qi "^$h:" <<<"$headers"; then echo "ok          header $h"; else echo "FAIL        header $h missing"; fail=1; fi
done

body="$(curl -s --max-time 30 "$base/api/health")"
[[ "$body" == *'"ok":true'* ]] || { echo "FAIL        /api/health body: $body"; fail=1; }

if [ "$fail" = 0 ]; then echo "All smoke checks passed for $base"; else echo "Some smoke checks failed for $base"; fi
exit "$fail"
