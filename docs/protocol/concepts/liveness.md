---
title: Liveness and freshness
description: How a consumer infers that a relay is reachable from the age of a 30166 report and its monitor's frequency, and where NIP-66 stops.
---

# Liveness and freshness

NIP-66 does not define an online or offline state. A consumer infers both from the age of reports. This page defines the terms, states what the NIP provides, and gives the rule nostr.watch applies as one worked choice.

## Terms

| Term | Definition |
|---|---|
| Age | `now − created_at` of a report, in seconds |
| Frequency | The value of a monitor's `frequency` tag on kind `10166`, in seconds |
| Window | The age up to which a report counts as current. A consumer chooses it from the frequency |
| Fresh report | A report whose age is within its window |
| Liveness | A consumer's judgement that a relay was reachable recently, derived from fresh reports |

## What the NIP provides

`Specified` A `30166` event documents "relay characteristics inferred either from a relay's NIP 11 document, or via probing" ([NIP-66, relay discovery events](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events)). It has no tag for success, failure or state.

`Specified` The `frequency` tag on kind `10166` is "the frequency in seconds at which the monitor publishes events" ([NIP-66, relay monitor announcements](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-monitor-announcements)).

Two consequences follow from the text:

1. A report records an observation that succeeded far enough to produce tags. The NIP has no event for "checked and failed".
2. The only clock a consumer has is `created_at` compared with the author's `frequency`. A monitor without a `10166` event, or without a `frequency` tag, gives no window.

## Absence is the signal

A monitor that checks a relay every `frequency` seconds replaces the relay's report each time the check succeeds. When the relay stops answering, the monitor stops publishing for that address, and the last report ages. A consumer sees the relay go down as a report that is older than expected.

`Extension` relaymon, the nostr.watch monitor, publishes a `30166` report only when a check finds the relay online (`apps/relaymon/src/core/worker.ts`). It records failed checks in kind `1066` with a `retry` tag, outside NIP-66 ([Kind 1066](../extensions/1066.md)).

`Observed 2026-12-20` Announced frequencies range from 10 to 86,400 seconds. Among the newest `10166` per author (48), the most common value is `3600` (14 monitors).

## The nostr.watch rule

`Extension` The nostr.watch app applies this rule per relay, over the newest report from each selected monitor (`apps/web/src/domain/freshness.ts`):

| State | Condition |
|---|---|
| Online | At least one report has age ≤ `frequency` × multiplier |
| Stale | No report is fresh, and at least one has age ≤ 2 × (`frequency` × multiplier) |
| Offline | Otherwise |
| Dead | Offline for 30 days |

The multiplier defaults to `1.1`. Users can set it from 1 to 2 in steps of 0.05. The window is rounded down to whole seconds. Reports dated up to 300 seconds in the future count as age 0. Later ones are ignored, as are monitors with no usable `frequency` or a `frequency` above 30 days.

The multiplier allows for the time a check run takes. A monitor with `frequency` `3600` that checks 2,000 relays in sequence may publish one relay's report several minutes after the hour.

## Choices a consumer has to make

`Specified` The NIP leaves these open. `Extension` The options and effects below are nostr.watch's analysis.

| Choice | Options | Effect |
|---|---|---|
| Window | `frequency`, `frequency` × a multiplier, or a fixed age | A window equal to `frequency` marks relays offline during a monitor's normal run time |
| Monitors without `frequency` | Ignore, or apply a fixed window | Ignoring them drops their reports from liveness |
| Several monitors | Any fresh report, a quorum, or a weighted score | [Combining reports](./combining-reports.md) |
| Clock skew | Reject future `created_at`, or tolerate a margin | A strict rule drops reports from monitors with fast clocks |

## Related

- Read the specification: [Kind 10166, `frequency`](../reference/10166.md#frequency)
- Build with this: [Check that a report is fresh](https://docs.nostr.watch/dev/data/freshness)
- For definitions in plain language: [How relays are checked](https://docs.nostr.watch/guide/how-relays-are-checked)
