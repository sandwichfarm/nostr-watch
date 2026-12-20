"""Run inside the deployer image with --network none. Only loopback and fake keys are used."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import tempfile
import threading
from unittest.mock import patch
from urllib.parse import parse_qs, unquote, urlsplit
from xml.sax.saxutils import escape

import publish

BUCKET = "fixture-production"
PREFIX = "/" + BUCKET
OBJECTS = {"index.html": b"old", "_astro/old.js": b"keep", "stale.html": b"remove"}
EVENTS = []
LOCK = threading.Lock()


class Storage(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def reply(self, body=b"", status=200):
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("ETag", '"00000000000000000000000000000000"')
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def key(self):
        path = unquote(urlsplit(self.path).path)
        assert path.startswith(PREFIX + "/")
        return path[len(PREFIX) + 1:]

    def do_HEAD(self):
        assert self.headers["Authorization"].startswith("AWS4-HMAC-SHA256 Credential=" + BUCKET + "/")
        key = self.key()
        EVENTS.append(("HEAD", key))
        self.reply(OBJECTS[key])

    def do_GET(self):
        url = urlsplit(self.path)
        assert url.path.rstrip("/") == PREFIX
        prefix = parse_qs(url.query).get("prefix", [""])[0]
        with LOCK:
            files = sorted((k, len(v)) for k, v in OBJECTS.items() if k.startswith(prefix))
        entries = "".join(
            f"<Contents><Key>{escape(k)}</Key><Size>{size}</Size>"
            "<LastModified>2099-01-01T00:00:00.000Z</LastModified><StorageClass>STANDARD</StorageClass></Contents>"
            for k, size in files)
        self.reply(('<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
                    f"<Name>{BUCKET}</Name><IsTruncated>false</IsTruncated>{entries}</ListBucketResult>").encode())

    def do_PUT(self):
        key = self.key()
        body = self.rfile.read(int(self.headers["Content-Length"]))
        with LOCK:
            OBJECTS[key] = body
            EVENTS.append(("PUT", key))
        self.reply()

    def do_DELETE(self):
        key = self.key()
        with LOCK:
            del OBJECTS[key]
            EVENTS.append(("DELETE", key))
        self.reply(status=204)


def main():
    os.environ.update(DEPLOY_S3_BUCKET=BUCKET, DEPLOY_S3_ACCESS_KEY_ID=BUCKET,
                      DEPLOY_S3_SECRET_ACCESS_KEY="fixture", DEPLOY_S3_REGION="de",
                      DEPLOY_S3_ENDPOINT="https://fixture.bunny.net")
    with ThreadingHTTPServer(("127.0.0.1", 0), Storage) as server, tempfile.TemporaryDirectory() as work:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        env = publish.storage_env()
        env.update(AWS_ENDPOINT_URL=f"http://127.0.0.1:{server.server_port}", AWS_MAX_ATTEMPTS="1")
        publish.ROOT = Path(work)
        publish.ROOT.chmod(0o755)
        tabs = [f"relays/example/{tab}/index.html" for tab in ("checks", "info", "audit", "geo")]
        entry = ["index.html", "relays/index.html", "sitemap.xml"]
        expected = {}
        for file in ("_astro/new.js", *tabs, "detail.html", *entry):
            path = publish.ROOT / "dist" / file
            path.parent.mkdir(parents=True, exist_ok=True)
            expected[file] = ("content of " + file).encode()
            path.write_bytes(expected[file])
        with tempfile.TemporaryFile() as guard, patch.object(publish, "storage_env", return_value=env), \
                patch.object(publish, "live_hash", return_value="verified"):
            publish.check_storage(guard)
            assert EVENTS == [("HEAD", "index.html")]
            publish.publish(guard, "verified")
        server.shutdown()
        assert OBJECTS == {**expected, "_astro/old.js": b"keep"}, EVENTS
        assert EVENTS[1] == ("PUT", "_astro/new.js")
        assert set(EVENTS[2:6]) == {("PUT", name) for name in tabs}, EVENTS
        assert EVENTS[6] == ("PUT", "detail.html")
        assert set(EVENTS[7:]) == {("DELETE", "stale.html"), *(("PUT", name) for name in entry)}, EVENTS
        print("Read-only probe, ordered AWS CLI sync and selective cleanup passed")


if __name__ == "__main__":
    main()
