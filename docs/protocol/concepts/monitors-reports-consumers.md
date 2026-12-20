---
title: Monitors, reports and consumers
description: The three roles in NIP-66, the events each one publishes or reads, and how a consumer finds monitors and their reports.
---

# Monitors, reports and consumers

NIP-66 has three roles. This page defines them and the terms the rest of the suite uses.

## Terms

| Term | Definition |
|---|---|
| Monitor | A Nostr key that checks relays and publishes the results as events. One program may run several monitors, each with its own key |
| Report | One kind `30166` event: a monitor's latest observation of one relay |
| Announcement | One kind `10166` event: a monitor's statement that it publishes reports, with its check interval |
| Consumer | A client, service or relay that reads reports |
| Address | The triple kind, author pubkey and `d` value. A relay keeps one `30166` event per address |
| Check | One probe of one relay by one monitor, such as opening a WebSocket or fetching the NIP-11 document |

## Monitors

`Specified` A monitor publishes `30166` events. A `10166` announcement is optional, and "is intended for monitors who intend to provide monitoring services at a regular and predictable frequency" ([NIP-66, relay monitor announcements](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-monitor-announcements)).

`Specified` Monitors SHOULD also publish a kind `0` profile and a kind `10002` relay list ([NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-monitor-announcements)).

`Observed 2026-12-20` 48 authors had a `10166` event on the three sampled relays. 14 of those events were updated in the last 30 days, and the oldest was 1,005 days old. The [monitors page](https://nostr.watch/monitors/) lists the `10166` authors that nostr.watch reads.

## Reports

`Specified` A `30166` event is addressable. Its only required tag is `d`, set to the relay's normalised URL ([NIP-66, relay discovery events](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events)).

Because the event is addressable, a relay that stores reports keeps the newest one per address and drops the rest. A report therefore says what one monitor saw at `created_at`, and nothing about earlier checks. nostr.watch monitors publish history as a separate, non-replaceable kind: [Kind 1066](../extensions/1066.md).

`Observed 2026-12-20` 14 authors published `30166` events in the sample. The newest 500 per relay gave 1,060 distinct addresses.

## Consumers

A consumer reads reports in three steps:

1. Find monitors: query kind `10166`, optionally filtered by `#n` network or by author.
2. Read reports: query kind `30166` from the chosen authors, filtered by `#d` for one relay or by other tags for a set.
3. Judge each report's age against the author's `frequency` ([Liveness and freshness](./liveness.md)).

```json
["REQ", "monitors", { "kinds": [10166] }]
["REQ", "reports", { "kinds": [30166], "authors": ["<monitor pubkey>"], "#d": ["wss://relay.damus.io/"] }]
```

[Filters](../reference/filters.md) lists the filters that work against live data, and the ones that look right and return little.

`Specified` Clients MUST NOT require `30166` events to function, and absence of monitoring data MUST NOT prevent relay connections ([NIP-66, risk mitigation](https://github.com/nostr-protocol/nips/blob/master/66.md#risk-mitigation)). [Client requirements](../implementing/clients.md) restates the full list.

## Where the events are stored

The NIP does not say where monitors publish. A monitor that follows the `10002` recommendation lists its outbox relays there. The three relays sampled for this suite store NIP-66 events from several monitors: `wss://relay.nostr.watch`, `wss://relaypag.es` and `wss://monitorlizard.nostr1.com`.

## Related

- Read the specification: [Kind 30166](../reference/30166.md), [Kind 10166](../reference/10166.md)
- Build with this: [Read monitor reports](https://docs.nostr.watch/dev/data/read-reports), [Run a monitor](https://docs.nostr.watch/dev/run/monitor)
- For definitions in plain language: [Monitors](https://docs.nostr.watch/guide/monitors)
