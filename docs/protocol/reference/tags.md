---
title: Tag index
description: Every tag seen on kinds 30166, 10166 and 1066, with its source label and how many sampled events carried it on 20 December 2026.
---

# Tag index

One row per tag and kind. The definitions are on [Kind 30166](./30166.md), [Kind 10166](./10166.md) and [Kind 1066](../extensions/1066.md). This page holds the counts.

## The sample

`Observed 2026-12-20` Taken on 20 December 2026 from `wss://relay.nostr.watch`, `wss://relaypag.es` and `wss://monitorlizard.nostr1.com`, with duplicate event ids removed. The counts on this page come from the first run. A second run minutes later kept only the newest event per address: 1,060 `30166` addresses from 14 authors, 1,019 of them from relaymon. Other pages cite that run for address counts.

| Kind | Query per relay | Events | Authors |
|---|---|---|---|
| `30166` | newest 500 | 1,089 | 13 |
| `10166` | all | 52 (48 after keeping the newest per author) | 48 |
| `1066` | newest 500 | 1,000 (monitorlizard returned none) | 1 |

Counts are events that carry the tag at least once. The 1,089 `30166` events include some superseded versions of the same address. 1,049 of them carry `["client","@nostrwatch/relaymon"]`, so the counts mostly describe one implementation.

## Kind 30166

