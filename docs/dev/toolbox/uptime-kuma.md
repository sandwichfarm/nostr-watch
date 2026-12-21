---
title: Report relay uptime to Uptime Kuma (kuma)
description: Check a relay on a schedule and push up or down with latency to an Uptime Kuma push monitor, using @nostrwatch/kuma from JSR.
---

# Report relay uptime to Uptime Kuma

`kuma` connects to a relay, reads from it, and pushes the result to an [Uptime Kuma](https://github.com/louislam/uptime-kuma) push monitor: `up` or `down`, a message, and the latency in milliseconds.

```bash
deno run -A jsr:@nostrwatch/kuma@0.1.5/cli \
  --relay wss://nos.lol \
  --push-url https://kuma.example.com/api/push/YOUR_TOKEN \
  --once
```

Run it from a folder without a `package.json`. Inside a Node project, Deno uses that project's `node_modules` and fails with `Could not find a matching package for 'npm:ws@…'`.

Or from code:

```ts
import { runChecks, buildKumaPayload, runOnce } from 'jsr:@nostrwatch/kuma@0.1.5'

const summary = await runChecks({ relayUrl: 'wss://nos.lol', pushUrl: 'https://kuma.example.com/api/push/YOUR_TOKEN' })
console.log(summary.ok, summary.failing, summary.durations, buildKumaPayload(summary))
// true [] { open: 145, read: 22 } { status: "up", msg: "OK (open=145ms, read=22ms)", ping: 167 }

await runOnce({ relayUrl: 'wss://nos.lol', pushUrl: 'https://kuma.example.com/api/push/YOUR_TOKEN' })
```

`runChecks` doesn't push anything, so you can try it without a Kuma server.

## Use JSR, not npm

npm 0.1.1 doesn't load. It imports a default export that `@nostrwatch/nocap` 0.9.2 doesn't have, and its WebSocket adapter needs nocap 0.10. Both fail on import. The repository version, 0.1.5, is on [JSR](https://jsr.io/@nostrwatch/kuma), and that's what this page was tested with, in Deno.

## Command-line options

| Flag | Environment variable | Default |
| --- | --- | --- |
| `--relay` | `RELAY_URL` | Required |
| `--push-url` | `KUMA_PUSH_URL` | Required |
| `--checks open,read` | `CHECKS` | `open,read` |
| `--write` | `CHECK_WRITE=true` | Off. Adds a `write` check. |
| `--once` | `KUMA_ONCE=true` | Off. Without it, kuma runs forever. |
| `--interval` | `KUMA_INTERVAL_MS` | `60000` ms |
| `--log-level` | `NOCAP_LOG_LEVEL` | `info` |
| `--write-sample-json` | `NOCAP_WRITE_SAMPLE_JSON` | The event to publish in the `write` check |

## What gets pushed

kuma sends a GET request to your push URL with `status`, `msg` and `ping` added as query parameters.

- `status` is `up` if every required check passed, otherwise `down`.
- `msg` is `OK (open=145ms, read=22ms)` or `Fail: <checks>`.
- `ping` is the sum of the check durations. Pass `pingStrategy: 'max'` in code to send the slowest one instead.

## Library functions

| Function | Does |
| --- | --- |
| `runChecks(options)` | Checks the relay. Resolves to `{ ok, failing, durations, result }`. |
| `runOnce(options)` | Checks and pushes once |
| `runForever(options)` | Checks and pushes every `intervalMs`. Resolves to a `stop` function. |
| `buildKumaPayload(summary, strategy?)` | Turns a summary into `{ status, msg, ping }` |

`options` takes `relayUrl`, `pushUrl`, `checks`, `requiredChecks`, `pingStrategy`, `intervalMs` and `nocap`, which passes settings such as timeouts through to [nocap](./check-a-relay.md).

To monitor a whole nostr.watch monitor rather than one relay, relaymon has [its own Kuma push](../run/relaymon-config.md#health-and-uptime-kuma).
