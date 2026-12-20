---
title: Crawl events from many relays (nostrawl)
description: Pull every event that matches a filter from a list of relays, with progress, deduplication and optional repeat, using @nostrwatch/nostrawl.
---

# Crawl events from many relays

Give `nostrawl` a list of relays and a filter. It works through the relays in a queue, emits each event it finds and reports progress per relay.

```ts
import { createRequire } from 'node:module'
globalThis.require = createRequire(import.meta.url) // needed for 0.2.0 in ES modules, see below
const { nostrawl } = await import('@nostrwatch/nostrawl')

const since = Math.floor(Date.now() / 1000) - 600
const trawler = nostrawl(['wss://relay.damus.io', 'wss://nos.lol'], {
  filters: { kinds: [10002] }, // users' relay lists
  since,
  cache: { enabled: false, path: './cache' },
  repeatWhenComplete: false,
})

const seen = new Set()
trawler.on('event', (event) => seen.add(event.id))
trawler.on('progress', (p) => console.log(p.relay, 'found', p.found))
trawler.on('drained', () => {
  console.log('unique events:', seen.size)
  process.exit(0)
})

await trawler.run()
```

```text
wss://relay.damus.io found 1
wss://nos.lol found 1
wss://relay.damus.io found 14
wss://nos.lol found 18
unique events: 24
```

The two relays shared some events, so 32 found became 24 unique. nostrawl also logs its own progress lines, left out above.

```bash
npm install @nostrwatch/nostrawl@0.2.0
```

## Package name and the Node shim

The package is `@nostrwatch/nostrawl`. An unscoped `nostrawl` package also exists on npm at 0.1.9, an older release from the same maintainer. Use the scoped name.

In an ES module, 0.2.0 fails on import with `Dynamic require of "tty" is not supported`. Defining `globalThis.require` before a dynamic `import()`, as above, works around it. The repository is at 0.2.2, which is on [JSR](https://jsr.io/@nostrwatch/nostrawl).

## Options

| Option | Default | Does |
| --- | --- | --- |
| `filters` | `{}` | The filter to fetch with |
| `since` | `0` | Unix time in seconds. Pass an object keyed by relay URL for per-relay values. |
| `adapter` | `'pqueue'` | `'pqueue'` runs in memory. `'bullmq'` needs Redis. |
| `relaysPerBatch` | `3` | Relays fetched together in one job |
| `repeatWhenComplete` | `true` | Start again after every relay is done |
| `restDuration` | `1000` | Milliseconds to wait before repeating |
| `cache` | `{ enabled: true }` | Skip events already seen, using an LMDB cache at `cache.path` |
| `negentropyEnabled` | `true` | Try negentropy sync first, and fall back to an ordinary fetch if the relay doesn't support it |
| `validator` | none | `(trawler, event) => boolean`. Return `false` to reject an event. |
| `logLevel` | info | Use the exported `LogLevel` |

With the defaults, the crawl never ends: one second after the queue drains, it starts again. Set `repeatWhenComplete: false` for a one-off run.

## Events and control

| Event | Payload |
| --- | --- |
| `event` | Each accepted event |
| `progress` | `{ relay, found, rejected, total, last_timestamp, … }` |
| `drained` | Nothing. The queue is empty. |
| `error` | The error |

`run()` starts the crawl. `pause()` and `stop()` halt it.
