"""Cross-container state on the single Coolify application volume."""
import fcntl
import json
import os
import re
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

STATE = Path("/state")


def egress_ready():
    # Compose waits for a healthy gateway on first creation. Docker can also
    # restart the clients independently. Check the shared network namespace
    # without issuing even a DNS query before the firewall has been installed.
    try:
        table = Path("/proc/net/tcp").read_text()
    except OSError:
        return False
    return all(f"0100007F:{port:04X} 00000000:0000 0A" in table for port in (1053, 12345))


def wait_for_egress():
    if not egress_ready():
        print("Waiting for the local SOCKS5 gateway and DNS listener", flush=True)
        while not egress_ready():
            time.sleep(1)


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
    fd = os.open(STATE / name, os.O_CREAT | os.O_APPEND | os.O_WRONLY | os.O_NOFOLLOW, 0o660)
    with os.fdopen(fd, "a") as f:
        # CLI probes can use a stricter umask than the services. Both workers
        # must be able to open the same inode when handing off publication.
        info = os.fstat(fd)
        if info.st_uid == os.getuid() and info.st_mode & 0o777 != 0o660:
            os.fchmod(fd, 0o660)
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            yield None
        else:
            yield f
