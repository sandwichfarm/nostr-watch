#!/usr/bin/env bash
# Exercise Coolify's build command with a synthetic runtime env file.
set -euo pipefail
cd "$(dirname "$0")/../../.."
name="nw-compose-test-$$"
file="$(mktemp)"
cleanup() {
  unlink "$file"
  docker image rm "$name-mirror" "$name-deployer" >/dev/null 2>&1 || true
}
trap cleanup EXIT
sha="$(git rev-parse HEAD)"
unset SOURCE_COMMIT
printf '%s\n' "SOURCE_COMMIT=$sha" 'CONTROL_IP=192.168.10.32' 'GOGS_HOST=gogs.invalid' 'COOLIFY_HOST=coolify.invalid' > "$file"
for key in SOCKS5_PROXY MIRROR_PASSWORD WEBHOOK_SECRET DEPLOY_S3_BUCKET DEPLOY_S3_ACCESS_KEY_ID \
           DEPLOY_S3_SECRET_ACCESS_KEY DEPLOY_S3_ENDPOINT DEPLOY_S3_REGION; do
  printf '%s=fixture\n' "$key"
done >> "$file"
docker compose --env-file "$file" -p "$name" -f compose.web-deploy.yaml build --build-arg SOURCE_COMMIT mirror deployer
for service in mirror deployer; do
  docker run --rm --network none "$name-$service" -c '
import os, state, sys
assert not state.egress_ready()
assert os.environ["SOURCE_COMMIT"] == sys.argv[1]
assert not any(k.startswith("DEPLOY_S3_") or k in ("SOCKS5_PROXY", "WEBHOOK_SECRET", "MIRROR_PASSWORD")
               for k in os.environ)
' "$sha"
done
docker run --rm -i --network none --user 0:10082 --cap-drop ALL \
  --cap-add SETUID --cap-add SETGID --cap-add KILL "$name-deployer" - < deploy/web/tests/storage.py
