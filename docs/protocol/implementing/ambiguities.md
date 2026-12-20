---
title: Ambiguities and observed variation
description: Where the NIP-66 text is unclear or contradicts itself, and where live events differ from it, with counts and a reading rule for each case.
---

# Ambiguities and observed variation

Each section states what the NIP says, what monitors publish, and a reading rule. Counts come from the sample described on the [tag index](../reference/tags.md#the-sample), taken on 20 December 2026.

## `timeout` order

`Specified` The NIP's text: "Index `1` is the monitor's timeout in milliseconds. Index `2` describes what test the timeout is used for" ([NIP-66, relay monitor announcements](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-monitor-announcements)). The NIP's example does the reverse: `["timeout","open","5000"]`.

`Observed 2026-12-20` Over the newest `10166` per author (48):

| Order | Monitors | Publishing software |
|---|---|---|
| Check first, `["timeout","open","30000"]` | 30 | 14 with `["client","@nostrwatch/relaymon"]`, 16 with no `client` tag |
| Value first, `["timeout","5000","open"]` | 15 | 7 with `["client","napps/relays"]`, 8 with no `client` tag |
| No `timeout` tag | 3 | |

`Observed 2026-12-20` `applesauce-common` 7.1.3, tested that day, follows the text. `getMonitorTimeouts` and `RelayMonitor.timeouts` parse index 1 as the value, so a check-first tag gives a wrong result:

```js
getMonitorTimeouts({ kind: 10166, tags: [['timeout', 'open', '30000']] })
// [ { timeout: NaN, test: '30000' } ]
getMonitorTimeouts({ kind: 10166, tags: [['timeout', '12000', 'open']] })
// [ { timeout: 12000, test: 'open' } ]
```

`NaN` serialises as `null` in JSON.

`Extension` **Reading rule.** Whichever of index 1 and index 2 is all digits is the value. The other, if present, is the check. With no check name, the value applies to every check.

```js
const timeouts = (event) => event.tags
  .filter((t) => t[0] === 'timeout')
  .map(([, a, b]) => {
    if (/^\d+$/.test(a ?? '')) return { test: b ?? null, ms: Number(a) }
    if (/^\d+$/.test(b ?? '')) return { test: a, ms: Number(b) }
    return null
  })
  .filter(Boolean)

timeouts({ tags: [['timeout', 'open', '30000'], ['timeout', '12000', 'read'], ['timeout', '5000']] })
// [ { test: 'open', ms: 30000 }, { test: 'read', ms: 12000 }, { test: null, ms: 5000 } ]
```

## Trailing slash in `d`

`Specified` `d` "MUST be set to the relay's normalized URL", linking RFC 3986 section 6 ([NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events)). The NIP's example is `wss://some.relay/`. RFC 3986 section 6.2.3 says "a URI that uses the generic syntax for authority with an empty path should be normalized to a path of \"/\"". The slash form is the normalised one, and a `d` without it does not follow the NIP.

`Observed 2026-12-20`

- In the newest 500 `30166` per storage relay, 956 of 956 host-only `d` values end in `/`.
- In the Tor sample, 357 of 1,564 host-only values have no slash, mostly from authors without a `client` tag.
- `{"kinds":[30166],"#d":["wss://relay.damus.io/"]}` returned 20, 22 and 21 events from the three storage relays. Without the slash it returned 1, 0 and 2,142. The 2,142 come from 2,142 different keys, are 375 to 640 days old, and carry tags outside the NIP (`online`, `check`, `uptime`).

`Extension` **Reading rule.** Normalise every `d` before comparing. Query `#d` with the `/` form, and add the no-slash form when completeness matters. Restrict `authors` to monitors you chose.

## `s` holds the raw NIP-11 value

`s` is not in the NIP.

`Extension` relaymon copies NIP-11 `software` into `s` unchanged (`internal/publisher/src/kinds/Kind30166.ts`). Most relays set `software` to a repository URL.

`Observed 2026-12-20`

- `git+https://github.com/hoytech/strfry.git` appears in 261 of 1,089 events. `#s: ["strfry"]` returns 19 events on each storage relay, while the URL form filled a 500-event limit on each.
- The same project appears under several values, such as `git+https://github.com/cameri/nostream.git` (17) and `git+https://github.com/Cameri/nostream.git` (7).
- Some values are bare names: `newlay`, `NFDB`, `chorus`.

`Extension` **Reading rule.** Query `#s` with the exact NIP-11 value. To group by project, map values client-side: lowercase, strip `git+` and `.git`, and compare repository paths.

## `c` vocabulary

`Specified` The NIP's text lists `open`, `read`, `write`, `auth`, `nip11`, `dns` and `geo` as examples. Its example event uses `ws`, `nip11`, `ssl`, `dns` and `geo`, with timeouts for `open`, `read`, `write` and `nip11` ([NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-monitor-announcements)).

`Observed 2026-12-20` Monitors (newest per author, 48): `open` 47, `read` 44, `nip11` 20, `info` 17, `dns` 14, `geo` 11, `write` 7, `ssl` 5, `ws` 1, `http` 1. relaymon publishes `info` for the NIP-11 fetch.

| Meaning | Names in use |
|---|---|
| NIP-11 document fetch | `nip11`, `info` |
| WebSocket checks | `open`, `read`, `write`, or `ws` alone |
| TLS certificate | `ssl` |
| Not documented | `http` |

`Extension` **Reading rule.** Map `info` to `nip11`. Read `ws` as `open`, `read` and `write` together. Keep unknown names.

## `l` namespaces

`l` and `L` are NIP-32 labels. NIP-66 uses one only in its example: `["l","en","ISO-639-1"]`, with no `L` tag.

`Extension` relaymon publishes nine namespaces on `30166`: `nip11.version`, `dns.ipv4`, `host.isp`, `host.as`, `host.asn`, `countryCode`, `countryName`, `ISO-639-1` and `nip66.draft`. `dns.ipv6` is defined in the source and did not appear. Counts are on the [tag index](../reference/tags.md#label-namespaces).

Variations:

- `["l","draft7","nip66.draft"]` appears in 1,050 events with no `L` tag for its namespace.
- `countryCode` holds three code forms for one country: `US`, `USA` and `840`.
- On `10166`, relaymon uses `ISO-3166-1` and `countryName`, not `countryCode`.

`Extension` **Reading rule.** Read the namespace from index 2 of each `l` tag. Do not require a matching `L`.

## `R` with a difficulty

`Specified` `R` holds "keys corresponding to requirements per NIP 11's `limitations` array, including `auth`, `writes`, `pow`, and `payment`", with `!` for false ([NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events)). The NIP gives no place for a value.

`Extension` relaymon writes the NIP-11 `min_pow_difficulty` as a third element: `["R","pow","16"]`.

`Observed 2026-12-20` 5 of 1,089 events: difficulty 16 three times, 20 once, 10 once. `#R: ["pow"]` matches them. `#R: ["pow 20"]` returned 0 events on all three storage relays. applesauce-common 7.1.3's `requirements` returns `"pow"` and drops the difficulty.

`Observed 2026-12-20` `ssl` (1 event) is outside the NIP's list. It, `writes` (6) and `!writes` (2) come only from monitors without a `client` tag. relaymon's generator never emits `writes`. It can emit `ssl` and `!ssl` from its TLS check, but none of its sampled events carry either.

`Extension` **Reading rule.** Index 1 is the keyword. Index 2, when present, is its parameter.

## `T` has two meanings

`Specified` On `30166`, `T` is the relay type in PascalCase, such as `PublicOutbox`.

`Extension` On `1066`, `T` is a period marker, such as `1h` or `7d` ([Kind 1066](../extensions/1066.md)).

`Extension` **Reading rule.** Interpret `T` by kind.

## `k` has two meanings

`Specified` On `30166`, `k` is a kind the relay accepts, or with `!` one it does not.

`Extension` On `10166`, relaymon uses `k` for the kinds the monitor publishes: `30166`, `1066`. `Observed 2026-12-20`: 18 of 52 announcements carry `k`, 7 of them also list `30066`, which NIP-66 does not define.

`Extension` **Reading rule.** Interpret `k` by kind.

## `N` values that are not numbers

`Specified` `N` holds "NIPs supported by the relay". The NIP gives no format.

`Observed 2026-12-20` Values `9a`, `NOC-02`, `BUD-00`, `BUD-01`, `BUD-02` and one `naddr1…` string appear, copied from NIP-11 `supported_nips`.

`Extension` **Reading rule.** Treat `N` as a string. Parse integers only when needed.

## Repeated `g` tags

`Specified` `g` is a NIP-52 geohash, and repeated tags are allowed.

`Observed 2026-12-20` relaymon reports carry every prefix of the geohash, from 9 characters to 1. When the relay host resolves to more than one address, the prefixes repeat once per address: one relay.damus.io report has 18 `g` tags for 9 distinct values.

`Extension` **Reading rule.** Deduplicate `g` values. Use the longest for location.

## Replaceable events differ between relays

`Observed 2026-12-20` The three storage relays returned 89 `10166` events: 52 distinct, from 48 authors. The 4 extra events were older announcements that some relays still held.

`Extension` **Reading rule.** Keep the newest event per address.

## Storage relays differ in freshness

`Observed 2026-12-20` At about 21:30 UTC, the newest `30166` on `wss://relay.nostr.watch` was 2,636 seconds old. On `wss://relaypag.es` and `wss://monitorlizard.nostr1.com` it was dated 1 to 2 seconds in the future, which is clock skew between monitor and reader. relay.nostr.watch also timed out on several tag filters that the other two answered ([Filters](../reference/filters.md)).

`Extension` **Reading rule.** Query more than one storage relay. Allow a few seconds of future `created_at`.

## Announcements that stop updating

`Observed 2026-12-20` 34 of 48 authors' newest `10166` events were more than 30 days old. The oldest was 1,005 days old. The NIP does not say how long an announcement stays valid.

`Extension` **Reading rule.** Judge a monitor by the age of its latest `30166`, not its `10166`.

## The NIP's `10166` example is not valid JSON

`Specified` The example is missing a comma after `["c","geo"]` ([NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-monitor-announcements)). A parser that loads the example verbatim fails.

## Related

- [Client requirements](./clients.md)
- [Monitor requirements](./monitors.md)
