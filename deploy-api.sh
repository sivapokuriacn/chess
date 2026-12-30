#!/bin/bash
# Deploys chess-api to Google Cloud Run.
# Usage: ./deploy-api.sh YOUR_GCP_PROJECT_ID your-github-username
set -e

PROJECT_ID="${1:?Usage: ./deploy-api.sh PROJECT_ID GITHUB_USERNAME}"
GH_USER_RAW="${2:?Usage: ./deploy-api.sh PROJECT_ID GITHUB_USERNAME}"
GH_USER="$(echo "$GH_USER_RAW" | tr '[:upper:]' '[:lower:]')"   # Pages addresses are lowercase
REGION="us-central1"
# Shared key the website sends as X-API-Key. Reuse yours with: API_KEY=... ./deploy-api.sh ...
API_KEY="${API_KEY:-$(openssl rand -hex 24)}"

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

gcloud run deploy chess-api \
  --source chess-api \
  --region "$REGION" \
  --allow-unauthenticated \
  --memory 512Mi \
  --cpu 1 \
  --concurrency 8 \
  --max-instances 1 \
  --timeout 60 \
  --set-env-vars "ALLOWED_ORIGINS=https://${GH_USER}.github.io,API_KEY=${API_KEY}"

echo
echo "Service URL (use it as VITE_API_URL in GitHub):"
gcloud run services describe chess-api --region "$REGION" --format "value(status.url)"
echo
echo "Add this as a GitHub Actions variable named VITE_API_KEY, then re-run the web deploy:"
echo "$API_KEY"
