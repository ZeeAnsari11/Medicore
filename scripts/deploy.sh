#!/usr/bin/env bash
# Merge a branch into production, push it, then deploy to Vercel.
#
# Usage (from anywhere):
#   scripts/deploy.sh <branch-to-merge> [web|api|both]
#   scripts/deploy.sh --no-merge [web|api|both]     deploy production as it is
#
# The target defaults to "web". Pushing to GitHub never deploys by itself
# (production builds are skipped on git pushes), so this script is the deploy.
set -euo pipefail

ORG_ID="team_8GCqI7J3JFwl8N8CW6SXtp5C"
WEB_ID="prj_PZHNG0UkECSY54nm8JadGKMiGLA6"
API_ID="prj_nOW0Lvh8xR8aR3vKyNT0y2lGofm4"
PROD_BRANCH="production"

MERGE_BRANCH="${1:-}"
TARGET="${2:-web}"

if [[ -z "$MERGE_BRANCH" ]]; then
  echo "Usage: scripts/deploy.sh <branch-to-merge> [web|api|both]  (or --no-merge)" >&2
  exit 1
fi
case "$TARGET" in web|api|both) ;; *) echo "Target must be web, api or both" >&2; exit 1 ;; esac

cd "$(git rev-parse --show-toplevel)"
echo "Repo: $(pwd)"

if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "You have uncommitted changes to tracked files. Commit or stash them first." >&2
  exit 1
fi

git fetch origin

git checkout "$PROD_BRANCH"
git pull origin "$PROD_BRANCH"

if [[ "$MERGE_BRANCH" != "--no-merge" ]]; then
  git merge "$MERGE_BRANCH"
  git push origin "$PROD_BRANCH"
fi

echo
echo "About to deploy '$PROD_BRANCH' ($(git rev-parse --short HEAD)) to PRODUCTION: $TARGET"
read -r -p "Type 'deploy' to continue: " answer
[[ "$answer" == "deploy" ]] || { echo "Cancelled. Nothing was deployed."; exit 1; }

mkdir -p .vercel
LINK=".vercel/project.json"
BACKUP="$(mktemp)"
[[ -f "$LINK" ]] && cp "$LINK" "$BACKUP"
restore() { [[ -s "$BACKUP" ]] && cp "$BACKUP" "$LINK"; rm -f "$BACKUP"; }
trap restore EXIT

deploy() { # $1 project id, $2 project name
  printf '{"projectId":"%s","orgId":"%s","projectName":"%s"}' "$1" "$ORG_ID" "$2" > "$LINK"
  echo "== Deploying $2"
  npx --yes vercel@latest deploy --prod --yes --archive=tgz
}

[[ "$TARGET" == "web" || "$TARGET" == "both" ]] && deploy "$WEB_ID" medicore-web
[[ "$TARGET" == "api" || "$TARGET" == "both" ]] && deploy "$API_ID" medicore-api

echo "Done."
