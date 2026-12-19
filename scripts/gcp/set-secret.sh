#!/usr/bin/env bash
# Store one runtime secret in Secret Manager without it showing on screen or in shell history.
#   bash scripts/gcp/set-secret.sh supabase-secret-key
# Run it again to replace a value (adds a new version and disables the old one).
set -euo pipefail
NAME="${1:?usage: set-secret.sh <name>  (see docs/cloud-run.md for the names)}"
case "$NAME" in
  supabase-secret-key|razorpay-key-id|razorpay-key-secret|razorpay-webhook-secret|notify-database-url|internal-hmac-secret|resend-api-key) ;;
  *) echo "Unknown name: $NAME (see docs/cloud-run.md)" >&2; exit 1 ;;
esac
read -rsp "Paste the value for $NAME, then press Enter: " value; echo
[ -n "$value" ] || { echo "Empty value, nothing saved." >&2; exit 1; }
if gcloud secrets describe "$NAME" >/dev/null 2>&1; then
  old="$(gcloud secrets versions list "$NAME" --filter state=ENABLED --format 'value(name)' | tr '\n' ' ')"
  printf '%s' "$value" | gcloud secrets versions add "$NAME" --data-file=- >/dev/null
  for v in $old; do gcloud secrets versions disable "$v" --secret "$NAME" >/dev/null; done
else
  printf '%s' "$value" | gcloud secrets create "$NAME" --replication-policy automatic --data-file=- >/dev/null
fi
unset value
echo "Saved $NAME. The next deploy picks it up."
