---
title: Keep a live view
description: Hold a subscription open with applesauce so new NIP-66 reports land in an EventStore, and render your UI from the store.
---

# Keep a live view

```ts
// live-view.mjs
import { EventStore, castEvent, mapEventsToStore } from 'applesauce-core'
import { RelayPool, onlyEvents } from 'applesauce-relay'
import { RelayDiscovery } from 'applesauce-common/casts'

const store = new EventStore()
const pool = new RelayPool()

// Keep one subscription open. The store keeps only the newest 30166 per monitor and relay.
const sub = pool
  .subscription(['wss://relaypag.es'], { kinds: [30166], since: Math.floor(Date.now() / 1000) })
  .pipe(onlyEvents(), mapEventsToStore(store))
  .subscribe()

// Render from the store, not from the socket.
const view = store.timeline({ kinds: [30166] }).subscribe((events) => {
  if (!events.length) return
  const newest = castEvent(events[0], RelayDiscovery, store)
  console.log(new Date().toISOString().slice(11, 19), `${events.length} reports`, 'newest:', newest.url, newest.rttOpen ?? 'no rtt-open')
})

setTimeout(() => { view.unsubscribe(); sub.unsubscribe(); process.exit(0) }, 20_000)
```

In 20 seconds on 20 December 2026, this printed 15 updates:

```text
20:51:11 1 reports newest: wss://podsystems.nostr1.com/ 678
20:51:12 2 reports newest: wss://hortopato.cc/ 141
20:51:14 3 reports newest: wss://nostr.stgoste.de/ 1465
20:51:31 15 reports newest: wss://nostrrelay.com/ 524
```

Install the same packages as in [Your first query](../first-query.md).

## How it works

- **`pool.subscription`** stays open after the relay's EOSE, unlike `pool.request`, which completes. It emits relay messages as well as events, so `onlyEvents()` drops everything that isn't an event.
- **`since: now`** asks only for reports published from now on. For an initial picture, run a `request` first (see [Read relay reports](./read-reports.md)), then subscribe with `since` set to when it finished.
- **`mapEventsToStore(store)`** adds each event to the store. `30166` is addressable: a new report from the same monitor for the same relay replaces the old one, so the store never holds stale duplicates. Set `new EventStore({ keepOldVersions: true })` if you want history.
- **`store.timeline(filter)`** emits the full, sorted list of matching events every time it changes, newest first. Drive your UI from it, and the socket and the view stay decoupled: anything that adds events to the store, from any relay, updates the view.

To stop, unsubscribe from both. Unsubscribing from `sub` ends the relay subscription.

## Pick the source relay with care

This example reads from `wss://relaypag.es`. On 20 December 2026, the newest `30166` on `wss://relay.nostr.watch` was 57 minutes old, while relaypag.es and `wss://monitorlizard.nostr1.com` had reports from the last few seconds. Source relays lag, drop events and go down, so pass all three to `subscription`; the pool merges them.

```ts
const SOURCES = ['wss://relay.nostr.watch', 'wss://relaypag.es', 'wss://monitorlizard.nostr1.com']
```

Each source then sends you its copy of the same report. The store deduplicates by event id, and keeps the newest version per monitor and relay.

## Narrow the stream

The unfiltered stream is busy: 15 new reports in 20 seconds on relaypag.es in the run above, which is over 2,500 an hour. Filter at the relay:

```ts
{ kinds: [30166], authors: [MONITOR_PUBKEY], since }   // one monitor you trust
{ kinds: [30166], '#d': ['wss://nos.lol/'], since }    // one relay
{ kinds: [30166], '#n': ['tor'], since }               // one network
```

A monitor publishes on its own schedule. A filter on one monitor can stay silent for most of its `frequency`; an hour is common.

## Failures

- **A source relay drops the connection.** By default a subscription retries a failed connection 3 times. Change it with the `subscriptionReconnect` option, which `new RelayPool({ ... })` accepts. With several sources, the others carry on.
- **Nothing arrives.** Your filter may be too narrow, or the source may be behind. Compare with a `request` on another source.
- **A report arrives but is old.** Relays forward what they receive, including late or replayed events. Judge each report with [Check that a report is fresh](./freshness.md) before you show a relay as online.
