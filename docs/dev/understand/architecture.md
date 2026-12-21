---
title: Architecture
description: How relaymon, trawler, rstate, the public API and the nostr.watch site fit together, and which packages each one uses.
---

# Architecture

nostr.watch has no central database of relay status. Monitors publish what they see as signed Nostr events to ordinary relays, and everything else reads those events.

```text
 user relay lists ──▶ trawler ──▶ trawler.db
 (kinds 2, 3, 10002, 30002)           │ seed
                                      ▼
                                  relaymon ──checks──▶ relays
                                      │
          publishes 30166, 10166, 1066, 0, 10002
                                      ▼
                    wss://relay.nostr.watch, wss://relaypag.es, …
                         │                          │
                         ▼                          ▼
                rstate (combines reports)    clients with applesauce
                         │                    and the nostr.watch site
                REST API and ContextVM
```

## The parts

| Part | Does | Runs |
| --- | --- | --- |
| [trawler](../run/trawler.md) | Finds relay URLs in users' relay lists and stores them | Deno, from the repository |
| [relaymon](../run/monitor.md) | Checks relays and publishes signed reports | Deno, from the repository or Docker |
| Relays | Store and serve the reports, like any other events | Any Nostr relay |
| [rstate](../run/rstate.md) | Reads reports from many monitors, combines them, serves REST and ContextVM | Node |
| nostr.watch site | A static site that reads from the REST API, ContextVM and the relays directly | Any static host |

Anyone can run a monitor. Clients choose which monitors to trust, so two clients can reach different answers about the same relay from the same events.

## Where each piece gets its data

- **relaymon** seeds its relay list from config, a file, an API, other monitors' reports, or trawler's database. See [`relaymon.seed`](../run/relaymon-config.md#relaymon-seed).
- **rstate** subscribes to kinds 10166 and 30166 on its `ingestRelays`. It serves the same routes as `https://api.nostr.watch/v2`.
- **The nostr.watch site** tries the REST API first, then ContextVM, then the relays (`wss://relay.nostr.watch`, `wss://relaypag.es`, `wss://monitorlizard.nostr1.com`). Live views, history and monitor selection read the relays directly.

## Which packages each app uses

| App | Packages |
| --- | --- |
| relaymon | `nocap` for checks, `nostrings` for relay URLs, `@nostrwatch/publisher` to build and sign kind 30166, `@nostrwatch/announce` for the 10166 announcement, profile and relay list, and `@nostrwatch/db` for SQLite. Kind 1066 is built in `apps/relaymon/src/delta`. |
| trawler | `nostrawl` to fetch relay lists, `nostrings` to clean the URLs, `@nostrwatch/db` for SQLite |
| rstate | Its own ingestion and aggregation code in `apps/rstate/src` |

In the repository, packages sit in three layers. `internal/` holds shared infrastructure, `libraries/` holds packages anyone can use, and `apps/` holds the services and the site. Dependencies point one way: internal, then libraries, then apps.

## Read more

- [How rstate combines reports](./aggregation.md)
- [Combine several monitors yourself](../data/combine-monitors.md)
- [Monitors, reports and consumers](https://docs.nostr.watch/protocol/concepts/monitors-reports-consumers), in the specification
