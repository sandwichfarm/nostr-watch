"""One scheduled or requested build at a time, with an exclusive handoff to mirror.py."""
import json
import os
import signal
import subprocess
import sys
import tempfile
import time

from mirror import GITHUB, head
from publish import SITE, check_storage, publish, validate
from state import egress_ready, lock, read, revision, wait_for_egress, write

STOP = False
RETRY = 600
BUILD_TIMEOUT = 3600


class Superseded(Exception):
    pass


def shutdown(*_):
    global STOP
    STOP = True


def hours():
    value = os.environ.get("DEPLOY_INTERVAL_HOURS") or "6"
    if not value.isascii() or not value.isdecimal() or int(value) < 1:
        raise ValueError("DEPLOY_INTERVAL_HOURS must be a positive whole number")
    return int(value)


def current(sha):
    desired = read("desired")
    return desired.get("sha") == sha and time.time() - desired.get("checked", 0) <= 180


def due(sha, mode, interval, now):
    last, failed, request = read("success"), read("failure"), read("request")
    start = last.get("start", 0)
    requested = request.get("at", 0)
    if (failed.get("sha") == sha and failed.get("mode") == mode
            and failed["start"] > start and failed["start"] >= requested):
        return failed["at"] + RETRY
    if last.get("sha") != sha or last.get("mode") != mode or requested > start:
        return now
    return start + interval * 3600


def build_env(interval):
    return {
        "PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/home/node", "CI": "true",
        "ASTRO_TELEMETRY_DISABLED": "1", "NW_PROFILE": "production",
        "NW_SITE__URL": SITE, "NW_SITE__SNAPSHOT_CADENCE": f"{interval}h",
        "NW_SNAPSHOT__LAST_GOOD": "false",
    }


def build(sha, interval):
    # Keep dependency scripts away from the supervisor, state volume and locked credentials.
    with tempfile.TemporaryFile() as output:
        p = subprocess.Popen(
            ["/bin/bash", "/opt/deploy/build.sh"], env=build_env(interval),
            user=1000, group=1000, extra_groups=[], umask=0o022, start_new_session=True,
            stdout=output, stderr=subprocess.STDOUT,
        )
        deadline = time.monotonic() + BUILD_TIMEOUT
        try:
            while p.poll() is None:
                if STOP or read("desired").get("sha") != sha:
                    raise Superseded
                if time.monotonic() > deadline:
                    raise TimeoutError
                time.sleep(2)
            if p.returncode:
                # The build sees no credentials. Keep untrusted relay and package output out of logs.
                output.seek(0)
                data = output.read()
                phase = "snapshot" if b"snapshot: FAILED" in data else "workspace or site build"
                print(f"builder: {phase} failed with exit {p.returncode}")
                raise RuntimeError
        finally:
            # Also clean up any surviving build children before granting publication.
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            p.wait()


def run(sha, mode, interval):
    started = time.time()
    job = {"sha": sha, "mode": mode, "start": started}
    phase = "building"
    try:
        write("worker", phase=phase, **job)
        print(f"builder: {sha[:12]} {mode} started")
        build(sha, interval)
        phase = "validating"
        summary = validate(started)
        print(f"builder: {summary['relays']} relays via {summary['source']}, fetched {summary['fetched']}")
        with lock("publish.lock") as guard:
            if not guard or STOP or not current(sha):
                raise Superseded
            phase = "storage check"
            write("worker", phase=phase, **job, **summary)
            check_storage(guard)
            # Cover the last poll interval as well, without any GitHub credentials.
            if STOP or not current(sha) or head(GITHUB) != sha:
                raise Superseded
            if mode == "publish":
                phase = "publishing"
                write("worker", phase=phase, **job, **summary)
                # Once the first write starts, drain the entire upload even on SIGTERM.
                publish(guard, summary["index"])
            write("success", **job, **summary, at=time.time())
            print(f"builder: {sha[:12]} {mode} succeeded")
    except Superseded:
        print("builder: superseded before publication")
    except Exception as error:
        write("failure", **job, at=time.time(), phase=phase, error=type(error).__name__)
        print(f"builder: {phase} failed ({type(error).__name__}), retry in {RETRY}s")


def serve(sha, mode, interval):
    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    print(f"builder: {sha[:12]}, {mode} every {interval}h")
    while not STOP:
        with lock("job.lock") as guard:
            if guard:
                now = time.time()
                when = due(sha, mode, interval, now)
                if current(sha) and now >= when:
                    run(sha, mode, interval)
                    continue
                write("worker", sha=sha, mode=mode, at=now, next=when,
                      phase="idle" if current(sha) else "awaiting main")
        time.sleep(5)


def main():
    os.umask(0o007)
    sha = revision(os.environ.get("SOURCE_COMMIT"))
    mode = os.environ.get("DEPLOY_MODE", "check")
    if mode not in ("check", "publish"):
        sys.exit("DEPLOY_MODE must be check or publish")
    if sys.argv[1:] == ["refresh"]:
        write("request", at=time.time())
        print("Refresh queued")
    elif sys.argv[1:] == ["health"]:
        if not egress_ready():
            sys.exit(1)
        worker = read("worker")
        if worker.get("sha") != sha:
            sys.exit(1)
        if "start" in worker:
            sys.exit(0 if time.time() - worker["start"] < 6 * 3600 else 1)
        failed = read("failure")
        if failed.get("sha") == sha and failed.get("start", 0) > read("success").get("start", 0):
            sys.exit(1)
        sys.exit(0 if time.time() - worker.get("at", 0) < 60 else 1)
    elif sys.argv[1:] == ["status"]:
        print(json.dumps({k: read(k) for k in ("desired", "queued", "worker", "success", "failure", "request")}))
    elif sys.argv[1:]:
        sys.exit("Expected refresh, health or status")
    else:
        wait_for_egress()
        serve(sha, mode, hours())


if __name__ == "__main__":
    main()