| Tag | Source | Events with tag |
|---|---|---|
| `d` | `Specified` | 1,089 |
| `rtt-open` | `Specified` | 1,089 |
| `n` | `Specified` | 1,080 |
| `l` | `Extension` (namespaces below; `ISO-639-1` is in the NIP's example) | 1,080 |
| `L` | `Extension` | 1,076 |
| `client` | `Extension` | 1,049 |
| `N` | `Specified` | 1,031 |
| `R` | `Specified` | 1,004 |
| `s` | `Extension` | 977 |
| `g` | `Specified` | 946 |
| `rtt-read` | `Specified` | 871 |
| `p` | `Extension` | 690 |
| `T` | `Specified` | 10 |
| `other` | `Observed 2026-12-20` | 9 |
| `t` | `Specified` | 7 |
| `W` | `Extension` | 6 |
| `k` | `Specified` | 4 |
| `rtt-write` | `Specified` | 3 |
| `r` | `Observed 2026-12-20` | 1 |

### Values of `R`

| Value | Source | Events |
|---|---|---|
| `!pow` | `Specified` | 992 |
| `!payment` | `Specified` | 968 |
| `!auth` | `Specified` | 948 |
| `auth` | `Specified` | 54 |
| `payment` | `Specified` | 36 |
| `writes` | `Specified` | 6 |
| `!writes` | `Specified` | 2 |
| `pow` with a difficulty, `["R","pow","16"]` | `Extension` | 5 (16 three times, 20 once, 10 once) |
| `ssl` | `Observed 2026-12-20` | 1 |

### Values of `T`

`Observed 2026-12-20` `PublicOutbox` 9, `Community` 7, `Public` 1.

### Values of `N` that are not numbers

`Observed 2026-12-20` `9a`, `NOC-02`, `BUD-00`, `BUD-01`, `BUD-02`, and one `naddr1…` string. Monitors copy NIP-11 `supported_nips` entries as they are.

### Label namespaces

`l` tags per namespace. One event can carry several values in one namespace.

| Namespace | Source | `l` tags | Content |
|---|---|---|---|
| `countryCode` | `Extension` | 2,754 | ISO 3166-1 alpha-2, alpha-3 and numeric codes |
| `dns.ipv4` | `Extension` | 1,247 | IPv4 addresses the relay host resolved to |
| `nip66.draft` | `Extension` | 1,050 | Always `draft7`. No `L` tag declares this namespace |
| `nip11.version` | `Extension` | 963 | The NIP-11 `version` value |
| `host.isp` | `Extension` | 912 | Hosting provider name |
| `countryName` | `Extension` | 908 | Country name |
| `host.as` | `Extension` | 906 | Autonomous system number and name |
| `host.asn` | `Extension` | 906 | Autonomous system handle |
| `ISO-639-1` | `Specified` in the NIP's example | 37 | Language codes from NIP-11 `language_tags` |

`Extension` `Kind30166.ts` also defines `dns.ipv6`. It did not appear in the sample.

### Values of `s`

`Observed 2026-12-20` The five most common values, as events:

| Value | Events |
|---|---|
| `git+https://github.com/hoytech/strfry.git` | 261 |
| `https://git.sr.ht/~gheartsfield/nostr-rs-relay` | 164 |
| `https://github.com/barrydeen/haven` | 117 |
| `https://github.com/fiatjaf/pyramid` | 35 |
| `https://pkg.go.dev/fiatjaf.com/nostr/khatru` | 24 |

Bare names also occur: `newlay` 9, `NFDB` 5, `chorus` 4. The same software can appear under more than one value: `git+https://github.com/cameri/nostream.git` 17 and `git+https://github.com/Cameri/nostream.git` 7.

## Kind 10166

Counts over the 52 distinct events.

| Tag | Source | Events with tag |
|---|---|---|
| `frequency` | `Specified` | 52 |
| `c` | `Specified` | 52 |
| `timeout` | `Specified` | 49 |
| `n` | `Extension` | 35 |
| `client` | `Observed 2026-12-20` | 22 |
| `g` | `Specified` | 21 |
| `k` | `Extension` | 18 |
| `L` | `Extension` | 11 |
| `l` | `Extension` | 11 |
| `o` | `Observed 2026-12-20` | 10 |
| `G` | `Observed 2026-12-20` | 10 |
| `url` | `Observed 2026-12-20` | 6 |
| `bot` | `Observed 2026-12-20` | 1 |

Values over the newest event per author (48):

| Tag | Values (authors) |
|---|---|
| `c` | `open` 47, `read` 44, `nip11` 20, `info` 17, `dns` 14, `geo` 11, `write` 7, `ssl` 5, `ws` 1, `http` 1 |
| `n` | `clearnet` 33, `tor` 4, `i2p` 4, `fips` 1 |
| `frequency` | `3600` 14, `14400` 8, `600` 7, `300` 5, `21600` 5, `86400` 4, `900` 2, `10` 1, `120` 1, `7200` 1 |
| `k` | `30166` 13, `1066` 7, `30066` 7 (over 52 events) |
| `timeout` order | check name first 30, value first 15, no `timeout` 3 |

## Kind 1066

`Extension` Counts over 1,000 events, all from one author with `["client","@nostrwatch/relaymon"]`.

| Tag | Source | Events with tag | Values |
|---|---|---|---|
| `r` | `Extension` | 1,000 | 501 distinct relay URLs |
| `client` | `Extension` | 1,000 | `@nostrwatch/relaymon` |
| `T` | `Extension` | 976 | `1h` 976, `7d` 31, `1d` 22 |
| `rtt-open` | `Extension` | 970 | milliseconds |
| `retry` | `Extension` | 30 | retry count |
| `O` | `Extension` | 15 | `down` 10, `up` 5 |
| `+key`, `-key`, `key` | `Extension` | 39 | diffs of `geo.*`, `dns.*`, `stats.*` and NIP-11 fields |
| `C` | `Extension` | 0 | see [The `C` change index](../extensions/change-index.md) |

## How the counts were made

The script opens a WebSocket to each relay, sends one `REQ` per kind, collects events until `EOSE`, and merges by event id. Every relay sent `EOSE` for these queries.

```js
const q = (url, filter) => new Promise((resolve) => {
  const events = []
  const ws = new WebSocket(url)
  ws.onopen = () => ws.send(JSON.stringify(['REQ', 'sample', filter]))
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data)
    if (msg[0] === 'EVENT') events.push(msg[2])
    if (msg[0] === 'EOSE' || msg[0] === 'CLOSED') { ws.close(); resolve(events) }
  }
  ws.onerror = () => resolve(events)
})
const relays = ['wss://relay.nostr.watch', 'wss://relaypag.es', 'wss://monitorlizard.nostr1.com']
const byId = new Map()
for (const url of relays) for (const e of await q(url, { kinds: [30166], limit: 500 })) byId.set(e.id, e)
const counts = {}
for (const e of byId.values()) for (const name of new Set(e.tags.map((t) => t[0]))) counts[name] = (counts[name] ?? 0) + 1
console.log(byId.size, counts)
```

Node 22 has a global `WebSocket`. Save the script as `count.mjs` and run `node count.mjs`. Counts change as monitors publish.

## Related

- For definitions in plain language: [Public, paid and private relays](https://docs.nostr.watch/guide/paid-private-relays)
- Build with this: [Suggest relays in your app](https://docs.nostr.watch/dev/data/suggest-relays)
