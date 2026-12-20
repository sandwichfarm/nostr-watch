---
title: Monitor requirements
description: What NIP-66 requires of a monitor, what it recommends, and the choices that make a monitor's reports readable by current clients.
---

# Monitor requirements

This page lists what a monitor publishes. The first table restates the NIP. The second lists choices the NIP leaves open, with the form current readers expect.

## From the NIP

| Requirement | Source |
|---|---|
| A `30166` event MUST have a `d` tag set to the relay's normalised URL. A relay not reachable by URL MAY use a hex pubkey | `Specified` [NIP-66, relay discovery events](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events) |
| `content` MAY hold the relay's NIP-11 document as a JSON string | `Specified` [NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events) |
| `n` SHOULD be one of `clearnet`, `tor`, `i2p`, `loki` | `Specified` [NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events) |
| NIP-11-derived values MAY contradict the relay's document when the monitor finds a different policy in practice | `Specified` [NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events) |
| False `R` values use a `!` prefix, such as `!auth`. False `k` values use `!` too | `Specified` [NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events) |
| Tags with several values are repeated, one value per tag | `Specified` [NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events) |
| A `10166` announcement is optional, for monitors that publish at a regular and predictable frequency | `Specified` [NIP-66, relay monitor announcements](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-monitor-announcements) |
| A monitor SHOULD publish a kind `0` profile and a kind `10002` relay list | `Specified` [NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-monitor-announcements) |

## Choices the NIP leaves open

Each row gives the form that most current monitors publish and current readers handle. [Ambiguities](./ambiguities.md) has the evidence.

| Choice | Recommended form | Source | Why |
|---|---|---|---|
| Publish `10166` | Yes, with `frequency` | `Observed 2026-12-20` | Without `frequency`, consumers cannot tell a stale report from a slow monitor ([Liveness](../concepts/liveness.md)) |
| `frequency` | The interval at which each relay is re-checked, in seconds | `Observed 2026-12-20` | Consumers derive the freshness window from it |
| Keep `10166` accurate | Republish when `frequency`, checks or networks change | `Observed 2026-12-20` | Consumers read cadence and coverage from it. 34 of 48 announcements were more than 30 days old, so consumers judge activity by `30166` age instead |
| `d` form | Lowercase scheme and host, default port removed, `/` for an empty path | `Observed 2026-12-20` | `#d` is an exact match, and most reports use this form |
| `timeout` order | `["timeout", <check>, <ms>]` matches the NIP's example and most monitors; `["timeout", <ms>, <check>]` matches the NIP's text | `Observed 2026-12-20` | Readers disagree. See [`timeout` order](./ambiguities.md#timeout-order) |
| `c` names | Use the NIP's names: `open`, `read`, `write`, `auth`, `nip11`, `dns`, `geo`, plus `ws` and `ssl` from its example | `Specified` | `info` and `nip11` both appear for the same check |
| `R` with a value | Keep the keyword in index 1. Put a parameter such as a difficulty in index 2 | `Extension` | `#R` filters match index 1 only |
| `s` | If published, the raw NIP-11 `software` value | `Extension` | Matches what relaymon publishes, so one `#s` query works across monitors ([Ambiguities](./ambiguities.md#s-holds-the-raw-nip-11-value)) |
| Failed checks | Publish no `30166` for a failed check. The previous report ages out | `Extension` | A `30166` has no field that marks failure |
| History | If needed, a separate regular kind such as [`1066`](../extensions/1066.md) | `Extension` | `30166` is addressable and keeps no history |
| Software tag | `["client", <name>]` | `Extension` | Lets consumers tell implementations apart when a tag's meaning varies |

## Storage relays

The NIP does not name storage relays. Publish to the relays in the monitor's `10002` list, and to relays that consumers already query for NIP-66 data, such as `wss://relay.nostr.watch`, `wss://relaypag.es` and `wss://monitorlizard.nostr1.com`.

## Related

- Build with this: [Run a monitor](https://docs.nostr.watch/dev/run/monitor), [Monitor Tor, I2P and FIPS](https://docs.nostr.watch/dev/run/networks)
- [Kind 30166](../reference/30166.md), [Kind 10166](../reference/10166.md)
