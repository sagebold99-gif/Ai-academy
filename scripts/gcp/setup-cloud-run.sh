#!/usr/bin/env bash
# One-time Google Cloud setup for AI Academy on Cloud Run. Run it in Cloud Shell, as the project owner:
#   bash scripts/gcp/setup-cloud-run.sh <PROJECT_ID>
# Safe to run again: every step skips what already exists.
# It creates no keys. GitHub Actions signs in with Workload Identity Federation, and only from
# this repository's main branch. Plan: docs/hosting-and-reliability.md, setup: docs/cloud-run.md.
set -euo pipefail

PROJECT_ID="${1:?usage: setup-cloud-run.sh <PROJECT_ID>}"
REGION="${REGION:-asia-south1}"
REPO="sagebold99-gif/Ai-academy"
REPO_ID="1501778937"          # GitHub's numeric id for $REPO; survives renames and can't be re-registered by others
AR_REPO="ai-academy"
POOL="github"
PROVIDER="ai-academy"

gcloud config set project "$PROJECT_ID" >/dev/null
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
say() { printf '\n== %s\n' "$*"; }

say "Turning on the services Cloud Run needs"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudscheduler.googleapis.com \
  secretmanager.googleapis.com iamcredentials.googleapis.com sts.googleapis.com iam.googleapis.com

say "Image store (Artifact Registry, $REGION), keeping only recent images"
if ! gcloud artifacts repositories describe "$AR_REPO" --location "$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$AR_REPO" --repository-format docker --location "$REGION" \
    --description "AI Academy container images"
fi
policy="$(mktemp)"
cat > "$policy" <<'JSON'
[
  {"name": "keep-recent", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 3}},
  {"name": "delete-older", "action": {"type": "Delete"}, "condition": {"tagState": "any", "olderThan": "7d"}}
]
JSON
gcloud artifacts repositories set-cleanup-policies "$AR_REPO" --location "$REGION" --policy "$policy" --no-dry-run >/dev/null
rm -f "$policy"

say "Service accounts"
created=0
sa() { # name, description
  gcloud iam service-accounts describe "$1@$PROJECT_ID.iam.gserviceaccount.com" >/dev/null 2>&1 ||
    { gcloud iam service-accounts create "$1" --display-name "$2" && created=1; }
}
sa ai-academy-deployer  "GitHub Actions deploys AI Academy"
sa ai-academy-web       "AI Academy web app at runtime"
sa ai-academy-notify    "AI Academy email service at runtime"
sa ai-academy-scheduler "Calls the AI Academy email service"
DEPLOYER="ai-academy-deployer@$PROJECT_ID.iam.gserviceaccount.com"
WEB_SA="ai-academy-web@$PROJECT_ID.iam.gserviceaccount.com"
NOTIFY_SA="ai-academy-notify@$PROJECT_ID.iam.gserviceaccount.com"
SCHED_SA="ai-academy-scheduler@$PROJECT_ID.iam.gserviceaccount.com"
[ "$created" = 1 ] && { echo "Waiting 20 s for the new accounts to be visible to IAM"; sleep 20; }

bind() { gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$1" --role "$2" --condition None >/dev/null; }
bind "$DEPLOYER"  roles/run.admin                      # deploy the service and the job
bind "$DEPLOYER"  roles/artifactregistry.writer        # push images
bind "$DEPLOYER"  roles/secretmanager.viewer           # see which secrets exist (not their values)
bind "$WEB_SA"    roles/secretmanager.secretAccessor   # read its secrets at runtime
bind "$NOTIFY_SA" roles/secretmanager.secretAccessor
bind "$SCHED_SA"  roles/run.invoker                    # call the private email service
for runtime in "$WEB_SA" "$NOTIFY_SA"; do               # the deployer may run things as these two only
  gcloud iam service-accounts add-iam-policy-binding "$runtime" \
    --member "serviceAccount:$DEPLOYER" --role roles/iam.serviceAccountUser >/dev/null
done

say "GitHub sign-in without keys (Workload Identity Federation): only $REPO, only its main branch"
gcloud iam workload-identity-pools describe "$POOL" --location global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create "$POOL" --location global --display-name "GitHub Actions"
if ! gcloud iam workload-identity-pools providers describe "$PROVIDER" --location global \
     --workload-identity-pool "$POOL" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --location global \
    --workload-identity-pool "$POOL" --display-name "AI Academy repo" \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref" \
    --attribute-condition "assertion.repository_id == '$REPO_ID' && assertion.ref == 'refs/heads/main'"
fi
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID" >/dev/null

say "Email schedule permissions (the deploy creates the every-minute schedule once the email service exists)"
bind "$DEPLOYER" roles/cloudscheduler.admin            # lets the deploy create and update the schedule
gcloud iam service-accounts add-iam-policy-binding "$SCHED_SA" \
  --member "serviceAccount:$DEPLOYER" --role roles/iam.serviceAccountUser >/dev/null

cat <<OUT

Done. Add these in GitHub: repository Settings > Secrets and variables > Actions > Variables tab
(they are not secret, so they go under Variables):

  GCP_PROJECT_ID    $PROJECT_ID
  GCP_WIF_PROVIDER  projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER
  GCP_DEPLOY_SA     $DEPLOYER
  NEXT_PUBLIC_SITE_URL                  https://ai-academy-web-$PROJECT_NUMBER.$REGION.run.app   (your domain later)
  NEXT_PUBLIC_SUPABASE_URL              same value as in Vercel
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY  same value as in Vercel

Then add the app's secrets with: bash scripts/gcp/set-secret.sh <name>
(see docs/cloud-run.md for the list). Nothing deploys until GCP_PROJECT_ID is set.
OUT
