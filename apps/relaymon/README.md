# @nostrwatch/relaymon

Deno-based relay health monitor with NIP-66 event publishing.

[![Scope](https://img.shields.io/badge/scope-app-lightgrey?style=flat-square)](https://github.com/sandwichfarm/nostr-watch)
[![License](https://img.shields.io/github/license/sandwichfarm/nostr-watch?style=flat-square)](LICENSE)
[![Status](https://img.shields.io/badge/status-alpha-orange?style=flat-square)](https://github.com/sandwichfarm/nostr-watch)
[![Runtime](https://img.shields.io/badge/runtime-node%20%7C%20deno-blue?style=flat-square)](https://github.com/sandwichfarm/nostr-watch)

## Overview

`@nostrwatch/relaymon` monitors Nostr relay (WebSocket server) health through automated check cycles. It runs configurable check suites — DNS, connectivity, SSL, info document retrieval, and geo-location — against a seeded relay list, then publishes results as [NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md) relay status events to the Nostr network. It can also publish opt-in Trusted Relay Assertions (kind `30385`) using the draft TRA NIP shape from [`Letdown2491/trustedrelays`](https://github.com/Letdown2491/trustedrelays). RelayMon TRA events are monitor-local assertions derived only from that monitor's own observation history and are signed by the same monitor key used for NIP-66 publishing. RelayMon does not ingest report/appeal events or manage trusted-provider declarations for this feature. Relays are discovered from multiple seed sources including static configuration, API endpoints, and existing NIP-66 events. Supports clearnet, Tor (`.onion`), I2P (`.i2p`), and FIPS (`.fips`) relay monitoring via configurable network routing. FIPS uses host-provided DNS and IPv6 routing; see [FIPS support](../../docs/fips-support.md).

## Prerequisites

- Deno >=1.40
- SQLite is created automatically at the path specified in `config.yaml`

**Environment variables:**

| Variable | Required | Description | Example |
|----------|----------|-------------|---------|
| `RELAYMON_NSEC` | Yes | Private key for signing NIP-66 events and monitor announcements | `nsec1...` |

## Installation

`@nostrwatch/relaymon` is a Deno application — no npm install step is required. Clone the monorepo and navigate to the app directory.

```sh
# Ensure Deno is installed: https://deno.land
cd apps/relaymon
```

## Quick Start

```sh
# Copy and edit the configuration file
cp config.sample.yaml config.yaml
# Edit config.yaml: set monitor.slug, publisher.relays, and relaymon network options

# Start monitoring
RELAYMON_NSEC=nsec1... deno task start
```

Additional tasks:

| Task | Description |
|------|-------------|
| `deno task start` | Start the monitoring loop |
| `deno task interactive` | Launch the interactive CLI |
| `deno task status` | Print a status report |
| `deno task dbcheck` | Run the database integrity check utility |
| `deno task compile:linux-x64` | Compile a standalone binary for Linux (x64) |

## Docker

Relaymon ships two Docker image variants:

| Image | Description |
|-------|-------------|
| `nostrwatch/relaymon:clearnet` | Monitors clearnet relays only |
| `nostrwatch/relaymon:multinet` | Monitors clearnet, Tor (`.onion`), and I2P (`.i2p`) via Gluetun routing |
| `nostrwatch/relaymon:latest` | Alias for `clearnet` |

Production Docker Compose configurations are available in [`apps/docker-stacks`](../docker-stacks/README.md).

```sh
# Clearnet (from Docker Hub)
docker compose -f apps/relaymon/.docker/docker-compose.yml up -d

# Multinet (from Docker Hub)
docker compose -f apps/relaymon/.docker/docker-compose.multinet.yml up -d
```

The multinet variant includes supplementary containers for network routing:

- `tor-proxy` — Tor SOCKS proxy for `.onion` addresses
- `i2pd` — I2P router for `.i2p` addresses

Traffic is routed transparently based on domain type with no application code changes needed.

### Container startup checks

`RELAYMON_CACHE_ONLY=true` adds Deno's `--cached-only` flag in either container
mode and skips multinet dependency pre-caching. Prepare the complete module cache
in the image first: a missing dependency causes startup to fail. This setting
restricts dependency downloads; runtime network access and startup connectivity
checks retain their existing behavior. It defaults to `false` when unset and
accepts only the literal values `true` or `false`.

In multinet mode, `VERIFY_CONNECTIVITY=false` skips optional external connectivity
probes, including the Tor WebSocket probe. Local Tor port and I2P SAM readiness
checks still run. `TOR_BOOTSTRAP_TIMEOUT` (180 seconds) and
`I2P_BOOTSTRAP_TIMEOUT` (300 seconds) bound each proxy's combined port/protocol
wait; these settings require positive whole seconds.

Enabled external probes have total deadlines: `NETWORK_PROBE_TIMEOUT` defaults
to 20 seconds per probe, and `TOR_WEBSOCKET_TIMEOUT` to 30 seconds per relay.
Both accept positive fractional seconds. Unresponsive probes receive SIGKILL
after one additional second. Retries and tested destinations remain finite.

`REQUIRE_NETWORK_CONNECTIVITY=true` prevents application startup when bootstrap
or enabled checks fail. Otherwise startup continues after a failed check.
`--verify-network` forces the optional checks even when verification is disabled,
returns failure if any required check fails, and never launches the application.
It is supported only in multinet mode. Normal startup retains proxychains routing.

Run the offline launcher regression tests from the repository root:

```sh
python3 -B -m unittest discover -s apps/relaymon/tests -p test_entrypoint.py -v
```

## Configuration

Relaymon is configured via `config.yaml`. Copy `config.sample.yaml` as a starting point.

```yaml
monitor:
  slug: tor-i2p-clearnet-monitor
  info:
    name: "tor i2p clearnet relay monitor"
    about: ""
    nip05: ""
  owner: ""
  geo:
    city: "Frankfurt am Main"
    country: "Germany"
    countryCode: "DE"
    lat: 50.1169
    lon: 8.6821
    region: "Hesse"
    continent: "Europe"

publisher:
  relays:
    - "wss://relay.nostr.watch"
    - "wss://relaypag.es"

relaymon:
  networks:
    - clearnet
    - tor
    - i2p
  retry:
    expiry:
      - { max: 3, delay: "1m" }
      - { max: 5, delay: "20m" }
      - { max: 7, delay: "1h" }
      - { max: 22, delay: "24h" }
      - { max: 107, delay: "7d" }
  seed:
    interval: "1m"
    sources:
      - config
      - static
      - api
      - events
      - db
    options:
      db:
        path: "./relay.db"
        enableWAL: true
      static:
        path: "./seed.yaml"
      api:
        url: "https://api.nostr.watch/v2/relays"
  checks:
    enabled:
      - open
      - read
    options:
      expires: "6h"
      interval: "5m"
      timeout:
        open: 30000
        read: 5000
      max: "100"
      statusInterval: 20
  trustedRelayAssertions:
    enabled: false
    relays: []
    min_observations: 10
    material_change_threshold: 3
    refresh_interval: "1h"
    history_retention: "30d"
    max_observations_per_relay: 1000
    publish_unreachable: true
    publish_blocked: false
    algorithm:
      version: relaymon-local-v2
      url: https://github.com/Letdown2491/trustedrelays/blob/main/ALGORITHM.md

queue:
  workerConcurrency: 10
```

**Key configuration sections:**

| Key | Description |
|-----|-------------|
| `monitor.slug` | Unique identifier for this monitor instance |
| `publisher.relays` | Array of relay URLs for publishing NIP-66 events |
| `relaymon.networks` | Network types to monitor: `clearnet`, `tor`, `i2p`, `fips` |
| `relaymon.retry.expiry` | Stepped retry backoff rules (max retries + delay per step) |
| `relaymon.seed.sources` | Where to discover relays: `config`, `static`, `api`, `events`, `db` |
| `relaymon.seed.options.api.url` | Full URL returning a list of relay URL strings, either directly or in a `relays` array. Overrides the legacy `rest_api` base, which appends `/online`. |
| `relaymon.seed.options.events.pubkeys` | Monitor public keys for kind 30166 discovery. Relaymon skips malformed entries and sends no request if none are valid. Use 64 hexadecimal characters per key. |
| `relaymon.checks.enabled` | Which check types to run (e.g., `open`, `read`) |
| `relaymon.delta.enabled` | Publish kind 1066 checks to `publisher.relays` (off by default) |
| `relaymon.trustedRelayAssertions` | Optional kind `30385` Trusted Relay Assertion publishing controls |
| `queue.workerConcurrency` | Maximum parallel relay checks |

### Recent relay changes

In `config.yaml`, include `open` and `info` in `relaymon.checks.enabled` and
set `relaymon.delta.enabled` to `true` (see the [sample](config.sample.yaml)).
Relaymon adds one `C` tag to the existing kind 1066 event for each tracked
NIP-11 field that changed. It uses the same signing key and publication queue.

Keep the SQLite database across restarts. Relaymon compares each online
relay’s NIP-11 document with its last usable one, even across a failed info
request. The first document sets the baseline. Share the monitor public key
and a destination from `publisher.relays` with clients so they can
[subscribe to changes](https://github.com/sandwichfarm/nostr-watch/blob/main/nip66-docs/nip66/querying.md#recent-relay-changes).

### Publication process isolation (opt-in)

Omitting `publisher.transport` keeps the existing in-process publisher. The
`per-relay-process` mode uses one persistent SDK process per normalized relay,
shared by checks, announcements, deletions and enabled TRA/ignore-list publishers.
Signing and durable ACK markers remain in the parent. An uncertain child exit
never marks a publication successful or automatically replays it.

This mode requires an explicitly qualified deployment configuration:

| `publisher.transport` field | Required value |
| --- | --- |
| `mode` | `per-relay-process` |
| `expectedRelays` | Exact URL union of publisher destinations, effective announcement metadata defaults/config, enabled TRA destinations, and enabled ignore-list destinations |
| `maxChildren` | Explicit process cap, at least the exact union cardinality (maximum 32) |
| `maxPendingPerRelay` | Bounded active plus waiting requests per destination (1–128) |
| `maxFrameBytes` | Maximum complete IPC frame including signed event (1024–1048576 bytes) |
| `maxRestarts` | Maximum replacement generations per destination (0–10); pending attempts are never replayed |
| `shutdownMs` | Lifecycle/startup/drain bound (100–60000ms); SDK connection and publication deadlines remain unchanged |
| `launch.mode` | `proxychains` for multinet/proxied parents; `direct` only for a qualified direct route |
| `launch.proxychainsBinary`, `launch.proxychainsConfig` | Absolute paths required in proxychains mode; use the same binary/config and supervised proxy route as the parent |
| `launch.oldSpaceMb`, `launch.semiSpaceMb` | Explicit child V8 heap limits (16–128 and 1–8 MiB); separate from the parent's existing heap flags |
| `launch.cacheDir`, `launch.certFile`, `launch.caStores` | Optional explicit cache/certificate/CA policy; supported inherited DENO_DIR/DENO_CERT/DENO_TLS_CA_STORE are retained and conflicting certificate policy fails startup |

Startup validates the complete union and launch policy before spawning. Explicit
empty metadata destinations stay empty; omitted metadata destinations retain the
announcement library's two-relay default. A profile publishing to relay.nostr.watch
and relaypag.es with explicit metadata destinations purplepag.es, user.kindpag.es
and profiles.nostr1.com therefore requires **five** expected destinations and five
children. Shared feature destinations reuse the same child.

Children always use cached-only module loading, no lockfile updates, the app's
import configuration and sloppy imports for the existing `.js` to TypeScript
source layout. Cache the new child/protocol and SDK closure in the immutable image
before enabling this mode. Child environment is allowlisted and the three
deployment credential names are empty; the parent's env file, private key, API
key, Kuma URL, database and arbitrary runtime options are not passed. Unsupported
inherited HTTP/proxy/runtime/SSL policies fail startup for explicit reconciliation.
The parent `DENO_V8_FLAGS` may contain only positive integer
`--max-old-space-size` and `--max-semi-space-size` settings (comma-separated,
without duplicates). The parent's existing `128/8` profile remains unchanged;
children use their explicitly declared profile, for example `32/2`, through
child-only argv. Other inherited V8 flags fail startup rather than being dropped.
Direct children reject `.onion`, `.i2p` and `.loki` destinations.

SIGINT/SIGTERM stop producers and retries independently of PID-file checks, drain
admitted checks/TRA/publications and leases, then close SDK pools and reap children.
Complete matching ACKs buffered before child exit are decoded before unresolved
requests are classified. Forced shutdown reports failure and leaves uncertain
durable obligations eligible. Roll back by disabling the mode and reverting the
qualified artifact/configuration together, preserving the parent database.

Keep this mode disabled until the exact SDK/runtime, offline child closure,
five-destination topology, proxy route matrix, startup/shutdown and aggregate
cgroup memory have been qualified. Child heap limits alone do not establish RSS
or fit within the existing service allocation.

### Inline relay images

Relaymon keeps the original NIP-11 document locally. It omits `data:` URLs in
`icon` and `banner` from kind 30166 reports and both sides of kind 1066
comparisons. This keeps embedded images from exceeding relay event limits,
including when an old image disappears. Ordinary image URLs still publish.

## Known Limitations

- **Relay URL filtering with pipe character:** `daemon.ts` (lines 234–239) logs relay URLs containing the `|` character but does not properly clean or reject them. This is a hotfix-level workaround for a structural URL validation gap at ingestion. As a workaround, remove malformed relay entries from the database directly via the SQLite CLI. See [CONCERNS.md — Relay URL Filtering with Pipe Character](../../.planning/codebase/CONCERNS.md#known-bugs).

- **Database inspection function incomplete:** `interactive/index.ts` (lines 31–88) has a `debugInspectDatabase` function that logs start and end markers but contains no actual SQL inspection queries — they are missing or commented out. Use the SQLite CLI directly to inspect the database. See [CONCERNS.md — Database Inspection Function Incomplete](../../.planning/codebase/CONCERNS.md#known-bugs).

## Agent Skills

No agent skills defined yet for this package.

## Related Packages

- [`@nostrwatch/nocap`](../../libraries/nocap/README.md) — relay check primitives used for all health checks
- [`@nostrwatch/db`](../../libraries/db/README.md) — SQLite database abstraction layer
- [`@nostrwatch/logger`](../../internal/logger/README.md) — structured logging
- [`@nostrwatch/announce`](../../internal/announce/README.md) — monitor profile and relay list announcement
- [`@nostrwatch/publisher`](../../internal/publisher/README.md) — NIP-66 and Trusted Relay Assertion event publishing
- [`apps/docker-stacks`](../docker-stacks/README.md) — pre-configured Docker Compose stacks for relaymon

## License

[MIT](../../LICENSE)
