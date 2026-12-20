---
title: Combine several monitors
description: Turn reports from several NIP-66 monitors into one online, stale or offline state per relay, using each monitor's own 10166 frequency.
---

# Combine several monitors

```ts
// liveness.mjs
import { EventStore, castEvent } from 'applesauce-core'
import { RelayPool } from 'applesauce-relay'
import { RelayDiscovery, RelayMonitor } from 'applesauce-common/casts'
import { lastValueFrom, toArray } from 'rxjs'

const RELAY = 'wss://relay.damus.io/'
const SOURCES = ['wss://relay.nostr.watch', 'wss://relaypag.es', 'wss://monitorlizard.nostr1.com']
const MULTIPLIER = 1.1 // nostr.watch's default; its users can pick 1 to 2
const SKEW = 300 // seconds of clock skew forgiven on future-dated reports
const MAX_FREQUENCY = 30 * 86400 // larger values aren't a usable cadence

// The monitors you trust. These are nostr.watch's defaults: eight fleet monitors and Fisherman.
const TRUSTED = [
  '9bbbb845e5b6c831c29789900769843ab43bb5047abe697870cb50b6fc9bf923', // Amsterdam
  '9b85d54cc4bc886d60782f80d676e41bc637ed3ecc73d2bb5aabadc499d6a340', // Johannesburg
  '9bb7cd94d7b688a4070205d9fb5e9cca6bd781fe7cabe780e19fdd23a036e0a1', // Mumbai
  '9ba6484003e8e88600f97ebffd897b2fe82753082e8e0cd8ea19aac0ff2b712b', // New York
  '9ba1d7892cd057f5aca5d629a5a601f64bc3e0f1fc6ed9c939845e25d5e1e254', // São Paulo
  '9bac3d58ef5a34c7c4a9b05b07c98e4afc56655542387b4d36c9d270f898592e', // Seoul
  '9ba0ce3dcc28c26da0d0d87fa460c78b602a180b61eb70b62aba04505c6331f4', // Silicon Valley
  '9ba046db56b8e6682c48af8d6425ffe80430a3cd0854d95381af27c5d27ca0f7', // Sydney
  '58faef87b34208c74ed36008eb3621a2a91f360c075c83b88e5348ea949df2d7', // Fisherman: Tor, I2P, FIPS
]

const store = new EventStore()
const pool = new RelayPool()
const fetchAll = (filter) => lastValueFrom(pool.request(SOURCES, filter).pipe(toArray()))

// 1. Each trusted monitor's newest report for the relay. Source relays can hold different
//    versions of the same addressable event, so keep the newest per monitor.
const newest = new Map()
for (const e of await fetchAll({ kinds: [30166], authors: TRUSTED, '#d': [RELAY] }))
  if ((newest.get(e.pubkey)?.created_at ?? 0) < e.created_at) newest.set(e.pubkey, e)
const reports = [...newest.values()].map((e) => castEvent(store.add(e) ?? e, RelayDiscovery, store))

// 2. Each monitor's frequency, from its kind 10166 announcement.
const frequency = new Map()
for (const e of await fetchAll({ kinds: [10166], authors: TRUSTED })) {
  const f = castEvent(store.add(e) ?? e, RelayMonitor, store).frequency
  if (Number.isInteger(f) && f > 0 && f <= MAX_FREQUENCY) frequency.set(e.pubkey, f)
}

// 3. Judge every report against its own monitor's window.
const now = Math.floor(Date.now() / 1000)
let state = 'offline'
for (const r of reports) {
  const f = frequency.get(r.event.pubkey)
  let age = now - r.event.created_at
  if (age < 0) age = -age <= SKEW ? 0 : null // future-dated beyond the skew: ignore
  if (!f || age === null) continue // no usable frequency, or from the future: can't judge
  const window = Math.floor(f * MULTIPLIER)
  const verdict = age <= window ? 'current' : age <= 2 * window ? 'missed one window' : 'lapsed'
  console.log(r.event.pubkey.slice(0, 8), `age ${age}s`, `window ${window}s`, verdict, `rtt-open ${r.rttOpen ?? '-'}`)
  if (age <= window) state = 'online'
  else if (age <= 2 * window && state !== 'online') state = 'stale'
}
console.log(`${RELAY}: ${state} (${reports.length} of ${TRUSTED.length} monitors reported)`)
process.exit(0)
```

