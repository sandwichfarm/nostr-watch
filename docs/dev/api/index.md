---
title: REST API
description: Query combined relay state from nostr.watch over HTTPS, with no keys and no Nostr, and know how its answers differ from raw NIP-66.
---

# REST API

```bash
curl -s 'https://api.nostr.watch/v2/relays/state?relayUrl=wss://nos.lol'
```

```json
{"relay":{"relayUrl":"wss://nos.lol","updated_at":1797799918675,"observationCount":12,"lastSeenAt":1797796313,"lastOpenAt":1797796313,"network":{"value":"clearnet","support":1,"sampleSize":12,"lastUpdated":1797799918675},"software":{"family":{"value":"git+https://github.com/hoytech/strfry.git", ...
```

Base URL `https://api.nostr.watch/v2`. No key, no account. JSON in, JSON out, and CORS is open (`access-control-allow-origin: *`), so you can call it from a browser.

The server, rstate, reads NIP-66 reports from many monitors and combines them into one state per relay. You get the combined answer, not the reports.

## Reading a relay state

Each field is a combined value with its evidence:

| Field | Means |
|---|---|
| `value` | The combined value: the network, the software, a latency in ms |
| `support` | Share of monitors that agree, from 0 to 1 |
| `sampleSize` | How many reports it was combined from |
| `mad` | On latencies: the median absolute deviation, in ms |
| `lastUpdated`, `updated_at` | When rstate last recomputed it, in **milliseconds** since the epoch |
| `lastSeenAt`, `lastOpenAt` | When a monitor last reported the relay, and last opened a connection to it, in **seconds** |

Note the two time units. `updated_at` is rstate's bookkeeping in milliseconds; `lastSeenAt` and `lastOpenAt` come from Nostr events, in seconds.

## Relay URLs have no trailing slash here

`relayUrl=wss://nos.lol` works; `relayUrl=wss://nos.lol/` returned `404 RELAY_NOT_FOUND` on 20 December 2026. That's the opposite of recent NIP-66 `d` tags from nostr.watch monitors, which end in `/`. Strip the slash from bare hosts before you call the API, and URL-encode anything with a path or query.

## How the API judges liveness

The API applies its own rules on the server:

- **Online:** a monitor opened a connection within the window, which defaults to the longest `frequency` of any monitor it knows. Pass `onlineWindowSeconds` (at least 60) to `POST /relays/online` to change it.
- **Offline:** no open within that window, but seen within the dead threshold.
- **Dead:** not seen for 7 days by default (`deadThresholdSeconds`, at least 3600).

That's coarser than the per-monitor rule nostr.watch applies to raw events, and the dead threshold differs from the app's 30 days. If you need the per-monitor rule, read events instead: [Check that a report is fresh](../data/freshness.md).

## Pages

- [Find relays for your app](./find-relays.md): the calls you'll use most, with live output.
- [Endpoints](./endpoints.md): every working endpoint, generated from the OpenAPI file.
- [Errors, limits and payments](./errors.md): status codes, rate limits, caching and 402.

The OpenAPI 3.0 file is at [`/v2/openapi.json`](https://api.nostr.watch/v2/openapi.json), and [`/v2/`](https://api.nostr.watch/v2/) renders it as an interactive page.

The same server answers [CVM](../cvm/index.md) tool calls, with the same data.
