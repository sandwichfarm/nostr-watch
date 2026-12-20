---
title: Client requirements
description: What NIP-66 requires of a client that reads monitor data, and the parsing rules that handle the variation in live events.
---

# Client requirements

A client here is any consumer of `30166` and `10166` events. The first table restates the NIP. The second lists parsing rules that follow from live data.

## From the NIP

| Requirement | Source |
|---|---|
| Clients MUST NOT require `30166` events to function | `Specified` [NIP-66, risk mitigation](https://github.com/nostr-protocol/nips/blob/master/66.md#risk-mitigation) |
| Absence of monitoring data MUST NOT prevent relay connections | `Specified` [NIP-66, risk mitigation](https://github.com/nostr-protocol/nips/blob/master/66.md#risk-mitigation) |
| A monitor may publish erroneous `30166` events, by misconfiguration or malicious intent | `Specified` [NIP-66, risk mitigation](https://github.com/nostr-protocol/nips/blob/master/66.md#risk-mitigation) |
| Clients SHOULD NOT trust a single source. Defences: web-of-trust filtering, querying multiple monitors, and discarding filter results that would remove an unreasonable proportion of relays | `Specified` [NIP-66, risk mitigation](https://github.com/nostr-protocol/nips/blob/master/66.md#risk-mitigation) |
| `n` values other than the four listed are permitted ("SHOULD be one of") | `Specified` [NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events) |

## Parsing rules

Each rule handles a variation found in live events. The evidence is on [Ambiguities](./ambiguities.md).

| Rule | Source |
|---|---|
| Read `d` as the relay identity. Do not expect an `r` tag on `30166` | `Observed 2026-12-20`: 1 of 1,089 events had one |
| Normalise `d` before comparing, and query `#d` with both the slash and no-slash forms when the URL has an empty path | `Observed 2026-12-20` |
| Accept both `timeout` orders: whichever of index 1 and index 2 is all digits is the value | `Observed 2026-12-20`: 30 monitors put the check first, 15 the value |
| Treat `info` and `nip11` as the same check. Read `ws` as the WebSocket checks: the NIP's example pairs `["c","ws"]` with timeouts for `open`, `read` and `write` | `Observed 2026-12-20` |
| Read `R` index 1 as the keyword and index 2, if present, as its parameter | `Extension`: `["R","pow","16"]` |
| Treat `N` values as strings. Some are not numbers | `Observed 2026-12-20`: `9a`, `BUD-01`, `NOC-02` |
| Accept unknown `n` values, including `fips` | `Extension` |
| Check the `l` namespace in index 2. `#l` filters ignore it | `Observed 2026-12-20`: nine namespaces in use |
| Parse `content` as untrusted JSON written by the relay operator. It may be empty | `Specified` `content` MAY include the NIP-11 document ([NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events)) |
| Keep the newest event per address after querying several relays | `Observed 2026-12-20`: 89 `10166` events, 52 distinct, 48 authors |
| Judge age against the author's `frequency`; ignore authors without one, or apply a fixed window | `Specified` (`frequency`), with the rule left to the client ([Liveness](../concepts/liveness.md)) |
| Restrict `30166` queries to chosen `authors` | `Observed 2026-12-20`: 2,142 old single-use keys report `wss://relay.damus.io` on one storage relay |
| Ignore unknown tags | `Observed 2026-12-20`: `other`, `online`, `check`, `uptime`, `W`, `p` |

## Reading with applesauce

`Observed 2026-12-20` In TypeScript, `applesauce-common` 7.1.3 has casts `RelayDiscovery` (kind `30166`) and `RelayMonitor` (kind `10166`), with getters such as `url`, `rttOpen`, `networkType`, `supportedNIPs`, `requirements`, `frequency`, `checks` and `timeouts`. Two of them need the rules above:

| Getter | Behaviour in 7.1.3 | Workaround |
|---|---|---|
| `RelayMonitor.timeouts` | `Observed 2026-12-20` Parses index 1 as the value. For `["timeout","open","30000"]` it returns `{ timeout: NaN, test: "30000" }` | Read the tags yourself and accept both orders |
| `RelayDiscovery.requirements` | `Observed 2026-12-20` Returns index 1 only: `["R","pow","16"]` becomes `"pow"` | Read index 2 from the tag for the difficulty |

## Related

- Build with this: [Read monitor reports](https://docs.nostr.watch/dev/data/read-reports), [Combine several monitors](https://docs.nostr.watch/dev/data/combine-monitors)
- [Trust and failure modes](../concepts/trust.md)
