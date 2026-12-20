"""Cross-container state on the single Coolify application volume."""
import fcntl
import json
import os
import re
import tempfile
from contextlib import contextmanager
from pathlib import Path

STATE = Path("/state")


def revision(value):
    if not re.fullmatch("[a-f0-9]{40}", value or "") or value == "0" * 40:
        raise ValueError("Missing or invalid source commit")
    return value


def read(name):
    try:
        return json.loads((STATE / name).read_text())
    except FileNotFoundError:
        return {}


def write(name, **record):
    # The mirror and deployer run as different users. /state is setgid, group 10082.
    with tempfile.NamedTemporaryFile(mode="w", dir=STATE, delete=False) as f:
        os.fchmod(f.fileno(), 0o640)
        json.dump(record, f)
    os.replace(f.name, STATE / name)


@contextmanager
def lock(name):
    # No stale PID files. A crashed process releases its lock in the kernel.
    with (STATE / name).open("a") as f:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            yield None
        else:
            yield f
