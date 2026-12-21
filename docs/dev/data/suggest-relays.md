---
title: Suggest relays in your app
description: Build a relay suggestion list from NIP-66 reports with applesauce, filtered by freshness, network, payment and AUTH, and ranked by latency.
---

# Suggest relays in your app

```ts
// suggest.mjs
import { EventStore, castEvent } from 'applesauce-core'
import { RelayPool } from 'applesauce-relay'
import { RelayDiscovery, RelayMonitor } from 'applesauce-common/casts'
import { lastValueFrom, toArray } from 'rxjs'

const SOURCES = ['wss://relay.nostr.watch', 'wss://relaypag.es', 'wss://monitorlizard.nostr1.com']
const MONITOR = '9bbbb845e5b6c831c29789900769843ab43bb5047abe697870cb50b6fc9bf923' // nostr.watch, Amsterdam
const MULTIPLIER = 1.1

const store = new EventStore()
const pool = new RelayPool()
const fetchAll = (filter) => lastValueFrom(pool.request(SOURCES, filter).pipe(toArray()))

// Ask only for reports young enough to be current for this monitor.
const [announcement] = await fetchAll({ kinds: [10166], authors: [MONITOR] })
const { frequency } = castEvent(store.add(announcement) ?? announcement, RelayMonitor, store)
const since = Math.floor(Date.now() / 1000) - Math.floor(frequency * MULTIPLIER)

// One report per relay, the newest: sources can hold different versions of it.
const byRelay = new Map()
for (const e of await fetchAll({ kinds: [30166], authors: [MONITOR], '#n': ['clearnet'], since })) {
  const url = e.tags.find((t) => t[0] === 'd')?.[1]
  if ((byRelay.get(url)?.created_at ?? 0) < e.created_at) byRelay.set(url, e)
}

const suggestions = [...byRelay.values()]
  .map((e) => castEvent(store.add(e) ?? e, RelayDiscovery, store))
  .filter((r) => r.rttOpen !== undefined) // the monitor could open a connection
  .filter((r) => r.requirements.includes('!payment') && r.requirements.includes('!auth')) // says free and no AUTH
  .sort((a, b) => a.rttOpen - b.rttOpen)

console.log(`${byRelay.size} current clearnet reports, ${suggestions.length} free and open`)
for (const r of suggestions.slice(0, 5)) console.log(`${r.rttOpen} ms`, r.url)
process.exit(0)
```

Output on 20 December 2026:

```text
1594 current clearnet reports, 1402 free and open
19 ms wss://nostr.ffta.eu/
19 ms wss://relay.friendhyve.social/
20 ms wss://nostr.hanshan.io/
21 ms wss://nostr.1312.media/
22 ms wss://relay.cosmicbolt.net/
```

Install the same packages as in [Your first query](../first-query.md).

## What each step does

1. **One monitor, fresh reports only.** The `since` filter asks relays only for reports inside the monitor's window ([freshness](./freshness.md)), so every relay on the list was checked recently. Using one monitor keeps the latencies comparable: they're all measured from the same place, here Amsterdam.
2. **`#n: ['clearnet']`.** Most clients can't reach Tor, I2P or FIPS relays. Drop this filter, or use `['tor']`, if yours can.
3. **One report per relay.** Three sources return overlapping copies, and possibly different versions; the `Map` keyed on the `d` tag keeps the newest.
4. **`rttOpen !== undefined`.** The monitor opened a connection. A report without `rtt-open` is a relay it couldn't reach, or didn't try.
5. **`!payment` and `!auth`.** The relay's NIP-11 document says it's free and doesn't require AUTH (NIP-42). A relay that says nothing about either is dropped, which is the safe default for a new user. Keep those relays if you'd rather show more.
6. **Sort by `rttOpen`.** Fastest first, from the monitor's location.

## Make it fit your users

- **Latency is the monitor's, not your user's.** 19 ms from Amsterdam means little to someone in Sydney. Pick the monitor closest to your user: nostr.watch runs monitors in Amsterdam, Johannesburg, Mumbai, New York, São Paulo, Seoul, Silicon Valley and Sydney. Their pubkeys are on the [monitors page](https://nostr.watch/monitors/) and in [Combine several monitors](./combine-monitors.md).
- **Writes.** `R` can be `writes` or `!writes`, from the NIP-11 `restricted_writes` limitation: `writes` means the relay accepts events only when some condition is met, such as payment, proof of work or a whitelist. Prefer `!writes` before you suggest a relay as an outbox.
- **NIP support.** Add `'#N': ['50']` to the filter for search relays, or check `report.supportedNIPs.includes('50')` (strings, not numbers).
- **Proof of work.** nostr.watch monitors write the difficulty as a third element, `["R", "pow", "16"]`. `requirements` returns only `"pow"`, so check `requirements.includes('pow')` and read the third element of the tag for the number. `'#R': ['pow']` matches these reports; a difficulty isn't filterable.
- **Paid relays aren't bad suggestions.** A user who pays may want them. Show them separately rather than dropping them.

## The same list from the REST API

If you'd rather not speak Nostr, [Find relays for your app](../api/find-relays.md) gets a similar list in one HTTP request, with freshness and combining done on the server.

## Read the specification

- [Public, paid and private relays](https://docs.nostr.watch/guide/paid-private-relays), for what the requirements mean to users.
- [The `R` tag](https://docs.nostr.watch/protocol/reference/tags), in the protocol suite's tag index.
