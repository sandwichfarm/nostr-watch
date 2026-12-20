---
title: Run rstate
description: Run rstate, which reads reports from many monitors, combines them into one state per relay, and serves it over REST and ContextVM.
---

# Run rstate

rstate subscribes to monitor reports on the relays you name, combines every monitor's view of each relay into one state, and serves the result. It's the same route set as `https://api.nostr.watch/v2`: `/relays`, `/relays/state`, `/relays/search`, `/relays/nearby` and the rest.

```bash
cd nostr-watch/apps/rstate
pnpm install
cp config.sample.yaml config.yaml
```

Edit `config.yaml` for a local REST server with no ContextVM:

```yaml
ingestRelays:
  - 'wss://relay.nostr.watch'
  - 'wss://relaypag.es'

cvm:
  enabled: false

rest:
  enabled: true
  host: 127.0.0.1
  port: 3000
```

Then run it:

```bash
pnpm dev                     # watch mode, from source
pnpm build && pnpm start     # or build to dist/ and run that
```

You need Node 20 or later. rstate isn't published to npm or JSR. The API reference is served at `http://127.0.0.1:3000/`.

## How it works

1. **Ingest.** rstate subscribes to kind 10166 (monitor announcements) and kind 30166 (reports) on `ingestRelays`.
2. **Keep the latest.** It keeps one report per monitor per relay. A newer report from the same monitor replaces the old one.
3. **Combine.** Every 30 seconds it recomputes each relay's state from those reports. [How rstate combines reports](../understand/aggregation.md) explains the rules.
4. **Evict.** Every 5 minutes it drops reports older than three times the slowest monitor's frequency, with a floor of one hour.

## Configuration

The config file is `./config.yaml`. Set `CONFIG_FILE` or pass `--config <path>` to use another. Environment variables override the file.

| Key | Variable | Sample | Does |
| --- | --- | --- | --- |
| `logLevel` | `LOG_LEVEL` | `info` | Log level |
| `ingestRelays` | `INGEST_RELAYS` | — | Relays to read monitor events from. Comma-separated in the variable. |
| `rest.enabled` | `REST_ENABLED` | `false` | Serve the REST API |
| `rest.host`, `rest.port` | `REST_HOST`, `REST_PORT` | `127.0.0.1`, `3000` | Where it listens |
| `rest.corsOrigins` | `REST_CORS_ORIGINS` | `http://localhost:3000` | Allowed browser origins |
| `rest.enableSwagger` | `REST_ENABLE_SWAGGER` | `true` | Serve the API reference |
| `rest.rateLimit.*` | `REST_RATE_LIMIT_ENABLED`, `_RPS`, `_BURST` | on, 10, 100 | Requests per second per client, and burst |
| `aggregation.quorum` | `AGG_QUORUM` | `0.5` | Share of monitors that must agree on a yes or no value |
| `aggregation.labelQuorum` | `AGG_LABEL_QUORUM` | `0.3` | Share of monitors that must report a NIP |
| `aggregation.madScale` | `AGG_MAD_SCALE` | `3.0` | How far a latency can be from the median before it's ignored |
| `cache.maxSize`, `cache.ttlSeconds` | `CACHE_MAX_SIZE`, `CACHE_TTL_SECONDS` | `10000`, `60` | Response cache |
| `cvm.enabled` | `CVM_ENABLED` | `true` | Serve over ContextVM |
| `cvm.relays` | `CVM_RELAYS` | `ws://localhost:6969` | Relays for ContextVM traffic |
| — | `CVM_SERVER_NSEC` | — | Required when ContextVM is on |
| `publishing.enabled` | `PUBLISH_ENABLED` | `false` | Publish combined state as events |
| — | `PUBLISH_SIGNING_KEY` | — | Key for publishing |

## ContextVM

With `cvm.enabled: true`, rstate needs `cvm.relays` and `CVM_SERVER_NSEC`, and stops at startup without them. To keep test traffic off public relays, it refuses to start if `cvm.relays` names one of a built-in list of public relays, such as `relay.contextvm.org`, `relay.nostr.watch`, `nos.lol` or `relay.damus.io`. Use a local relay such as `ws://localhost:6969` while you develop. Set `CVM_ALLOW_PRODUCTION_RELAYS=true` or `NODE_ENV=production` to allow the public ones.

To use the public ContextVM server instead of running your own, see [CVM](../cvm/index.md).

## Command line

`pnpm cli <command>` runs `src/cli.ts`:

| Command | Does |
| --- | --- |
| `config:validate`, `config:show` | Checks or prints the config. Takes `--config <path>`. |
| `health` | Health check |
| `cache:stats` | Cache statistics |
| `relay:test` | Tests a relay connection |
| `key:generate` | Generates a key |
