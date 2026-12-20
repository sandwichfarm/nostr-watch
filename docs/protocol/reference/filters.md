---
title: Filters
description: NIP-01 filters for monitors, reports and check history, with the number of events each returned on three relays on 20 December 2026.
---

# Filters

A NIP-01 filter matches tags with `#<letter>` keys, and only on the tag's first value (index 1). Relays index single-letter tags only, so `rtt-open`, `frequency`, `timeout` and `client` cannot be filtered on. Every match is an exact string comparison.

`Observed 2026-12-20` Each filter below was sent to `wss://relay.nostr.watch`, `wss://relaypag.es` and `wss://monitorlizard.nostr1.com`. The counts are in that order. "Limit" means the result filled the filter's `limit`, so the true total is higher. "Timeout" means the relay sent no `EOSE` within 30 seconds.

## Monitors

| Purpose | Filter | Source | Events |
|---|---|---|---|
| All announcements | `{"kinds":[10166]}` | `Specified` | 29 · 32 · 28 |
| Monitors that check Tor | `{"kinds":[10166],"#n":["tor"]}` | `Extension` (`n` on `10166`) | timeout · 4 · 1 |
| One monitor | `{"kinds":[10166],"authors":["<pubkey>"]}` | `Specified` | 1 per relay |

## Reports for one relay

| Purpose | Filter | Source | Events |
|---|---|---|---|
| All monitors' reports, URL with trailing slash | `{"kinds":[30166],"#d":["wss://relay.damus.io/"]}` | `Specified` | 20 · 22 · 21 |
| Same URL without the slash | `{"kinds":[30166],"#d":["wss://relay.damus.io"]}` | `Specified` | 1 · 0 · 2,142 |
| Reports from the last 24 hours | `{"kinds":[30166],"#d":["wss://relay.damus.io/"],"since":<now − 86400>}` | `Specified` | 11 · 11 · 9 |

The 2,142 events without the slash on monitorlizard.nostr1.com come from 2,142 different keys, are all between 375 and 640 days old, and use tags outside the NIP such as `online`, `check` and `uptime`. Restricting `authors` to known monitors removes them. See [Ambiguities](../implementing/ambiguities.md#trailing-slash-in-d).

## Reports by property

| Purpose | Filter | Source | Events |
|---|---|---|---|
| Clearnet relays | `{"kinds":[30166],"#n":["clearnet"],"limit":1000}` | `Specified` | limit · limit · limit |
| Supports NIP-42 | `{"kinds":[30166],"#N":["42"],"limit":500}` | `Specified` | limit · limit · limit |
| Does not require auth | `{"kinds":[30166],"#R":["!auth"],"limit":500}` | `Specified` | limit · limit · limit |
| Requires proof of work, any difficulty | `{"kinds":[30166],"#R":["pow"],"limit":500}` | `Specified` | timeout · limit · 249 |
| Requires proof of work 20 | `{"kinds":[30166],"#R":["pow 20"],"limit":500}` | `Observed 2026-12-20`: the difficulty is in index 2, which is not indexed | 0 · 0 · 0 |
| Relay type | `{"kinds":[30166],"#T":["PublicOutbox"],"limit":500}` | `Specified` | 0 · 24 · 212 |
| Software, by NIP-11 value | `{"kinds":[30166],"#s":["git+https://github.com/hoytech/strfry.git"],"limit":500}` | `Extension` | limit · limit · limit |
| Software, by short name | `{"kinds":[30166],"#s":["strfry"],"limit":500}` | `Extension` | 19 · 19 · 19 |
| Geohash prefix | `{"kinds":[30166],"#g":["u2"],"limit":500}` | `Specified` | timeout · limit · limit |
| Label value | `{"kinds":[30166],"#l":["US"],"limit":500}` | `Extension` | limit · limit · limit |
| Label namespace present | `{"kinds":[30166],"#L":["nip11.version"],"limit":500}` | `Extension` | limit · limit · limit |

`#l` matches the value only. `["l","US","countryCode"]` and a hypothetical `["l","US","ISO-639-1"]` both match `#l: ["US"]`. To restrict by namespace, check index 2 after the events arrive.

`#g` matches whole tag values, not prefixes. `#g: ["u2"]` works against relaymon reports because they carry every prefix of the geohash as its own `g` tag.

## Check history

`Extension` These filters read kind `1066`, which only relaymon publishes. [Kind 1066](../extensions/1066.md) defines the tags.

| Purpose | Filter | Events |
|---|---|---|
| History for one relay | `{"kinds":[1066],"#r":["wss://relay.damus.io/"],"limit":500}` | timeout · limit · 0 |
| Transitions to down | `{"kinds":[1066],"#O":["down"],"limit":500}` | timeout · limit · 0 |
| Daily period markers | `{"kinds":[1066],"#T":["1d"],"limit":500}` | timeout · limit · 0 |
| NIP-11 version changes | `{"kinds":[1066],"#C":["version"],"limit":500}` | 0 · 0 · 0 |

monitorlizard.nostr1.com holds no kind `1066` events. The `#C` filter returned nothing because the change index is not yet published: see [The `C` change index](../extensions/change-index.md).

## Running a filter

Node 22 has a global `WebSocket`. This script sends one filter and prints the count and how the relay ended the query.

```js
const [url, json] = process.argv.slice(2)
const ws = new WebSocket(url)
let n = 0
const timer = setTimeout(() => { console.log(n, 'timeout'); ws.close() }, 30000)
ws.onopen = () => ws.send(JSON.stringify(['REQ', 'f', JSON.parse(json)]))
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data)
  if (msg[0] === 'EVENT') n++
  if (msg[0] === 'EOSE' || msg[0] === 'CLOSED') { clearTimeout(timer); console.log(n, msg[0]); ws.close() }
}
```

```sh
node filter.mjs wss://relaypag.es '{"kinds":[30166],"#d":["wss://relay.damus.io/"]}'
```
