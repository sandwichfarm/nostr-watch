---
title: nostr.watch for developers
description: Read relay data from NIP-66 monitors in your app, or use the nostr.watch relay toolbox in any Nostr project.
---

# nostr.watch for developers

```ts
pool
  .request(['wss://relay.nostr.watch'], { kinds: [30166], '#d': ['wss://relay.damus.io/'] })
  .subscribe((event) => {
    const report = castEvent(store.add(event) ?? event, RelayDiscovery, store)
    console.log(report.author.pubkey.slice(0, 8), report.rttOpen, report.supportedNIPs.slice(0, 6))
  })
```

```text
9ba0ce3d 324 [ '1', '2', '4', '9', '11', '28' ]
9bbbb845 501 [ '1', '2', '4', '9', '11', '28' ]
9b85d54c 967 [ '1', '2', '4', '9', '11', '28' ]
```

Each line is one monitor's latest report on `wss://relay.damus.io`: who checked it, how many milliseconds the connection took to open, and which NIPs the relay says it supports. That's the data nostr.watch is built on, and you can read it straight from Nostr relays with [applesauce](https://applesauce.build). [Your first query](./first-query.md) runs the whole script.

This suite has two ways in.

## You want relay data

You're building a client or a site that shows, ranks or suggests [relays](https://docs.nostr.watch/guide/what-is-a-relay). Monitors publish what they see as Nostr events (NIP-66), and you read them.

- [Pick a tool](./pick-a-tool.md): Nostr events, the REST API, CVM or the site's JSON files.
- [Your first query](./first-query.md): live reports for one relay, in about 15 lines.
- [Read relay reports](./data/read-reports.md), [keep a live view](./data/live-view.md), [combine several monitors](./data/combine-monitors.md), [check that a report is fresh](./data/freshness.md) and [suggest relays in your app](./data/suggest-relays.md).
- [The REST API](./api/index.md) and [CVM](./cvm/index.md) give you the same data already combined, without speaking Nostr.

## You want relay tools

You're working on any Nostr project that handles relay URLs, connections or events, and you don't care about NIP-66. The [relay toolbox](./toolbox/index.md) starts with [cleaning up relay URLs](./toolbox/relay-urls.md), which nearly every client needs.

## Also here

- [History and charts](./history/relay-chronicle.md): uptime and latency over time.
- [Run it yourself](./run/monitor.md): publish your own observations, or run the aggregator.
- [Architecture](./understand/architecture.md): how the parts fit together.

The NIP-66 rules themselves live in the [protocol suite](https://docs.nostr.watch/protocol). If you only want to use nostr.watch, start with the [guide](https://docs.nostr.watch/guide).
