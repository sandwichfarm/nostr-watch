"""Follow GitHub main without running upstream code or holding a Coolify API token."""
import base64
import hashlib
import hmac
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import uuid

from state import egress_ready, lock, read, revision, wait_for_egress, write

GITHUB = "https://github.com/sandwichfarm/nostr-watch.git"
REPO = "owner/nostr-watch"
REF = "refs/heads/main"
POLL = 30
RETRY = 600


def origin(key):
    host = os.environ[key]
    if not re.fullmatch(r"[a-zA-Z0-9.-]+", host):
        raise ValueError("Invalid control host")
    return "https://" + host


def git(*args, private=False):
    env = {"PATH": "/usr/bin:/bin", "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1",
           "HOME": "/nonexistent", "GIT_ALLOW_PROTOCOL": "https"}
    if private:
        auth = base64.b64encode(("nostr-watch-sync:" + os.environ["MIRROR_PASSWORD"]).encode()).decode()
        env.update(GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0="http.extraHeader",
                   GIT_CONFIG_VALUE_0="Authorization: Basic " + auth)
    return subprocess.run(
        ["git", "-c", "http.followRedirects=false", "-c", "core.hooksPath=/dev/null", *args],
        cwd="/mirror", check=True, timeout=300, capture_output=True, env=env, text=True,
    ).stdout.strip()


def head(remote, private=False):
    return revision(git("ls-remote", "--exit-code", remote, REF, private=private).split()[0])


def sync(want):
    remote = f"{origin('GOGS_HOST')}/{REPO}.git"
    current = head(remote, private=True)
    if current != want:
        # Seed history from the LAN so GitHub only sends the delta. Never merge or force-push.
        git("init", "--bare", "-q")
        git("fetch", "--no-tags", remote, REF, private=True)
        git("update-ref", "refs/heads/base", "FETCH_HEAD")
        git("fetch", "--no-tags", GITHUB, REF)
        want = revision(git("rev-parse", "FETCH_HEAD"))
        git("merge-base", "--is-ancestor", current, want)
        git("push", remote, f"{want}:{REF}", private=True)
        if head(remote, private=True) != want:
            raise RuntimeError("Mirror changed during push")
    return want


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def notify(sha):
    # The Gogs repository and its verified commit identify this application in Coolify.
    body = json.dumps({
        "ref": REF, "after": sha, "repository": {"full_name": REPO},
        "commits": [{"id": sha, "message": "Mirror GitHub main", "modified": ["compose.web-deploy.yaml"]}],
    }).encode()
    secret = os.environ["WEBHOOK_SECRET"].encode()
    if not secret:
        raise ValueError
    signature = hmac.new(secret, body, hashlib.sha256).hexdigest()
    request = urllib.request.Request(origin("COOLIFY_HOST") + "/webhooks/source/gitea/events/manual",
        data=body, headers={"Content-Type": "application/json", "X-Gitea-Event": "push",
                            "X-Gitea-Delivery": str(uuid.uuid4()), "X-Hub-Signature-256": "sha256=" + signature})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    with opener.open(request, timeout=25) as response:
        result = json.load(response)
    if (len(result) != 1 or result[0].get("application_name") != "nostr-watch-web"
            or result[0].get("status") != "success"):
        raise RuntimeError("Deployment was not acknowledged")


def tick(running):
    want = head(GITHUB)
    # Fence a build immediately, even when the mirror or control plane is temporarily unavailable.
    write("desired", sha=want, checked=time.time())
    if want == running:
        return
    last = read("queued")
    if last.get("sha") == want and time.time() - last["at"] < RETRY:
        return
    want = sync(want)
    write("desired", sha=want, checked=time.time())
    if want == running:
        return
    # A publish in progress gets to finish, including the live check. The next poll uses latest main.
    with lock("publish.lock") as guard:
        if guard is None:
            print(f"mirror: {want[:12]} ready, awaiting current publication")
            return
        notify(want)
        write("queued", sha=want, at=time.time())
        print(f"mirror: queued {want[:12]} via Coolify")


def main():
    os.umask(0o007)
    running = revision(os.environ.get("SOURCE_COMMIT"))
    if sys.argv[1:] == ["health"]:
        if not egress_ready():
            sys.exit(1)
        sys.exit(0 if time.time() - read("desired").get("checked", 0) < 420 else 1)
    wait_for_egress()
    print(f"mirror: watching GitHub main every {POLL}s, running {running[:12]}")
    while True:
        try:
            with lock("mirror.lock") as guard:
                if guard:
                    tick(running)
        except Exception as error:
            print(f"mirror: {type(error).__name__}, retrying in {POLL}s")
        time.sleep(POLL)


if __name__ == "__main__":
    main()
