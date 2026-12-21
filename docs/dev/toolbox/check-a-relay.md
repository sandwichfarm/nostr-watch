---
title: Check whether a relay is up (nocap)
description: Connect to a relay, read from it, write to it, and fetch its info document, DNS and TLS certificate with @nostrwatch/nocap.
---

# Check whether a relay is up

Give `nocap` a relay URL and a list of checks. You get back, for each check, whether it passed and how long it took in milliseconds.

```ts
import { Nocap } from '@nostrwatch/nocap'
import adapters from '@nostrwatch/nocap-every-adapter-default'

const nocap = new Nocap('wss://relay.damus.io')
await nocap.useAdapters(Object.values(adapters))

const result = await nocap.check(['open', 'read', 'write', 'info', 'dns', 'ssl'])
console.log(result.open, result.read, result.info.data.software)
process.exit(0)
```

```json
{
  "url": "wss://relay.damus.io/",
  "network": "clearnet",
  "open": { "data": true, "duration": 4435.2 },
  "read": { "data": true, "duration": 651.3 },
  "write": { "data": true, "duration": 681.8 },
  "info": { "status": "success", "data": { "name": "…", "supported_nips": ["…"] }, "duration": 205.0 },
  "dns": { "status": "success", "data": { "ipv4": ["…"], "ipv6": ["…"] }, "duration": 34.8 },
  "ssl": { "data": {}, "duration": -1, "status": "error", "message": "ssl: check timed out (after 1000ms}" }
}
```

That's an abridged real result. The SSL check timed out at its 1,000 ms default. [Raise the timeout](#timeouts) to fix that.

```bash
npm install @nostrwatch/nocap@0.9.2 @nostrwatch/nocap-every-adapter-default
npm pkg set overrides.ws=8.23.4 && npm install
```

The second line matters. The adapters pin `ws` 8.18.0, and with it, connections to `wss://relay.damus.io` fail every check with `message: 'unknown error'`. `nos.lol` works with either version. Overriding `ws` to 8.23.4 fixed it in testing.

This page describes 0.9.2, the version on npm. The repository is at 0.10.3, which is on [JSR](https://jsr.io/@nostrwatch/nocap). The two differ:

- 0.9.2 has a named export only: `import { Nocap } from '@nostrwatch/nocap'`. The README's `import Nocap from …` needs 0.10.
- In 0.9.2, `useAdapters` takes an array. 0.10 also takes an object.
- The adapters come from separate packages. Install them from `@nostrwatch/nocap-every-adapter-default`, which pins versions that work with 0.9.2. Don't install `@nostrwatch/nocap-websocket-adapter-default` 1.4.1 on its own: it expects 0.10 and fails to load with 0.9.2.

## Checks

| Key | Passes when | `data` |
| --- | --- | --- |
| `open` | A WebSocket connection opens | `true` or `false` |
| `read` | The relay answers a subscription | `true` or `false` |
| `write` | The relay accepts a test event | `true` or `false` |
| `info` | The relay serves its info document (NIP-11) | The document |
| `dns` | The host resolves | The DNS answer, plus `ipv4` and `ipv6` arrays |
| `ssl` | The TLS certificate can be read | Certificate fields such as `valid`, `days_remaining`, `issuer` |
| `geo` | The IP address can be geolocated | An array of location records with `country`, `city`, `lat`, `lon`, `isp`, `as` and more |

Every check needs a WebSocket adapter, because nocap opens the connection first even if you didn't ask for `open`. It leaves `open` out of the result in that case. Asking for `geo` also runs `dns`.

`nocap.checkAll()` runs every check.

## When a check fails

A failed check has `status: 'error'`, a `message`, and `duration: -1`. A relay that doesn't exist fails every check:

```ts
const result = await new Nocap('wss://does-not-exist.nostr.watch').check(['open', 'read'])
// open: { data: false, duration: -1, status: 'error', message: 'getaddrinfo ENOTFOUND' }
// read: { data: false, duration: -1, status: 'error', message: 'getaddrinfo ENOTFOUND' }
```

That example needs `useAdapters` too. A failed connection fails every other check (`failAllChecksOnConnectFailure: true`), and `check()` still resolves, so test `status` rather than catching an error.

## Timeouts

Pass a config object as the second argument. Timeouts are in milliseconds:

```ts
const nocap = new Nocap('wss://nos.lol', { timeout: { ssl: 5000 } })
```

| Check | Default timeout |
| --- | --- |
| `open`, `read`, `write`, `info` | 5000 |
| `dns` | 2000 |
| `geo`, `ssl` | 1000 |

Other options:

| Option | Default | Does |
| --- | --- | --- |
| `checked_by` | `''` | Copied into `result.checked_by` |
| `failAllChecksOnConnectFailure` | `true` | Fail the remaining checks when the connection fails |
| `removeFromResult` | `[]` | Keys to leave out of the result |
| `logLevel` | `'info'` | Log level |

## Other checks

To change how a check works, such as resolving DNS your own way, [write an adapter](./nocap-adapter.md).

To check relays in a browser without code, use [local tests on nostr.watch](https://nostr.watch/monitors/local/).

**Test relays without code:** [Test relays from your browser](https://docs.nostr.watch/guide/test-relays)

**Read the specification:** results like these are what monitors publish as [kind 30166](https://docs.nostr.watch/protocol/reference/30166).
