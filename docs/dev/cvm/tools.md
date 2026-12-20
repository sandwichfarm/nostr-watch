---
title: CVM tools
description: All 34 tools the nostr.watch CVM server listed, with their inputs and defaults, and how they differ from the REST endpoints.
---

# CVM tools

```ts
await client.callTool({ name: 'relays/online', arguments: { filters: { network: 'tor' }, limit: 3 } })
```

```text
{"relays":["ws://coi7jdw7u2oc53jxxewsihqr55pqd7bsnnqurvgyro7druwldslyw5qd.onion","ws://ymtm2c3ijprwrjxj5wxvbhhmfr4rizq5oeqt7daawocci5jpvzs7jcyd.onion", ...
```

This list is what the server returned for `tools/list` on 20 December 2026, with the same `client` as in [Connect a client](./connect.md). Inputs marked "required" must be present; defaults are from each tool's input schema. Call `client.listTools()` for the full JSON schemas.

## Health

| Tool | Does | Inputs |
|---|---|---|
| `handshake/ping` | Minimal handshake probe to verify MCP pipeline is operational | None |
| `health/ping` | Check server health and get version information | None |

## Relay lists and lookups

| Tool | Does | Inputs |
|---|---|---|
| `relays/list` | Get a paginated list of relay URLs (simple format) | `limit` (default 50); `offset` (default 0); `sortBy` (default url); `sortOrder` (default asc) |
| `relays/list/detailed` | Get a paginated list of relay states (detailed format, no attribution) | `limit` (default 50); `offset` (default 0); `sortBy` (default url); `sortOrder` (default asc) |
| `relays/list/full` | Get a paginated list of relay states (full format with attribution) | `limit` (default 50); `offset` (default 0); `sortBy` (default url); `sortOrder` (default asc) |
| `relays/state` | Get state for a specific relay (detailed format by default) | `relayUrl` (required); `format` (default detailed) |
| `relays/labels` | Get labels for a specific relay | `relayUrl` (required); `namespace` |
| `relays/labels/list` | List all available labels | `namespace` |

## Search, location and labels

| Tool | Does | Inputs |
|---|---|---|
| `relays/search` | Search relays with filters, return URLs only (simple format) | `network`; `nips`; `software`; `labels`; `maxLatency`; `minSupport`; `limit` (default 50); `offset` (default 0) |
| `relays/search/detailed` | Search relays with filters (detailed format, no attribution) | `network`; `nips`; `software`; `labels`; `maxLatency`; `minSupport`; `limit` (default 50); `offset` (default 0) |
| `relays/search/full` | Search relays with filters (full format with attribution) | `network`; `nips`; `software`; `labels`; `maxLatency`; `minSupport`; `limit` (default 50); `offset` (default 0) |
| `relays/nearby` | Find nearby relays, return URLs with distance (simple format) | `lat` (required); `lon` (required); `radius` (default 100); `maxResults` (default 50) |
| `relays/nearby/detailed` | Find nearby relays (detailed format, no attribution) | `lat` (required); `lon` (required); `radius` (default 100); `maxResults` (default 50) |
| `relays/nearby/full` | Find nearby relays (full format with attribution) | `lat` (required); `lon` (required); `radius` (default 100); `maxResults` (default 50) |
| `relays/bbox` | Find relays within a bounding box, return URLs only (simple format) | `sw` (required); `ne` (required); `limit` (default 50); `offset` (default 0) |
| `relays/bbox/detailed` | Find relays within a bounding box (detailed format, no attribution) | `sw` (required); `ne` (required); `limit` (default 50); `offset` (default 0) |
| `relays/bbox/full` | Find relays within a bounding box (full format with attribution) | `sw` (required); `ne` (required); `limit` (default 50); `offset` (default 0) |
| `relays/by/label` | Get relays with a specific label, return URLs only (simple format) | `namespace` (required); `value` (required); `limit` (default 50); `offset` (default 0) |
| `relays/by/label/detailed` | Get relays with a specific label (detailed format, no attribution) | `namespace` (required); `value` (required); `limit` (default 50); `offset` (default 0) |
| `relays/by/label/full` | Get relays with a specific label (full format with attribution) | `namespace` (required); `value` (required); `limit` (default 50); `offset` (default 0) |

