---
title: Your first query
description: Fetch every monitor's latest report for one relay with applesauce, in about 15 lines of TypeScript, and read what comes back.
---

# Your first query

```bash
npm install applesauce-core@7.2.0 applesauce-relay@7.3.0 applesauce-common@7.1.3 rxjs@7.8.2
```

```ts
// first-query.mjs
import { EventStore, castEvent } from 'applesauce-core'
import { RelayPool } from 'applesauce-relay'
import { RelayDiscovery } from 'applesauce-common/casts'

const store = new EventStore()
const pool = new RelayPool()

pool
  .request(['wss://relay.nostr.watch'], { kinds: [30166], '#d': ['wss://relay.damus.io/'] })
  .subscribe({
    next: (event) => {
      const report = castEvent(store.add(event) ?? event, RelayDiscovery, store)
      console.log(report.author.pubkey.slice(0, 8), report.rttOpen, report.supportedNIPs.slice(0, 6))
    },
    complete: () => process.exit(0),
  })
```

```bash
node first-query.mjs
```

On 20 December 2026 this printed 20 lines. The first few:

```text
9ba0ce3d 324 [ '1', '2', '4', '9', '11', '28' ]
9bbbb845 501 [ '1', '2', '4', '9', '11', '28' ]
9b85d54c 967 [ '1', '2', '4', '9', '11', '28' ]
45df0580 852 []
6d9717bc undefined [ '1', '2', '4', '9', '11', '28' ]
```

Tested with Node 26.14, which has a global `WebSocket`. Apart from `process.exit`, the same code runs in a browser.

## What happened

1. `RelayPool.request` opened a WebSocket to `wss://relay.nostr.watch`, sent the filter, collected events until the relay said it had sent everything stored (EOSE), and completed.
2. The filter asks for kind `30166`, a relay discovery report, with a `d` tag of `wss://relay.damus.io/`. A **monitor** is a Nostr key that checks relays and publishes one `30166` per relay it checked. It's addressable, so each monitor keeps only its latest report for that relay.
3. `store.add` puts the event in an in-memory `EventStore` and returns the stored copy: the one already there if it has seen this event, or `null` if it ignored it. The `?? event` covers `null`.
4. `castEvent(..., RelayDiscovery, store)` wraps the event in typed getters. `RelayDiscovery` throws if the event has no `d` tag.

Each line is one monitor. The columns are the monitor's pubkey (first 8 hex characters), `rttOpen` (milliseconds to open a WebSocket, from that monitor's location) and the first six NIPs from the relay's NIP-11 document. NIP numbers come back as strings.

`undefined` means that report has no `rtt-open` tag: the monitor didn't measure it, or couldn't connect. An empty NIP list means the relay's NIP-11 document listed none, or the monitor didn't fetch it.

## Query both forms of the URL

Recent reports from nostr.watch monitors write a bare host with a trailing `/`. With `'#d': ['wss://relay.damus.io']` the same query returned 1 event instead of 20. Older reports and other monitors vary, so query both forms, or normalize URLs before you query; [Clean up relay URLs](./toolbox/relay-urls.md) shows how. The REST API and CVM are the other way round: their `relayUrl` parameter wants no trailing slash.

## Old reports are in there too

Some of those 20 reports are months old, from monitors that have stopped. Before you trust a report, check it against its monitor's cadence: [Check that a report is fresh](./data/freshness.md).

## Next

- [Read relay reports](./data/read-reports.md): every field, and the tags applesauce has no getter for.
- [Combine several monitors](./data/combine-monitors.md): turn those 20 lines into one online or offline answer.
- [Kind 30166 reference](https://docs.nostr.watch/protocol/reference/30166)
