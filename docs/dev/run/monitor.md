---
title: Run a monitor (relaymon)
description: Run relaymon, the nostr.watch monitor, from source or Docker, so it checks relays and publishes its own signed reports.
---

# Run a monitor

relaymon checks a list of relays on a schedule and publishes what it sees as signed Nostr events: a report per relay (kind 30166), an announcement of itself (kind 10166) and, if you turn it on, a history of changes (kind 1066). Anyone can then choose to trust your monitor.

```bash
git clone https://github.com/sandwichfarm/nostr-watch.git
cd nostr-watch/apps/relaymon
cp config.sample.yaml config.yaml
echo "RELAYMON_NSEC=<your nsec or hex key>" > .env
deno task start
```

You need [Deno](https://deno.com). relaymon isn't published to npm or JSR, so it runs from the repository.

## Before you start

- **A key for the monitor.** `RELAYMON_NSEC` signs everything the monitor publishes. Use a new key, not your personal one. It accepts `nsec1…` or hex. Signing reads only `RELAYMON_NSEC`. The `RELAYMON_NSEC_FILE` variant is read by the health checks, not by the signer.
- **Your identity in `config.yaml`.** Set `monitor.slug`, `monitor.info.name` and `monitor.info.about`, and `monitor.owner` to your own public key in hex. Replace the sample's owner key.
- **Where to publish.** `publisher.relays` receives the reports. The sample publishes to `wss://relay.nostr.watch` and `wss://relaypag.es`.

The `start` task loads `.env` from `apps/relaymon` and reads `./config.yaml`. To use another file, pass `-c <path>` or `--config <path>`, or set `RELAYMON_CONFIG_PATH`. A missing config file stops relaymon with `Config file not found`.

## What it publishes

| Kind | When | Where |
| --- | --- | --- |
| 30166 | After each check of a relay | `publisher.relays` |
| 10166 | When the daemon starts, announcing the checks it runs, its networks, timeouts and frequency | `publisher.relays` and `announce.userMetaRelays` |
| 0, 10002 | With the announcement: profile and relay list | Same as 10166 |
| 1066 | When `relaymon.delta.enabled` is `true` | `publisher.relays` |
| 20166 | With a 1066 event, when the relay's online status changed. Ephemeral. | `publisher.relays` |

The `frequency` in your 10166 announcement is `relaymon.checks.options.expires`, in seconds. Clients use it to decide when your reports are stale, so keep `expires` close to how often you really recheck each relay. See [Check that a report is fresh](../data/freshness.md).

## Other tasks

All run from `apps/relaymon`:

| Task | Does |
| --- | --- |
| `deno task start` | Runs the monitor |
| `deno task interactive` | Opens the interactive command-line interface |
| `deno task status` | Prints a status report |
| `deno task dbcheck` | Checks the SQLite database |
| `deno task compile` | Builds a standalone binary at `dist/relaymon` |
| `deno task compile:linux-x64` | Builds for one platform. Also `linux-arm64`, `macos-x64`, `macos-arm64`, `windows-x64` and `all`. |

## With Docker

The [Docker stacks](./docker.md) run relaymon with a config file and a data folder, and can add Tor and I2P.

## Next

- [All configuration keys](./relaymon-config.md)
- [Monitor Tor, I2P and FIPS relays](./networks.md)
- [Find relays to monitor with trawler](./trawler.md)

To see how your reports appear, find your monitor on [nostr.watch/monitors](https://nostr.watch/monitors/).

**How users pick monitors:** [Choose which monitors you trust](https://docs.nostr.watch/guide/monitors)

**Read the specification:** [Monitors, reports and consumers](https://docs.nostr.watch/protocol/concepts/monitors-reports-consumers)
