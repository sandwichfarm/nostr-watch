"""Offline regression tests. No production keys, network or Docker needed."""
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import deployer
import mirror
import publish
import state
from egress.egress import configuration, proxy_options

OLD, HOTFIX, NEW = "a" * 40, "b" * 40, "c" * 40


class DeployTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for override in (patch.object(state, "STATE", self.root), patch.object(deployer, "head", return_value=OLD),
                         patch.dict(os.environ, {}, clear=True)):
            override.start()
            self.addCleanup(override.stop)
        state.write("desired", sha=OLD, checked=time.time())

    @patch("state.time.sleep")
    @patch("state.Path.read_text")
    def test_cold_restart_requires_both_gateway_listeners(self, table, sleep):
        dns = "0100007F:041D 00000000:0000 0A"
        tcp = "0100007F:3039 00000000:0000 0A"
        table.side_effect = [OSError(), dns, tcp, dns + "\n" + tcp]
        state.wait_for_egress()
        self.assertEqual(sleep.call_count, 2)

    def test_workers_never_start_before_egress(self):
        os.environ["SOURCE_COMMIT"] = OLD
        with patch.object(sys, "argv", ["worker"]), patch.object(os, "umask"):
            for module, start in ((deployer, "serve"), (mirror, "tick")):
                with patch.object(module, "wait_for_egress", side_effect=TimeoutError), \
                        patch.object(module, start, side_effect=SystemExit) as run:
                    with self.assertRaises(TimeoutError):
                        module.main()
                    run.assert_not_called()

    def test_interval(self):
        self.assertEqual(deployer.hours(), 6)
        for value in ["", "6", "12", "27"]:
            os.environ["DEPLOY_INTERVAL_HOURS"] = value
            self.assertEqual(deployer.hours(), int(value or 6))
        for value in ["0", "-1", "3.5", "nan", "2h", " ", "6;exit"]:
            os.environ["DEPLOY_INTERVAL_HOURS"] = value
            with self.assertRaises(ValueError):
                deployer.hours()

    def test_due_survives_restart_and_hotfix_wins(self):
        state.write("success", sha=OLD, mode="publish", start=1000, at=2000)
        self.assertEqual(deployer.due(OLD, "publish", 6, 2500), 22600)
        self.assertEqual(deployer.due(OLD, "publish", 1, 2500), 4600)
        self.assertEqual(deployer.due(HOTFIX, "publish", 6, 2500), 2500)
        self.assertEqual(deployer.due(OLD, "check", 6, 2500), 2500)
        state.write("failure", sha=OLD, mode="publish", start=2200, at=2400)
        self.assertEqual(deployer.due(OLD, "publish", 6, 2500), 3000)
        state.write("request", at=2499)
        self.assertEqual(deployer.due(OLD, "publish", 6, 2500), 2500)
        state.write("success", sha=OLD, mode="publish", start=2500, at=2550)
        self.assertEqual(deployer.due(OLD, "publish", 6, 2600), 24100)

    def test_shared_lock_with_restrictive_probe_umask(self):
        previous = os.umask(0o077)
        try:
            with state.lock("publish.lock") as held:
                self.assertEqual(os.fstat(held.fileno()).st_mode & 0o777, 0o660)
        finally:
            os.umask(previous)

    def test_exclusive_lock_across_processes(self):
        child = ("import fcntl,sys; f=open(sys.argv[1],'a');\n"
                 "try: fcntl.flock(f,fcntl.LOCK_EX | fcntl.LOCK_NB)\n"
                 "except BlockingIOError: sys.exit(7)")
        for name in ("job.lock", "publish.lock"):
            cmd = [sys.executable, "-c", child, str(self.root / name)]
            with state.lock(name) as held:
                self.assertIsNotNone(held)
                self.assertEqual(subprocess.run(cmd).returncode, 7)
            self.assertEqual(subprocess.run(cmd).returncode, 0)

    @patch("mirror.notify")
    @patch("mirror.sync", side_effect=lambda sha: sha)
    @patch("mirror.head", side_effect=[HOTFIX, NEW, NEW, NEW])
    def test_upload_defers_replacement_and_coalesces_pushes(self, head, sync, notify):
        with state.lock("publish.lock"):
            mirror.tick(OLD)
            mirror.tick(OLD)
            self.assertFalse(deployer.current(OLD))
            notify.assert_not_called()
        mirror.tick(OLD)
        mirror.tick(OLD)
        notify.assert_called_once_with(NEW)
        self.assertEqual(state.read("queued")["sha"], NEW)

    @patch("mirror.notify")
    @patch("mirror.sync", side_effect=RuntimeError)
    @patch("mirror.head", return_value=NEW)
    def test_mirror_failure_fences_old_build(self, head, sync, notify):
        with self.assertRaises(RuntimeError):
            mirror.tick(OLD)
        self.assertFalse(deployer.current(OLD))
        notify.assert_not_called()
        self.assertFalse(state.read("queued"))

    @patch("deployer.publish")
    @patch("deployer.check_storage")
    @patch("deployer.validate", return_value=dict(index="hash", relays=44, source="rest", fetched="now"))
    @patch("deployer.build")
    def test_check_never_writes_and_stale_build_cannot_publish(self, build, validate, check, upload):
        deployer.run(OLD, "check", 6)
        check.assert_called_once()
        upload.assert_not_called()
        self.assertEqual(state.read("success")["mode"], "check")
        with patch.object(deployer, "head", return_value=HOTFIX):
            deployer.run(OLD, "publish", 6)
        upload.assert_not_called()
        check.reset_mock()
        state.write("desired", sha=OLD, checked=time.time() - 181)
        deployer.run(OLD, "publish", 6)
        check.assert_not_called()
        state.write("desired", sha=OLD, checked=time.time())
        check.side_effect = lambda _: state.write("desired", sha=NEW, checked=time.time())
        deployer.run(OLD, "publish", 6)
        upload.assert_not_called()
        self.assertEqual(state.read("success")["mode"], "check")

    @patch("deployer.publish", side_effect=RuntimeError("DO_NOT_PRINT"))
    @patch("deployer.check_storage")
    @patch("deployer.validate", return_value=dict(index="hash", relays=44, source="rest", fetched="now"))
    @patch("deployer.build")
    def test_publication_failure_no_success_or_credential_log(self, build, validate, check, upload):
        with redirect_stdout(io.StringIO()) as out:
            deployer.run(OLD, "publish", 6)
        self.assertNotIn("DO_NOT_PRINT", out.getvalue())
        self.assertEqual(state.read("failure")["phase"], "publishing")
        self.assertFalse(state.read("success"))
        with state.lock("publish.lock") as held:
            self.assertIsNotNone(held)

    def test_sources_and_required_files(self):
        dist = self.root / "dist"
        for item in (*publish.ENTRY_PAGES[:-1], "sitemap.xml", "404.html", ".well-known/nostr.json", "_astro/x.js"):
            (dist / item).parent.mkdir(parents=True, exist_ok=True)
            (dist / item).write_text("ok")
        snapshot = self.root / ".cache/snapshot.json"
        snapshot.parent.mkdir()
        for source in ("fixture", "last-good", "nip66", "rest"):
            snapshot.write_text(json.dumps({"meta": {"source": source, "fetchedAt": "2026-01-01T00:00:00Z"},
                                            "relays": [{}]}))
            if source in ("fixture", "last-good"):
                with self.assertRaises(ValueError):
                    publish.validate(0, self.root)
            else:
                self.assertEqual(publish.validate(0, self.root)["relays"], 1)
        with self.assertRaises(ValueError):
            publish.validate(time.time() + 5, self.root)
        (dist / "index.html").write_text("")
        with self.assertRaises(ValueError):
            publish.validate(0, self.root)

    def test_build_environment_is_isolated(self):
        os.environ.update(AWS_SECRET_ACCESS_KEY="fake", DEPLOY_S3_SECRET_ACCESS_KEY="fake",
                          MIRROR_PASSWORD="fake", SOCKS5_PROXY="fake", NW_PROFILE="test")
        env = deployer.build_env(12)
        self.assertNotIn("fake", env.values())
        self.assertEqual(env["NW_PROFILE"], "production")
        self.assertEqual(env["NW_SITE__SNAPSHOT_CADENCE"], "12h")
        self.assertEqual(env["NW_SNAPSHOT__LAST_GOOD"], "false")

    @patch("mirror.subprocess.run")
    def test_only_gogs_receives_mirror_password(self, run):
        os.environ.update(MIRROR_PASSWORD="fake", WEBHOOK_SECRET="hide", DEPLOY_S3_SECRET_ACCESS_KEY="hide")
        mirror.git("fetch", "https://example.test", private=True)
        self.assertIn("GIT_CONFIG_VALUE_0", run.call_args.kwargs["env"])
        self.assertNotIn("hide", run.call_args.kwargs["env"].values())
        mirror.git("fetch", mirror.GITHUB)
        self.assertNotIn("GIT_CONFIG_VALUE_0", run.call_args.kwargs["env"])

    def test_only_production_storage(self):
        os.environ.update(DEPLOY_S3_BUCKET="example-production", DEPLOY_S3_ACCESS_KEY_ID="example-production",
                          DEPLOY_S3_SECRET_ACCESS_KEY="abc", DEPLOY_S3_REGION="de",
                          DEPLOY_S3_ENDPOINT="https://s3.storage.bunnycdn.com", WEBHOOK_SECRET="hidden")
        self.assertNotIn("hidden", publish.storage_env().values())
        for key, bad in [("BUCKET", "example-next"), ("ENDPOINT", "https://bunny.net.example.org")]:
            with patch.dict(os.environ, {"DEPLOY_S3_" + key: bad}), self.assertRaises(ValueError):
                publish.storage_env()

    @patch("publish.live_hash", return_value="hash")
    @patch("publish.aws_batch")
    def test_order_and_assets_survive_cleanup(self, batch, live_hash):
        os.environ.update(DEPLOY_S3_BUCKET="example-production", DEPLOY_S3_ACCESS_KEY_ID="example-production")
        publish.publish(None, "hash")
        phases = [call.args[0] for call in batch.call_args_list]
        self.assertEqual(phases[0][0][2], "dist/_astro")
        self.assertEqual(len(phases[1]), 4)
        self.assertIn("index.html", phases[2][0])
        self.assertTrue(all("--delete" not in cmd for phase in phases[:-1] for cmd in phase))
        self.assertIn("--delete", phases[-1][0])
        self.assertIn("_astro/*", phases[-1][0])
        self.assertTrue(all("--no-follow-symlinks" in cmd for phase in phases for cmd in phase))

    @patch("publish.storage_env", return_value={})
    @patch("publish.subprocess.Popen")
    def test_wait_for_siblings_on_upload_failure(self, popen, env):
        bad = Mock()
        good = Mock()
        bad.wait.return_value = 1
        good.wait.return_value = 0
        popen.side_effect = [bad, good]
        with self.assertRaises(RuntimeError):
            publish.aws_batch([["a"], ["b"]], Mock())
        self.assertTrue(good.wait.called and bad.wait.called)

    def test_proxy(self):
        options = proxy_options("socks5://u%40z:p%3Aa%2Fss@proxy.example")
        self.assertEqual(options["username"], "u@z")
        self.assertEqual(options["password"], "p:a/ss")
        self.assertEqual(options["server_port"], 1080)
        self.assertEqual(proxy_options("socks5://[2001:db8::1]:8001/")["server_port"], 8001)
        config = configuration(options)
        self.assertEqual(config["outbounds"], [options])
        self.assertEqual(config["route"]["final"], "proxy")
        for bad in ["", "http://host", "socks5://", "socks5://u@host", "socks5://u:p@h:0",
                    "socks5://u:p@h:65536", "socks5://a:b@h:", "socks5://h/path", "socks5://a:p%xx@h"]:
            with self.assertRaises(ValueError):
                proxy_options(bad)


if __name__ == "__main__":
    unittest.main()