Output on 20 December 2026:

```text
9bb7cd94 age 1690s window 15840s current rtt-open 805
9ba64840 age 1774s window 15840s current rtt-open 257
9bbbb845 age 1800s window 3960s current rtt-open 514
9ba1d789 age 3872s window 15840s current rtt-open 618
9ba0ce3d age 4966s window 15840s current rtt-open 324
9b85d54c age 8786s window 15840s current rtt-open 967
9ba046db age 12238s window 15840s current rtt-open 246
9bac3d58 age 12804s window 15840s current rtt-open 1268
58faef87 age 44930s window 95040s current rtt-open 649
wss://relay.damus.io/: online (9 of 9 monitors reported)
```

Install the same packages as in [Your first query](../first-query.md).

## The rule

This is the rule nostr.watch uses, in `apps/web/src/domain/freshness.ts`:

1. Take each trusted monitor's newest report for the relay.
2. Give each report a window of its monitor's `frequency` × 1.1, rounded down to whole seconds. `frequency` comes from the monitor's kind `10166` announcement.
3. The relay is **online** if at least one report is inside its window.
4. Otherwise it's **stale** if at least one report is inside twice its window: it missed one check, maybe late.
5. Otherwise it's **offline**.

Reports from monitors with no usable `frequency` are skipped, and so are reports dated more than 300 seconds in the future. The app also calls a relay **dead** once it has been offline for 30 days.

The multiplier is 1.1 by default. nostr.watch users can set it from 1 to 2 in steps of 0.05, on the preferences page. Make it a setting in your app too: a low value flags relays sooner, and a high one forgives monitors that run late.

Each report is judged against its own monitor's cadence, never a global time range. In the run above, the Amsterdam monitor (`9bbbb845`) checks hourly, so its window is 3,960 seconds; Fisherman (`58faef87`) checks daily, so a report 12 hours old still counts. One fixed cut-off, say "reports from the last hour", would have dropped six of the nine current reports, Fisherman's among them.

## Why only trusted monitors

Anyone can publish `30166` events. Without `authors`, the same query for `wss://relay.damus.io/` returned reports from 24 monitors, including ones last heard from two years earlier and some with no `10166` at all. Pick the monitors you trust, and let your users change the list. The `TRUSTED` list above is nostr.watch's default: its eight fleet monitors and Fisherman, which reports Tor, I2P and FIPS relays.

You'll find candidates with `{ kinds: [10166] }` on the same source relays, or on the [monitors page](https://nostr.watch/monitors/). When a visitor hasn't chosen monitors and fewer than three of the defaults are active, the app tops the list up with the best-ranked other active monitors (`monitors.minActive` and `fallback: 'rank'` in its config).

## Why several source relays

Source relays can hold different versions of the same addressable report, and one can lag. On the day of the run, relay.nostr.watch's newest `30166` was 57 minutes old. Ask several, then keep the newest event per monitor, as step 1 does.

## Combining the numbers

The state is one rule. Other fields need your own choice, because monitors in different places measure different things:

- **Latency** (`rttOpen`) depends on where the monitor is. The run above has 257 ms from one monitor and 1,268 ms from another. Show the monitor's location next to the number, or take the median of current reports.
- **NIPs and requirements** come from the relay's NIP-11 document, so current reports usually agree. When they don't, prefer the newest.
- **A monitor that can't reach a network** says nothing about relays on it. The eight nostr.watch fleet monitors don't report Tor, I2P or FIPS relays; Fisherman does. Check a monitor's `n` tags in its `10166` before you count its silence.

## Read the specification

- [Check that a report is fresh](./freshness.md): the same rule as a small function, with the boundary cases.
- [Combining reports from several monitors](https://docs.nostr.watch/protocol/concepts/combining-reports) and [Liveness and freshness](https://docs.nostr.watch/protocol/concepts/liveness), in the protocol suite.
- [How rstate combines reports](../understand/aggregation.md): what the REST API and CVM do on the server instead.
