---
title: Errors, limits and payments
description: The nostr.watch REST API's error format and codes, its rate limit, caching with ETag, and how 402 payments would show up.
---

# Errors, limits and payments

```bash
curl -s 'https://api.nostr.watch/v2/relays/state?relayUrl=wss://nos.lol/'
```

```json
{"error":{"code":"RELAY_NOT_FOUND","message":"Relay wss://nos.lol/ not found"}}
```

Every error has the same shape: an `error` object with a machine-readable `code` and a human `message`. Branch on the HTTP status and `code`, never on `message`.

## Status codes

| Status | `code` | When | What to do |
|---|---|---|---|
| 400 | `VALIDATION_ERROR` | A parameter is missing, the wrong type or out of range: no `relayUrl`, `lat` over 90, a pubkey that isn't 64 hex characters, an empty `relayUrls` | Check against [Endpoints](./endpoints.md). The message doesn't say which parameter |
| 404 | `RELAY_NOT_FOUND` | rstate has no state for that URL. Most often a trailing slash: `wss://nos.lol/` instead of `wss://nos.lol` | Strip the slash from bare hosts and retry once |
| 404 | `ANALYTICS_NOT_FOUND` | `/monitors/{pubkey}/analytics` for a monitor with no analytics yet | Treat as "no data" |
| 404 | `NOT_FOUND` | The path doesn't exist | Check the path and the `/v2` prefix |
| 402 | | The endpoint is paid. See below | |
| 429 | `RATE_LIMIT_EXCEEDED` | You spent your rate limit | Wait `Retry-After` seconds |
| 5xx | `INTERNAL_ERROR` | Server trouble | Retry with backoff, or fall back to [NIP-66 events](../data/read-reports.md) |

All rows except 402, 429 and 5xx were returned live on 20 December 2026. The 429 and 5xx rows come from the server source (`apps/rstate/src/rest/server.ts`).

## Rate limit

```text
x-ratelimit-limit: 100
x-ratelimit-remaining: 99
```

Every response carries these headers. The limit is a token bucket per client IP address: it holds 100 tokens, each request spends some, and the bucket refills over time. The server's default refill rate is 10 tokens a second; the live rate isn't published.

Requests don't all cost the same. In the source, a standard `GET` costs 1, the URL-only list endpoints and monitor analytics cost 2, `POST` requests cost 2, searches 3 and compare 5. Over the limit you get `429` with a `Retry-After` header in seconds and this body:

```json
{"error":{"code":"RATE_LIMIT_EXCEEDED","message":"Rate limit exceeded. Please retry after 1 seconds."}}
```

To stay under it, cache responses and prefer one paginated `/detailed` call over many `/relays/state` calls. nostr.watch's own web app keeps itself to 8 requests a second.

## Caching

```text
cache-control: private, max-age=30
etag: "472477ae691ea03067cb7fe9332f192b"
```

Responses can be cached for 30 seconds. After that, send the ETag back:

```bash
curl -s -o /dev/null -w '%{http_code}\n' \
  -H 'If-None-Match: "472477ae691ea03067cb7fe9332f192b"' \
  'https://api.nostr.watch/v2/relays/state?relayUrl=wss://nos.lol'
```

```text
304
```

A `304 Not Modified` has no body: reuse what you have. The ETag changes when the relay's state does.

## Payments (402)

On 20 December 2026 no endpoint returned 402, including the largest `/full` and analytics requests. The server supports payment gating, though, so handle it:

```bash
curl -s 'https://api.nostr.watch/v2/health/payments'
```

```json
{"featureEnabled":true,"healthy":true,"methods":{"l402":false,"p2pk":true}}
```

- `featureEnabled` says payment gating is switched on, and `methods` says which ways to pay are on: L402 (Lightning) is off and P2PK (Cashu ecash) is on.
- A paid endpoint answers `402 Payment Required`. CORS exposes the `WWW-Authenticate` and `X-Cashu` headers, which carry the payment request for L402 and Cashu.
- [`/v2/openapi.payable.json`](https://api.nostr.watch/v2/openapi.payable.json) lists the paid paths. It had no paths on 20 December 2026.

If your app can't pay, treat 402 like a missing source: fall back to [CVM](../cvm/index.md) or [NIP-66 events](../data/read-reports.md). nostr.watch's web app does the same.
