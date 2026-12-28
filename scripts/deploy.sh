#!/usr/bin/env bash
# Updates the VPS to the latest main and restarts the production stack.
#
# GitHub Actions runs it over SSH as the `starreel` user. That user's authorized key is
# pinned to this script (command="..." in authorized_keys), so the key cannot run anything
# else. It can also be run by hand on the VPS: bash scripts/deploy.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRANCH="${DEPLOY_BRANCH:-main}"
COMPOSE=(docker compose -f docker-compose.yml -f docker/compose.prod.yml)

cd "$REPO_DIR"
log() { printf '[deploy %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }

# Only one deployment at a time, even if two pushes land close together.
exec 9>"$REPO_DIR/.deploy.lock"
flock -n 9 || { log "another deployment is running"; exit 1; }

[ -f .env ] || { log ".env is missing in $REPO_DIR; create it first (docs/deployment.md)"; exit 1; }

log "fetching origin/$BRANCH"
git fetch --quiet origin "$BRANCH"
before="$(git rev-parse HEAD)"
# The VPS never edits tracked files, so it follows main exactly. .env is ignored by Git and stays.
git checkout --quiet "$BRANCH"
git reset --quiet --hard "origin/$BRANCH"
after="$(git rev-parse HEAD)"
log "commit ${before:0:7} -> ${after:0:7}"

# Re-run this script from the new commit if the deploy steps themselves changed.
if [ "${DEPLOY_REEXEC:-}" != 1 ] && ! git diff --quiet "$before" "$after" -- scripts/deploy.sh; then
  log "deploy script changed, restarting with the new version"
  exec 9>&-
  DEPLOY_REEXEC=1 exec bash "$REPO_DIR/scripts/deploy.sh"
fi

log "building and starting containers"
"${COMPOSE[@]}" up -d --build --remove-orphans

log "waiting for the services to become healthy"
for _ in $(seq 1 60); do
  unhealthy="$("${COMPOSE[@]}" ps --format '{{.Service}} {{.Health}}' | awk '$2 != "" && $2 != "healthy" {print $1}')"
  [ -z "$unhealthy" ] && break
  sleep 5
done
if [ -n "$unhealthy" ]; then
  log "still not healthy: $unhealthy"
  "${COMPOSE[@]}" ps
  "${COMPOSE[@]}" logs --tail=40 $unhealthy
  exit 1
fi

domain="$(grep -E '^SITE_DOMAIN=' .env | cut -d= -f2-)"
if [ -n "$domain" ]; then
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$domain/api/health" || true)"
  log "https://$domain/api/health -> $code"
  [ "$code" = 200 ] || exit 1
fi

# Remove dangling images left by rebuilds so the disk does not fill up.
docker image prune -f >/dev/null
log "deployed ${after:0:7}"
