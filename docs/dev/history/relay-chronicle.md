---
title: relay-chronicle
description: Rebuild a relay's state, uptime and latency history from kind 1066 events with @nostrwatch/relay-chronicle, using storage you provide.
---

# relay-chronicle

Monitors that run relaymon publish kind 1066 events for the relays they check: records of what changed, and periodic records with values such as open latency. `relay-chronicle` replays those events to rebuild a relay's state at any point, its uptime, and series you can chart.

You supply the events through a `storage` object with one method, `query`. This one reads them from `wss://relay.nostr.watch` with the global `WebSocket`, so it needs Node 22 or later, Deno or a browser:

```ts
import { composeState, calculateUptime } from '@nostrwatch/relay-chronicle'

function fetchEvents(source, filter) {
  return new Promise((resolve) => {
    const ws = new WebSocket(source)
    const events = []
    ws.onerror = ws.onclose = () => resolve(events)
    ws.onopen = () => ws.send(JSON.stringify(['REQ', 'h', filter]))
    ws.onmessage = (m) => {
      const [type, , event] = JSON.parse(m.data)
      if (type === 'EVENT') events.push(event)
      else { ws.close(); resolve(events) }
    }
  })
}

const storage = {
  async query({ relay, since, until, limit }) {
    const events = await fetchEvents('wss://relay.nostr.watch', { kinds: [1066], '#r': [relay], since, until, limit: limit ?? 500 })
    return events.sort((a, b) => a.created_at - b.created_at)
  },
}

const relay = 'wss://nos.lol/'
const since = Math.floor(Date.now() / 1000) - 7 * 86400

const { state } = await composeState({ storage, relay, since })
console.log(state.online, Object.keys(state))

console.log(await calculateUptime({ storage, relay, since }))
```

```text
true [ 'url', 'online', 'info', 'dns', 'geo', 'timestamp', 'eventId', 'periods', 'rttOpen', 'operationalStatus', 'retryCount' ]
{
  uptimeMs: 277857000,
  downtimeMs: 5846000,
  uptimePercent: 97.939394366644,
  outageCount: 4,
  avgOutageDurationMs: 1461500,
  maxOutageDurationMs: 1472000,
  currentStatus: 'online'
}
```

```bash
npm install @nostrwatch/relay-chronicle@1.0.0
```

The repository is at 1.0.1. JSR has 1.0.0.

## Storage

`query` receives `{ relay, since?, until?, limit?, statusOnly? }` and must resolve to kind 1066 events sorted oldest first. Times are Unix seconds.

The relay URL has to match the event's `r` tag exactly. Recent reports from nostr.watch monitors write a bare host with a trailing slash, such as `wss://nos.lol/`. [nostrings](../toolbox/relay-urls.md) normalizes URLs to that form.

Some functions call `query` more than once, for example with `until` and no `since`, to find the state before your range. Make sure each call resolves even when the relay sends `CLOSED` or a `NOTICE` instead of `EOSE`. The example resolves on any message that isn't an event, and when the socket errors or closes.

The package also exports a `Route66EventStorage` class for route66 users.

## Functions

| Function | Returns |
| --- | --- |
| `composeState({ storage, relay, since?, until?, statusOnly?, snapshots? })` | `{ state }`, the relay's state at the end of the range. With `snapshots: true`, one snapshot per event. |
| `calculateUptime({ storage, relay, since?, until? })` | Uptime and downtime in milliseconds, uptime percent, outage count and lengths, and `currentStatus` |
| `getLatestState(storage, relay)` | The latest state, or `null` |
| `liveness(storage, relay)` | Current liveness, or `null` |
| `uptimeHistory(storage, relay, { since? })` | Online and offline periods |
| `changeHistory(storage, relay, field, { since? })` | Changes to one field over time |
| `generateRttSeries({ storage, relay, since? })` | Open latency points for a chart |
| `generateUptimeSeries`, `generateFieldSeries`, `generateAggregatedSeries`, `generateChangeTimeline` | Other chart series |

Each series point has `timestamp`, `date`, `value` and `eventId`. [relay-charts](./relay-charts.md) turns them into chart configs.

**Check a relay as a user:** [Is a relay down?](https://docs.nostr.watch/guide/relay-down)

**Read the specification:** [kind 1066](https://docs.nostr.watch/protocol/extensions/1066) and its [change index](https://docs.nostr.watch/protocol/extensions/change-index).
