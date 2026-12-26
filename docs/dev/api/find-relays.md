---
title: Find relays for your app
description: Use the nostr.watch REST API to list online relays, filter by NIP, network, country and location, and compare candidates side by side.
---

# Find relays for your app

```js
// api-find.mjs
const API = 'https://api.nostr.watch/v2'
const post = (path, body) =>
  fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${path}`))))

// Online clearnet relays, then the ones that support NIP-50 search.
const online = await post('/relays/online', { network: 'clearnet' })
const search = await post('/relays/search', { network: 'clearnet', nips: [50] })
const live = new Set(online.relays)
const both = search.relays.filter((url) => live.has(url))
console.log(online.relays.length, 'online,', search.relays.length, 'with NIP-50,', both.length, 'both')

// Details for the first three, side by side.
const { relays } = await post('/relays/compare', { relayUrls: both.slice(0, 3) })
for (const r of relays) console.log(r.relayUrl, 'open', r.rtt?.open?.value, 'ms, seen by', r.observationCount, 'reports')
```

```text
1817 online, 262 with NIP-50, 259 both
wss://relay.mleku.dev open 882 ms, seen by 11 reports
wss://vouchindex.dev open 788 ms, seen by 10 reports
wss://nostr.kalevios.com/relay open 963 ms, seen by 8 reports
```

Plain `fetch`, no packages. Tested with Node 26.14 on 20 December 2026.

## Online relays

```bash
curl -s -X POST 'https://api.nostr.watch/v2/relays/online' \
  -H 'content-type: application/json' -d '{"network":"tor"}'
```

Returns `{ "relays": [urls], "total", "limit", "offset" }`. Body fields, all optional:

| Field | Type | Default |
|---|---|---|
| `network` | any network name: `clearnet`, `tor`, `i2p`, `fips`, ... | all networks |
| `labels` | `[{ "namespace", "value" }]` | none |
| `onlineWindowSeconds` | number, at least 60 | the longest monitor `frequency` the server knows |

`/relays/offline` and `/relays/dead` take the same filters, plus `offlineThresholdSeconds` and `deadThresholdSeconds`. `/relays/dead` returned an empty list on 20 December 2026, with and without filters.

## Search by NIP, software or label

```bash
curl -s -X POST 'https://api.nostr.watch/v2/relays/search' \
  -H 'content-type: application/json' -d '{"network":"clearnet","nips":[50]}'
```

Body fields: `network`, `nips` (numbers), `software` (`{ "family", "version" }`), `labels`, `maxLatency` and `minSupport`. `/relays/search` returns URLs. `/relays/search/detailed` and `/full` return state objects, 100 per page by default, with `limit` and `offset` in the body.

**Software family is the raw NIP-11 value.** `GET /relays/by/software?family=strfry` returned no relays; `family=git+https://github.com/hoytech/strfry.git` (URL-encoded) returned a list. `GET /relays/by/software` with no `family` groups every relay by that raw value, so call it first to see the keys.

**`/relays/by/nip` filters on agreement.** It keeps a NIP only when the average `support` across relays reaches `minSupport`, default 0.5. For NIP-50 the average was 0.13, so `?nip=50` returned `{"groups":[]}`, and `?nip=50&minSupport=0` returned 274 relays. Prefer `POST /relays/search` with `nips`.

## By country or label

```bash
curl -s 'https://api.nostr.watch/v2/relays/by/label?namespace=countryCode&value=DE'
curl -s 'https://api.nostr.watch/v2/relays/by/country?countryCode=DE'
```

Labels come from the monitors' `l` tags. `GET /relays/labels/list` lists the namespaces and values; namespaces seen include `countryCode`, `countryName`, `ISO-639-1` and `dns.ipv4`. `countryCode` takes two capital letters.

## Near a place

```bash
curl -s 'https://api.nostr.watch/v2/relays/nearby?lat=52.52&lon=13.405&radius=50'
```

```json
{"relays":[{"relayUrl":"ws://wot.relayted.de","distance":0.0014178559462252583}, ...]}
```

`radius` is in kilometres, default 100. `distance` is in kilometres too. `GET /relays/bbox` takes `sw.lat`, `sw.lon`, `ne.lat` and `ne.lon` instead.

## Compare

`POST /relays/compare` with `{ "relayUrls": [...] }`, 1 to 10 URLs, returns full state objects for each: `relayUrl`, `network`, `software`, `rtt`, `nips`, `nip11`, `requirements`, `geo`, `labels`, `contributingAuthors`, `observationCount`, `lastSeenAt` and `lastOpenAt`. It costs more of your rate limit than other calls; see [Errors, limits and payments](./errors.md).

## Remember

- No trailing slash on bare-host URLs: `wss://nos.lol`, not `wss://nos.lol/`.
- Latency is combined across monitors in different places. It tells you which relays are slow everywhere, not which is fastest for your user.
- All endpoints: [Endpoints](./endpoints.md).
- Doing it from raw events instead: [Suggest relays in your app](../data/suggest-relays.md).
