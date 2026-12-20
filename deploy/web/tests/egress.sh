#!/usr/bin/env bash
# A private test network, synthetic credentials and a SOCKS5 fixture that has no forwarding code.
set -euo pipefail
cd "$(dirname "$0")/../../.."
name="nw-egress-test-$$"
image="python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e"
cleanup() {
  docker stop -t 2 "$name" "$name-proxy" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
  docker image rm "$name" >/dev/null 2>&1 || true
}
docker build --network=none -q -t "$name" deploy/web/egress
docker network create "$name" >/dev/null
trap cleanup EXIT
docker run --rm -d --name "$name-proxy" --network "$name" \
  -v "$PWD/deploy/web/tests/socks.py:/socks.py:ro" "$image" python /socks.py >/dev/null
docker run --rm -d --name "$name" --network "$name" --init --read-only --tmpfs /run --tmpfs /tmp \
  --cap-drop ALL --cap-add NET_ADMIN --cap-add SETUID --cap-add SETGID --security-opt no-new-privileges \
  -e "SOCKS5_PROXY=socks5://test:x%3Ay%40z@$name-proxy" -e CONTROL_IP=192.168.10.32 "$name" >/dev/null
for _ in {1..20}; do
  if docker exec "$name" python -I /egress.py health 2>/dev/null; then break; fi
  sleep 1
done
docker exec "$name" python -I /egress.py health
docker run --rm --network "container:$name" --cap-drop ALL --user 1000 \
  -v "$PWD/deploy/web/state.py:/state.py:ro" "$image" python -B -c 'import state; assert state.egress_ready()'
probe() {
  docker run --rm -i --network "container:$name" --cap-drop ALL --user 1000 "$image" python - "$1" <<'PY'
import ipaddress, socket, sys
assert ipaddress.ip_address(socket.gethostbyname("web.invalid")) in ipaddress.ip_network("198.18.0.0/15")
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp:
    udp.settimeout(1)
    try:
        udp.sendto(b"blocked", ("192.0.2.1", 443))
    except PermissionError:
        pass
    else:
        sys.exit("UDP bypassed the firewall")
try:
    with socket.create_connection(("web.invalid", 443), 4) as s:
        s.sendall(b"ping")
        ok = s.recv(4) == b"pong"
except OSError:
    ok = False
assert ok == (sys.argv[1] == "up")
PY
}
probe up || { docker logs "$name-proxy" 2>&1 | tail -15; exit 1; }
docker stop -t 1 "$name-proxy" >/dev/null
probe down
echo 'SOCKS5 authentication, default port, remote DNS, TCP and failure isolation passed'
