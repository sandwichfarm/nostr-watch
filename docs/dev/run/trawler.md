---
title: Find relays to monitor (trawler)
description: Run trawler to discover relay URLs from users' relay lists and store them in SQLite, where relaymon can pick them up.
---

# Find relays to monitor

trawler reads relay lists that users publish (event kinds 2, 3, 10002 and 30002) from a pool of relays, pulls the relay URLs out of them, and stores the relays in a SQLite database. Point relaymon's `db` seed source at that database and it monitors every relay trawler finds.

```bash
cd nostr-watch/apps/trawler
cat > config.yaml <<'EOF'
logLevel: info
trawler:
  db:
    path: ./data/trawler.db
    enableWAL: true
  concurrency: 3
  seed:
    interval: 60000
    sources: [config]
    options:
      allowedNetworks: [clearnet]
      config:
        - wss://relay.nostr.watch
        - wss://relaypag.es
EOF
deno task start
```

You need [Deno](https://deno.com). trawler isn't published, and the folder has no `config.yaml`. Write your own as above. Without one, trawler starts with an empty config and its built-in relays.

## Configuration

trawler reads `TRAWLER_CONFIG_PATH`, then `CONFIG_PATH`, then `./config.yaml`.

| Key | Default | Does |
| --- | --- | --- |
| `logLevel` or `trawler.logLevel` | `info` | Log level |
| `trawler.db.path` | — | SQLite file. `TRAWLER_DB_PATH` overrides it. |
| `trawler.db.enableWAL` | — | Write-ahead logging. `TRAWLER_DB_WAL` overrides it. |
| `trawler.concurrency` | `3` | Relays fetched in parallel |
| `trawler.restDuration` | — | Milliseconds to rest between passes |
| `trawler.statusInterval` | `30` | Seconds between status lines |
| `trawler.seed.sources` | — | Any of `config`, `static`, `api`, `events`, `db` and `cache` |
| `trawler.seed.options.allowedNetworks` | `[clearnet]` | Networks to accept from seeds: `clearnet`, `tor`, `i2p`, `fips` |

The code ignores `trawler.relaysPerBatch`: it always fetches one relay per job. The README's `cp config.yaml config.local.yaml` step also fails, because there's no `config.yaml` to copy.

## FIPS relays

trawler accepts `<npub>.fips` hostnames from relay lists and stores them with `network=fips`. An `npub` is allowed only in a hostname ending in `.fips`. To seed FIPS relays, add `fips` to `allowedNetworks`. See [Monitor Tor, I2P and FIPS](./networks.md).

## Tasks

| Task | Does |
| --- | --- |
| `deno task start` | Runs trawler until you stop it |
| `deno task compile` | Builds `dist/trawler` |
| `deno task test` | Runs the tests |
| `deno task force-refresh` | Deletes `node_modules`, `deno.lock` and Deno's npm cache, then starts. Use it only to recover from a broken dependency cache. |

## Use it with relaymon

In relaymon's `config.yaml`:

```yaml
relaymon:
  seed:
    sources: [db]
    options:
      db:
        path: /path/to/trawler.db
```

The `trawler-relaymon` [Docker stacks](./docker.md) wire this up for you.
