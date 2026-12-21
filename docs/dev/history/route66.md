---
title: route66
description: Reference for @nostrwatch/route66, the older all-in-one client for nostr.watch relay data, and what to use instead.
---

# route66

`route66` was the first nostr.watch client library. It subscribes to monitor reports, caches relay state locally, and exposes services for relays, monitors and history. It's kept as reference. For new projects, use [applesauce to read relay reports](../data/read-reports.md) and [relay-chronicle](./relay-chronicle.md) for history.

## Status

| | Version |
| --- | --- |
| npm `@nostrwatch/route66` | 0.0.2 |
| Repository `libraries/route66` | 0.0.6 |
| JSR | Not published |

The README's quick start doesn't run in Node with the npm packages. It pulls in `@nostrwatch/worker-relay`, which is browser only, and fails with `ERR_MODULE_NOT_FOUND` for `@nostrwatch/worker-relay/dist/interface`.

## Shape

```ts
import { Route66 } from '@nostrwatch/route66'
import { NostrSqliteAdapter } from '@nostrwatch/route66-cacheadapter-nostrsqlite'
import { NostrToolsAdapter } from '@nostrwatch/route66-wsadapter-nostrtools'

const r66 = new Route66({ cacheAdapter: new NostrSqliteAdapter(), websocketAdapter: new NostrToolsAdapter() })
await r66.boot()
await r66.ready()
const relays = await r66.relays?.getRelays({ network: 'clearnet' })
```

Both adapter packages are at 0.0.2 on npm.

| Export | Is |
| --- | --- |
| `Route66` | The entry point. Takes a cache adapter and a WebSocket adapter. Has `boot`, `ready`, `shutdown`, `relays`, `monitors` and `cache`. |
| `StateManager` | Shared state and lifecycle events |
| `ChronicleService` | Relay history from kind 1066 events |
| `MonitorManager`, `Service`, `CacheAdapter` | Base classes for services and adapters |

## Moving off route66

| route66 | Use instead |
| --- | --- |
| `r66.relays` | Kind 30166 reports through applesauce's `RelayDiscovery` cast. See [Read relay reports](../data/read-reports.md). |
| `r66.monitors` | Kind 10166 announcements through applesauce's `RelayMonitor` cast |
| `ChronicleService` | [relay-chronicle](./relay-chronicle.md), which also exports a `Route66EventStorage` |
| Deciding which relays are online | [Check that a report is fresh](../data/freshness.md) |
