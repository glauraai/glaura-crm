#!/usr/bin/env bash
#
# Build the CRM image on the Nuremberg host itself (no GitHub Actions, no
# registry). Sends a clean `git archive` of the commit as the build context.
#
#   bash scripts/build-on-server.sh            # origin/main
#   bash scripts/build-on-server.sh <sha|ref>
#
# Tags ghcr.io/glaura-ai/glaura-crm:latest (what docker-compose.yml runs) and
# :sha-<full sha> (for rollback). Deploy afterwards WITHOUT `docker compose pull`,
# which would replace the local build with the old GHCR image.
set -euo pipefail

HOST="${CRM_HOST:-root@188.245.250.151}"
IMAGE="ghcr.io/glaura-ai/glaura-crm"
# Build cache kept on the host after each build (each build adds several GB).
CACHE_KEEP="${CRM_BUILD_CACHE_KEEP:-4gb}"

git fetch -q origin
SHA="$(git rev-parse --verify "${1:-origin/main}^{commit}")"
echo "==> Building ${IMAGE}:sha-${SHA} on ${HOST}"

git archive "${SHA}" | ssh "${HOST}" "docker build --quiet \
  --label org.opencontainers.image.revision=${SHA} \
  --label org.opencontainers.image.source=https://github.com/glaura-ai/glaura-crm \
  -t ${IMAGE}:latest -t ${IMAGE}:sha-${SHA} -"

echo "==> Built ${IMAGE}:latest = sha-${SHA}"

# Cap the host build cache so repeated deploys do not fill the disk. Never
# fails the build: the image is already tagged at this point.
ssh "${HOST}" "docker builder prune -f --keep-storage ${CACHE_KEEP} >/dev/null && df -h / | tail -1" \
  || echo "==> Warning: build cache prune failed (image is built, safe to deploy)"
