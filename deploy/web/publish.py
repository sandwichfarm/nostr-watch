"""Static-site checks and ordered S3 sync. Only the AWS CLI receives storage credentials."""
import hashlib
import json
import os
import re
import subprocess
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path("/web/apps/web")
SITE = "https://nostr.watch"
ENTRY_PAGES = ("index.html", "relays/index.html", "monitors/index.html", "operators/index.html",
               "software/index.html", "sitemap*")


def validate(started, root=ROOT):
    dist = root / "dist"
    snapshot = json.loads((root / ".cache/snapshot.json").read_text())
    meta = snapshot["meta"]
    stamp = datetime.fromisoformat(meta["fetchedAt"].replace("Z", "+00:00")).timestamp()
    if (meta["source"] not in ("rest", "nip66") or stamp < int(started) or stamp > time.time() + 1
            or not snapshot["relays"]):
        raise ValueError("No live snapshot from this build")
    for name in (*ENTRY_PAGES[:-1], "sitemap.xml", "404.html", ".well-known/nostr.json"):
        if not (dist / name).is_file() or not (dist / name).stat().st_size:
            raise ValueError("Incomplete static output")
    if not any((dist / "_astro").iterdir()) or any(p.is_symlink() for p in dist.rglob("*")):
        raise ValueError("Missing assets or unexpected symlink")
    return {"fetched": meta["fetchedAt"], "source": meta["source"], "relays": len(snapshot["relays"]),
            "index": hashlib.sha256((dist / "index.html").read_bytes()).hexdigest()}


def bucket():
    # The private bootstrap pins the zone by production hostname before locking both values.
    name = os.environ["DEPLOY_S3_BUCKET"]
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]+-production", name) or name != os.environ["DEPLOY_S3_ACCESS_KEY_ID"]:
        raise ValueError("Unexpected bucket or zone key")
    return name


def storage_env():
    endpoint = urlsplit(os.environ["DEPLOY_S3_ENDPOINT"])
    if (not os.environ["DEPLOY_S3_SECRET_ACCESS_KEY"] or os.environ["DEPLOY_S3_REGION"] != "de"
            or endpoint.scheme != "https" or not endpoint.hostname or endpoint.username or endpoint.password
            or not endpoint.hostname.endswith((".bunnycdn.com", ".bunny.net"))
            or endpoint.path not in ("", "/") or endpoint.query or endpoint.fragment):
        raise ValueError("Refusing unexpected storage settings")
    return {
        "PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "AWS_CONFIG_FILE": "/opt/deploy/aws-config",
        "AWS_ACCESS_KEY_ID": bucket(),
        "AWS_SECRET_ACCESS_KEY": os.environ["DEPLOY_S3_SECRET_ACCESS_KEY"],
        "AWS_ENDPOINT_URL": os.environ["DEPLOY_S3_ENDPOINT"],
        "AWS_DEFAULT_REGION": os.environ["DEPLOY_S3_REGION"],
        "AWS_EC2_METADATA_DISABLED": "true", "AWS_REQUEST_CHECKSUM_CALCULATION": "when_required",
        "AWS_RESPONSE_CHECKSUM_VALIDATION": "when_required", "AWS_RETRY_MODE": "standard",
        "AWS_MAX_ATTEMPTS": "8", "AWS_PAGER": "",
    }


def stages():
    destination = "s3://" + bucket()
    exclude = [arg for path in ENTRY_PAGES for arg in ("--exclude", path)]
    yield "assets", [["dist/_astro", destination + "/_astro"]]
    yield "relay details", [
        ["dist", destination, "--exclude", "*", "--include", f"relays/*/{tab}/*"]
        for tab in ("checks", "info", "audit", "geo")
    ]
    yield "remaining pages", [["dist", destination, "--exclude", "_astro/*", *exclude]]
    # Old hashed assets must remain available to visitors who opened an earlier page.
    yield "entry pages and cleanup", [["dist", destination, "--exclude", "_astro/*", "--delete"]]


def aws_batch(commands, guard, timeout=3600):
    # Wait for *all* siblings, including after a failure, before returning the publish lock.
    procs = []
    deadline = time.monotonic() + timeout
    try:
        for args in commands:
            procs.append(subprocess.Popen(
                ["/opt/aws/aws", *args], cwd=ROOT, env=storage_env(), user=10082, group=10082,
                extra_groups=[], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                pass_fds=(guard.fileno(),), start_new_session=True,
            ))
        codes = [p.wait(timeout=max(1, deadline - time.monotonic())) for p in procs]
        if any(codes):
            raise RuntimeError("Storage request failed")
    finally:
        for p in procs:
            if p.poll() is None:
                p.kill()
            p.wait()


def check_storage(guard):
    aws_batch([["s3api", "head-object", "--bucket", bucket(), "--key", "index.html"]], guard, timeout=120)


def live_hash():
    result = subprocess.run(["/usr/bin/curl", "-q", "--fail", "--silent", "--max-time", "20", SITE + "/"],
                            env={}, capture_output=True, timeout=25)
    return hashlib.sha256(result.stdout).hexdigest() if result.returncode == 0 else None


def publish(guard, expected):
    for phase, commands in stages():
        print(f"publish: {phase}", flush=True)
        aws_batch([["s3", "sync", *cmd, "--only-show-errors", "--no-follow-symlinks"]
                   for cmd in commands], guard)
    print("publish: verifying public home page", flush=True)
    for _ in range(30):
        if live_hash() == expected:
            return
        time.sleep(10)
    raise RuntimeError("Public site did not converge")
