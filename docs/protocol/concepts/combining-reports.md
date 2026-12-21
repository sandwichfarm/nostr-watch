---
title: Combining reports from several monitors
description: Why one relay has several 30166 reports, how they disagree, and the rules a consumer can use to merge them into one view.
---

# Combining reports from several monitors

Each monitor publishes its own `30166` event for a relay, at its own address. A consumer that reads more than one monitor has several reports per relay and has to decide how to merge them. NIP-66 gives no merge rule.

## Why reports differ

| Source of difference | Example |
|---|---|
| Check time | Reports from monitors with `frequency` `300` and `86400` describe the relay at different moments |
| Vantage point | `rtt-open` from a monitor in Europe and one in North America differ by the network path. The monitor's location is in its `10166` `g` tag, when present |
| Checks run | One monitor's `c` tags include `write` and another's don't, so only one report can carry `rtt-write` |
| Interpretation | `Specified` "Information corresponding to field in a relay's NIP 11 document MAY contradict actual values if monitors find that a different policy is implemented than is advertised" ([NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events)) |
| Error or intent | `Specified` "A monitor may publish erroneous `30166` events, either by misconfiguration or malicious intent" ([NIP-66, risk mitigation](https://github.com/nostr-protocol/nips/blob/master/66.md#risk-mitigation)) |

`Observed 2026-12-20` The [checks tab for relay.damus.io](https://nostr.watch/relays/wss/relay.damus.io/checks/) showed reports from nine monitors, with `rtt-open` from 249 ms to 1,042 ms.

## Merge by field type

`Extension` Fields fall into three groups. The rules below are nostr.watch guidance. The NIP gives none.

| Group | Tags | Rule that keeps meaning |
|---|---|---|
| Measurements | `rtt-open`, `rtt-read`, `rtt-write` | Keep per monitor, or summarise with a median over fresh reports. An average across continents describes no real client |
| Relay claims | `N`, `s`, `p`, `k`, `t`, `W`, `l` with `nip11.version` | These come from the relay's NIP-11 document. Take the newest fresh report, because the claim changes only when the operator changes it |
| Monitor judgements | `T`, `n`, and `R` where the monitor tested the requirement rather than copying NIP-11 | Count agreement. A requirement such as `auth` reported by one monitor of nine is weaker than one reported by all |

## Liveness across monitors

`Extension` nostr.watch counts a relay online when at least one selected monitor has a fresh report ([Liveness and freshness](./liveness.md)). This favours availability: one monitor that reaches the relay outweighs several that don't.

Other rules a consumer can choose:

| Rule | Online when | Trade-off |
|---|---|---|
| Any | One or more fresh reports | One faulty or dishonest monitor can keep a dead relay online |
| Quorum | At least *k* of *n* monitors have fresh reports | Regional outages and monitors that check less often count against a reachable relay |
| Trusted set | Any fresh report from a set the user chose | Depends on the set; see [Trust and failure modes](./trust.md) |

## Deduplicate first

A consumer that queries several storage relays receives the same event more than once, and may receive older versions of an address from a relay that missed an update. Before merging:

1. Drop duplicate event ids.
2. For each address (author and `d` value), keep the event with the highest `created_at`.

`Observed 2026-12-20` Querying kind `10166` on the three sampled relays returned 89 events, 52 distinct, from 48 authors. The 4 extra events were older announcements that some relays still held.

## Related

- Build with this: [Combine several monitors](https://docs.nostr.watch/dev/data/combine-monitors)
- For definitions in plain language: [How relays are checked](https://docs.nostr.watch/guide/how-relays-are-checked)
