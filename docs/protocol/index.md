---
title: NIP-66 protocol reference
description: What NIP-66 defines, what it leaves open, and how this suite marks each statement as specified, observed or a nostr.watch extension.
---

# NIP-66 protocol reference

[NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md) defines two Nostr event kinds for relay monitoring. Its status is `draft` `optional` `relay`. This suite documents the NIP, what monitors publish under it, and the parts nostr.watch adds.

## What the NIP defines

| Kind | Name | Type | Purpose |
|---|---|---|---|
| `30166` | Relay discovery | Addressable | One monitor's latest observation of one relay, keyed by the `d` tag |
| `10166` | Relay monitor announcement | Replaceable | A monitor's statement that it publishes `30166` events, and how often |

The NIP also names a list of tags for each kind, a rule for repeated values, and three risk-mitigation rules for clients. [Kind 30166](./reference/30166.md) and [kind 10166](./reference/10166.md) cover each kind in full.

## What the NIP leaves open

The NIP text does not define:

- an offline state, or how old a `30166` event may be before it no longer describes the relay ([Liveness and freshness](./concepts/liveness.md));
- how to combine reports from several monitors ([Combining reports](./concepts/combining-reports.md));
- a history of checks, or a record of failed checks ([Kind 1066](./extensions/1066.md), a nostr.watch extension);
- one vocabulary for `c` check names, or the order of the `timeout` values ([Ambiguities and observed variation](./implementing/ambiguities.md));
- how a relay URL is normalised beyond a reference to RFC 3986 ([Networks and relay URLs](./reference/networks-urls.md)).

## Source labels

Every tag, rule and behaviour in this suite carries one label.

| Label | Meaning |
|---|---|
| `Specified` | In the [NIP-66 text](https://github.com/nostr-protocol/nips/blob/master/66.md). The page links to the section |
| `Observed 2026-12-20` | Present in live events sampled on 20 December 2026 from `wss://relay.nostr.watch`, `wss://relaypag.es` and `wss://monitorlizard.nostr1.com`, with counts |
| `Extension` | Defined by nostr.watch software. Not part of NIP-66 |

A tag can be `Specified` while a value it carries is `Observed` only. The `c` tag is one example: the NIP lists some check names, and monitors publish others.

The sample is dominated by one implementation. Of 1,060 distinct `30166` addresses (the newest event per author and `d` value), 1,019 carry `["client","@nostrwatch/relaymon"]`. Read an `Observed` count as "what monitors on these three relays publish", not as a census of all monitors.

## Pages

| Section | Pages |
|---|---|
| Concepts | [Monitors, reports and consumers](./concepts/monitors-reports-consumers.md) · [Liveness and freshness](./concepts/liveness.md) · [Combining reports](./concepts/combining-reports.md) · [Trust and failure modes](./concepts/trust.md) |
| Reference | [Kind 30166](./reference/30166.md) · [Kind 10166](./reference/10166.md) · [Tag index](./reference/tags.md) · [Networks and relay URLs](./reference/networks-urls.md) · [Filters](./reference/filters.md) |
| Extensions | [Kind 1066](./extensions/1066.md) · [The `C` change index](./extensions/change-index.md) |
| Implementing | [Monitor requirements](./implementing/monitors.md) · [Client requirements](./implementing/clients.md) · [Ambiguities and observed variation](./implementing/ambiguities.md) |

## Out of scope

This suite covers events on relays. The nostr.watch REST API, the ContextVM server, and running a monitor are in the developer suite: [API endpoints](https://docs.nostr.watch/dev/api/endpoints), [Connect over ContextVM](https://docs.nostr.watch/dev/cvm/connect) and [Run a monitor](https://docs.nostr.watch/dev/run/monitor).
