---
title: relaymon configuration
description: Every relaymon config.yaml key that the code reads, with units, defaults and the mistakes in the sample files.
---

# relaymon configuration

relaymon reads one YAML file, `./config.yaml` by default. Start from `apps/relaymon/config.sample.yaml`. relaymon validates the file at startup and stops with `Missing required field: …` or `Invalid network type: …` if something is wrong.

Times can be written as strings with a unit (`ms`, `s`, `m`, `h`, `d`), such as `30s` or `1d`, or as numbers of milliseconds. This applies to `relaymon.seed.interval`, `relaymon.checks.options.expires` and `interval`, `relaymon.retry.expiry[].delay`, `announce.frequency` and the `health` times.

## Top level

| Key | Required | Does |
| --- | --- | --- |
| `logLevel` | No | `debug`, `info`, `warn` or `error` |
| `db.path` | No | SQLite file for relay state. Sample: `./data/relays.db`. Keep it between restarts. |
| `db.enableWAL` | No | SQLite write-ahead logging |
| `queue.workerConcurrency` | No | Relays checked in parallel. A number, or `auto` for CPU cores minus two. Unset means `auto`. |

## `monitor`

Who your monitor is. Published in its profile and announcement.

| Key | Does |
| --- | --- |
| `slug` | Short identifier for this monitor |
| `info.name`, `info.about`, `info.nip05`, `info.lud16`, `info.picture`, `info.banner` | Profile fields |
| `owner` | Your public key, in hex |
| `geo` | Where the monitor runs: `city`, `country`, `countryCode`, `lat`, `lon`, `region`, `continent` |

## `publisher` and `announce`

| Key | Does |
| --- | --- |
| `publisher.relays` | Required. Where reports, history and the announcement go. |
| `publisher.retry.maxRetries`, `publisher.retry.initialBackoffMs` | Retries for failed publishes |
| `announce.userMetaRelays` | Extra relays for the profile, relay list and announcement |

The sample's `announce.relays` key isn't read by the code. Use `announce.userMetaRelays`.

## `relaymon.networks`

Required, with at least one of `clearnet`, `tor`, `i2p`, `lokinet` and `fips`. See [Monitor Tor, I2P and FIPS](./networks.md).

The comment in `config.sample.yaml` and the multinet Docker examples write `i2pd`. That value fails validation. Write `i2p`.

## `relaymon.seed`

Where the list of relays to check comes from.

| Key | Does |
| --- | --- |
| `interval` | How often to refresh the list. Sample: `1m`. |
| `sources` | Any of `config`, `static`, `api`, `events`, `db` and `cache` |
| `options.config` | A list of relay URLs, for the `config` source |
| `options.static.path` | A YAML or JSON file of relay URLs, for `static` |
| `options.api.url` | A URL that returns relay URLs, as a list or in a `relays` array, for `api`. Example: `https://api.nostr.watch/v2/relays`. |
| `options.events.pubkeys`, `options.events.relays` | Monitors to copy relays from, for `events`. relaymon reads their kind 30166 reports from those relays. Keys are 64 hex characters. |
| `options.db.path` | A trawler database to read relays from, for `db`. See [Run trawler](./trawler.md). |

The sample seeds from the reports of one existing monitor on `wss://relay.nostr.watch` and `wss://relaypag.es`.

## `relaymon.checks`

| Key | Sample | Does |
| --- | --- | --- |
| `enabled` | `open`, `read`, `info`, `dns` | Checks to run. Also `write`, `ssl` and `geo`. |
| `options.expires` | `1d` | How old a result can get before the relay is checked again. Also published as your monitor's `frequency`, in seconds. |
| `options.interval` | `30s` | How long to wait when no relay is due |
| `options.max` | `200` | Most relays queued in one pass |
| `options.timeout.open`, `.read` | `30000`, `5000` | Milliseconds. Also `write`, `info`, `dns`, `geo` and `ssl`. |
| `options.statusInterval` | `100` | How often the worker logs queue status |

Your announcement publishes the timeouts, and clients read them, so set them to what you actually use.

## `relaymon.retry.expiry`

Backoff for relays that fail. Each step is `{ max, delay }`. A relay that has failed `n` times waits the `delay` of the first step whose `max` is at least `n`. After the last step, it keeps using the last delay.

```yaml
relaymon:
  retry:
    expiry:
      - { max: 2, delay: 1m }
      - { max: 5, delay: 20m }
      - { max: 8, delay: 3h }
      - { max: 22, delay: 24h }
      - { max: 99, delay: 7d }
```

## `relaymon.delta`

Off unless you set `enabled: true`. Publishes kind 1066 history events.

| Key | Default | Does |
| --- | --- | --- |
| `enabled` | off | Publish history |
| `max_retries` | `10` | Stop publishing history for a relay after this many failed retries in a row |
| `periods.enabled`, `periods.definitions` | off | Add period tags such as `6h`, `1d`, `7d`, `30d` |

To record which fields of a relay's info document changed, enable both `open` and `info` checks, turn on `delta`, and keep the database between restarts. The first document relaymon sees for a relay is its baseline.

## `relaymon.trustedRelayAssertions`

Off by default. Publishes kind 30385 trust scores derived from this monitor's own observations, signed with the same key. Keys in the sample: `relays` (defaults to `publisher.relays`), `min_observations`, `material_change_threshold`, `refresh_interval`, `history_retention`, `max_observations_per_relay`, `publish_unreachable`, `publish_blocked` and `algorithm.version` and `algorithm.url`.

## `health` and Uptime Kuma

Optional. A local HTTP health server and a push to [Uptime Kuma](https://github.com/louislam/uptime-kuma). If `health.enabled` is `true`, `server`, `kuma` and `thresholds` are all required.

| Key | Sample | Does |
| --- | --- | --- |
| `enabled` | `true` | Turns health monitoring on |
| `server.enabled`, `server.host`, `server.port` | `true`, `127.0.0.1`, `8080` | The health server. Keep it on `127.0.0.1` unless you put it behind a proxy. |
| `server.authEnabled` | `false` | Require `RELAYMON_HEALTH_AUTH_TOKEN` |
| `kuma.enabled`, `kuma.intervalMs` | `true`, `1m` | Push to Kuma, and how often |
| `kuma.degradedAsUp` | `true` | Report a degraded monitor as up, with a message |
| `kuma.startupGraceMs` | `30s` | Wait before the first push |
| `kuma.msgVerbosity` | `summary` | `summary` or `detailed` |
| `thresholds.checkIdleMs` | `5m` | Degraded if no check ran for this long |
| `thresholds.publishBacklogMax` | `100` | Degraded above this many unpublished events |
| `thresholds.errorRatePerMin` | `10` | Degraded above this many errors a minute |
| `thresholds.startupGraceMs` | `30s` | Grace period after startup |

Put secrets in the environment, never in the file: `RELAYMON_KUMA_PUSH_URL`, or `RELAYMON_KUMA_BASE_URL` with `RELAYMON_KUMA_TOKEN`. Each also has a `_FILE` variant.

## Environment

| Variable | Does |
| --- | --- |
| `RELAYMON_NSEC` | Required. The signing key, `nsec1…` or hex. |
| `RELAYMON_CONFIG_PATH` | Config file path. `-c` or `--config` on the command line overrides it. |
| `RELAYMON_KUMA_*`, `RELAYMON_HEALTH_AUTH_TOKEN` | See above |

The repository README also documents process-isolation settings, `publisher.transport` and `relaymon.checks.execution`. They need an exact, deployment-specific configuration, and relaymon rejects partial values. Leave them out unless you're running a qualified multinet deployment.
