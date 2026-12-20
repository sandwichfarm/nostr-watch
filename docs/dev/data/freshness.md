---
title: Check that a report is fresh
description: Decide whether a NIP-66 report still counts, from its age and its monitor's 10166 frequency, with the same rule and defaults as nostr.watch.
---

# Check that a report is fresh

```ts
// freshness.mjs
// The rule nostr.watch uses (apps/web/src/domain/freshness.ts), without the app around it.
export const MULTIPLIER = 1.1 // default; the app clamps user values to 1..2 in steps of 0.05
const SKEW = 300 // seconds a report may be dated in the future and still count as "now"
const MAX_FREQUENCY = 30 * 86400 // larger frequencies aren't "regular and predictable": skip the monitor

export function relayLiveness(reports, multiplier = MULTIPLIER, now = Math.floor(Date.now() / 1000)) {
  let stale = false
  for (const { at, frequency } of reports) {
    if (!Number.isInteger(frequency) || frequency <= 0 || frequency > MAX_FREQUENCY) continue // no usable frequency
    let age = now - at
    if (age < 0) { if (-age > SKEW) continue; age = 0 } // future-dated beyond the skew: ignored
    const window = Math.floor(frequency * multiplier)
    if (age <= window) return 'online'
    if (age <= 2 * window) stale = true
  }
  return stale ? 'stale' : 'offline'
}
```

```ts
// Boundaries for one monitor that checks hourly: window = floor(3600 × 1.1) = 3960 s.
const NOW = 1_800_000_000
const check = (age) => relayLiveness([{ at: NOW - age, frequency: 3600 }], 1.1, NOW)
console.log(3960, check(3960)) // online
console.log(3961, check(3961)) // stale
console.log(7920, check(7920)) // stale
console.log(7921, check(7921)) // offline
console.log('future 60 s', relayLiveness([{ at: NOW + 60, frequency: 3600 }], 1.1, NOW)) // online
console.log('future 1 h', relayLiveness([{ at: NOW + 3600, frequency: 3600 }], 1.1, NOW)) // offline
console.log('two monitors', relayLiveness([{ at: NOW - 7200, frequency: 3600 }, { at: NOW - 7200, frequency: 21600 }], 1.1, NOW)) // online
```

```text
3960 online
3961 stale
7920 stale
7921 offline
future 60 s online
future 1 h offline
two monitors online
```

No network needed: `node freshness.mjs` runs the checks. `reports` is one entry per monitor: `at` is the report's `created_at`, and `frequency` is that monitor's `10166` frequency in seconds. [Combine several monitors](./combine-monitors.md) fetches both with applesauce.

## Why a report goes stale

A `30166` report has no expiry. It says what a monitor saw at `created_at`, and it stays on relays until the same monitor publishes a newer one for the same relay. A report from a monitor that stopped two years ago looks the same as one from a minute ago. The only thing that tells you how old is too old is the monitor's own promise in its `10166` announcement: `frequency`, the number of seconds between its checks.

So the question is never "is this report recent?" but "has this monitor checked again since, when it said it would?"

## The numbers

| Name | Value | Unit | Where it comes from |
|---|---|---|---|
| `frequency` | per monitor; 10 to 86,400 seen live | seconds | `["frequency", "3600"]` in the monitor's `10166` |
| multiplier | 1.1 by default, 1 to 2 in steps of 0.05 | | nostr.watch preference; make it a setting |
| window | `floor(frequency × multiplier)` | seconds | 3,960 for an hourly monitor |
| skew tolerance | 300 | seconds | Reports dated up to 5 minutes ahead count as "now"; further ahead, they're ignored |
| largest accepted `frequency` | 2,592,000 (30 days) | seconds | Larger values aren't "regular and predictable", so the monitor is skipped |
| dead | offline for 30 days | | The app's label for relays that are gone |

States, for a relay with several monitors:

| State | Means |
|---|---|
| online | At least one report is inside its monitor's window |
| stale | None is, but at least one is inside twice its window: one missed check |
| offline | Every report is older than twice its window, or no monitor could be judged |

The multiplier leaves room for a monitor that runs a little late. With 1, an hourly monitor that publishes at 61 minutes makes the relay stale for a minute.

## When the frequency is missing or wrong

- **No `10166` at all, or no `frequency` tag.** You can't judge the report, so skip it. In one live query for `wss://relay.damus.io/`, 5 of the 24 monitors that had reported had no announcement with a frequency.
- **`frequency` that isn't a positive whole number.** `RelayMonitor.frequency` in applesauce returns `parseInt` of the tag, so `"abc"` becomes `NaN` and `"3600.5"` becomes `3600`. `Number.isInteger(frequency) && frequency > 0` catches the first.
- **The monitor publishes late.** Its reports fall outside the window and its relays go stale. That's correct: the monitor broke its own promise. Pick monitors that keep it; the [monitors page](https://nostr.watch/monitors/) shows each one's cadence.

Reading the `timeout` tags from the same announcement has its own problem with tag order. See [the timeout tag-order gap](./read-reports.md#the-timeout-tag-order-gap).

## The REST API and CVM do this for you

The [REST API](../api/index.md) and [CVM](../cvm/index.md) judge freshness on the server, with their own thresholds. nostr.watch never re-judges their answers with this rule; it applies only to raw NIP-66 events.

## Read the specification

- [Liveness and freshness](https://docs.nostr.watch/protocol/concepts/liveness), in the protocol suite, is the home of this rule.
- [How relays are checked](https://docs.nostr.watch/guide/how-relays-are-checked), for non-developers.
