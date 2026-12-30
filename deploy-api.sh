#!/bin/bash
# Deploys chess-api to Google Cloud Run.
# Usage: ./deploy-api.sh YOUR_GCP_PROJECT_ID your-github-username
set -e

PROJECT_ID="${1:?Usage: ./deploy-api.sh PROJECT_ID GITHUB_USERNAME}"
GH_USER_RAW="${2:?Usage: ./deploy-api.sh PROJECT_ID GITHUB_USERNAME}"
GH_USER="$(echo "$GH_USER_RAW" | tr '[:upper:]' '[:lower:]')"   # Pages addresses are lowercase
REGION="us-central1"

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
  --set-env-vars "ALLOWED_ORIGINS=https://${GH_USER}.github.io"

echo
echo "Service URL (use it as VITE_API_URL in GitHub):"
gcloud run services describe chess-api --region "$REGION" --format "value(status.url)"
