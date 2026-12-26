#!/usr/bin/env bash
# Collector on Google Cloud: four Cloud Run jobs started by Cloud Scheduler.
# Safe to run again; run it after changing job code. Needs gcloud (signed in) and podman.
#   PROJECT=<id> bash deploy/gcp/deploy.sh
set -euo pipefail
: "${PROJECT:?set PROJECT to the Google Cloud project id}"
cd "$(dirname "$0")/../.."
REGION=asia-south1
REPO=$REGION-docker.pkg.dev/$PROJECT/moviemagic
IMAGE=$REPO/cron:$(date +%Y%m%d-%H%M%S)
RUNNER=moviemagic-collector@$PROJECT.iam.gserviceaccount.com
CALLER=moviemagic-scheduler@$PROJECT.iam.gserviceaccount.com
g() { gcloud --project "$PROJECT" --quiet "$@"; }

build=$(mktemp -d); trap 'rm -rf "$build"' EXIT
npx esbuild scripts/cron.ts --bundle --platform=node --target=node22 --format=esm --log-level=warning \
  --define:import.meta.main=false \
  --outfile="$build/cron.mjs" --banner:js="import{createRequire as __r}from'node:module';const require=__r(import.meta.url);const __filename='/app/cron.mjs',__dirname='/app';"
podman build -q -t "$IMAGE" -f deploy/gcp/Dockerfile "$build"
gcloud auth print-access-token | podman login -u oauth2accesstoken --password-stdin "$REGION-docker.pkg.dev"
podman push -q "$IMAGE"

job() { # name, args, time limit, schedule (IST)
  g run jobs deploy "moviemagic-$1" --region $REGION --image "$IMAGE" --args "$1" \
    --service-account "$RUNNER" --set-secrets DATABASE_URL=moviemagic-database-url:latest \
    --cpu 1 --memory 512Mi --max-retries 0 --task-timeout "$2"
  g run jobs add-iam-policy-binding "moviemagic-$1" --region $REGION --member "serviceAccount:$CALLER" --role roles/run.invoker >/dev/null
  local verb=create
  g scheduler jobs describe "moviemagic-$1" --location $REGION >/dev/null 2>&1 && verb=update
  g scheduler jobs $verb http "moviemagic-$1" --location $REGION --schedule "$3" --time-zone Asia/Kolkata \
    --uri "https://run.googleapis.com/v2/projects/$PROJECT/locations/$REGION/jobs/moviemagic-$1:run" \
    --http-method POST --oauth-service-account-email "$CALLER" >/dev/null
}
job shows 50m "0 7-23 * * *"
job seats 6m "10,30,50 8-22 * * *"
job nightly 125m "35 1-3 * * *"
job india 30m "12 0,4-23 * * *"