## Grouped

| Tool | Does | Inputs |
|---|---|---|
| `relays/by/software` | Group relays by software | `family` |
| `relays/by/network` | Group relays by network | None |
| `relays/by/nip` | Group relays by NIP support | `nip`; `minSupport` (default 0.5) |
| `relays/by/country` | Group relays by country | `countryCode` |

## Compare and liveness

| Tool | Does | Inputs |
|---|---|---|
| `relays/compare` | Compare multiple relays side-by-side | `relayUrls` (required) |
| `relays/online` | List relays considered online (recent successful open) | `onlineWindowSeconds`; `filters`; `limit`; `offset` |
| `relays/offline` | List relays considered offline (monitors checked but relay did not respond, not yet dead) | `offlineThresholdSeconds`; `deadThresholdSeconds` (default 7 days); `filters`; `limit`; `offset` |
| `relays/dead` | List relays considered dead (not seen for a long time) | `deadThresholdSeconds` (default 7 days, not the app's 30); `filters`; `limit`; `offset` |

## Trust scores

| Tool | Does | Inputs |
|---|---|---|
| `relays/trust` | Get rstate trusted relay assertion for a specific relay | `relayUrl` (required) |
| `relays/trust/list` | List rstate trusted relay assertions | `status`; `minScore`; `minConfidence`; `includeUnreachable` (default true); `limit` (default 50); `offset` (default 0) |

## Monitors

| Tool | Does | Inputs |
|---|---|---|
| `monitors/get` | Get information about a specific monitor | `pubkey` (required) |
| `monitors/list` | List all known monitors | `limit` (default 100); `offset` (default 0) |

## Aggregation policy

| Tool | Does | Inputs |
|---|---|---|
| `policy/get` | Get current aggregation policy configuration | None |
| `policy/set` | Update aggregation policy configuration (requires authorization) | `policy` (required) |

## How tools differ from REST

The tools and the [REST endpoints](../api/endpoints.md) share one server, so most map one to one: `relays/state` is `GET /relays/state`. The differences:

- **Lists are paginated.** `relays/list` takes `limit` (default 50) and `offset`; REST `GET /relays` returns every URL at once. Keep pages small: a reply is one Nostr event, capped at 100,000 characters by default.
- **Liveness filters are nested.** `relays/online`, `relays/offline` and `relays/dead` take `filters: { network, labels }`, where the REST bodies have `network` and `labels` at the top level.
- **Bounding boxes are objects.** `relays/bbox` takes `sw` and `ne` objects; REST takes `sw.lat`, `sw.lon`, `ne.lat` and `ne.lon` parameters.
- **`relays/nearby` uses `maxResults`** (default 50) instead of pagination.
- **Trust scores are CVM-only.** `relays/trust` returned, for `wss://nos.lol`, a `score` of 82 with `reliability`, `quality`, `accessibility` and a `confidence` level, computed by `rstate-aggregate-v1`. There's no REST path for them.
- **`handshake/ping`** has no REST twin. It's a minimal probe, registered in `apps/rstate/src/server.ts`, that answers without touching relay data.
- **`policy/set` needs authorization.** It changes how the server combines reports, and only the operator can call it. `policy/get` is open.
- **Relay not found is `{"relay":null}`**, not an error. REST answers 404.

Tools tested live on 20 December 2026: `health/ping`, `relays/state`, `relays/online`, `relays/trust` and `monitors/list`. All answered in 300 to 600 ms. The rest are listed from `tools/list` and match the definitions in `apps/rstate/src/tools/` and `apps/rstate/src/server.ts`.
