---
title: Trust and failure modes
description: The ways NIP-66 data goes wrong, from stale announcements to dishonest monitors, and the defences the NIP names for clients.
---

# Trust and failure modes

A NIP-66 report is a signed claim by one key. The signature proves who made the claim, not that it is true. This page lists how reports fail and what a consumer can check.

## What the NIP says

`Specified` From [NIP-66, risk mitigation](https://github.com/nostr-protocol/nips/blob/master/66.md#risk-mitigation):

- Clients MUST NOT require `30166` events to function. Absence of monitoring data MUST NOT prevent relay connections.
- A monitor may publish erroneous `30166` events, either by misconfiguration or malicious intent.
- Clients SHOULD NOT trust a single source. The defences the NIP names are web-of-trust filtering, querying multiple monitors, and discarding filter results if they would remove an unreasonable proportion of relays.

## Failure modes

| Failure | What a consumer sees | Check |
|---|---|---|
| Abandoned monitor | A `10166` event that is months old, and `30166` reports that stop | Compare the newest report's age with `frequency`. `Observed 2026-12-20`: 34 of 48 authors' newest `10166` events were more than 30 days old |
| No announcement | `30166` reports from a key with no `10166` event | No window can be derived. Treat as unknown cadence |
| Relay misreports itself | NIP-11 values in `N`, `s`, `R` that don't match behaviour | `Specified` Monitors MAY publish values that contradict NIP-11 when they find a different policy in practice ([NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events)). Most `R` values observed come from NIP-11 fields, not probes |
| Partial view | A monitor that cannot reach a network, such as Tor, has no reports for its relays | Read the monitor's `n` tags on `10166` |
| Many short-lived keys | Hundreds of authors, each with a few reports | `Observed 2026-12-20`: the `#n: ["tor"]` sample of 1,593 events had 289 authors. Filter by authors you chose |
| Storage relay drops events | Reports missing from one relay but present on another | Query more than one storage relay and deduplicate ([Combining reports](./combining-reports.md#deduplicate-first)) |
| Unbounded content | `content` holds the relay's NIP-11 JSON, written by the relay operator | Parse defensively and cap sizes. Never render it as HTML |

## Choosing monitors

A consumer needs a set of monitor keys before it can read reports with an `authors` filter. Sources for that set:

- `10166` authors on known storage relays, filtered by announcement age;
- the user's follows, or monitors they follow (web of trust);
- a list the user maintains, such as a NIP-51 set.

`Extension` The nostr.watch app lets users choose monitors on the [monitors page](https://nostr.watch/monitors/), and applies the freshness rule only to that set.

## Guarding filters

A client that hides relays because of NIP-66 data can hide too many. A rule that removes most candidate relays is more likely to reflect a broken monitor than a broken network. The NIP's third defence covers this case: discard the filter result and fall back to the unfiltered list.

## Related

- [Client requirements](../implementing/clients.md)
- For definitions in plain language: [Monitors](https://docs.nostr.watch/guide/monitors)
