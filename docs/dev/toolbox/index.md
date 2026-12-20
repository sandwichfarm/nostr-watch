---
title: Relay toolbox
description: The nostr.watch packages for any Nostr project that touches relay URLs, connections or events, with the version npm actually serves.
---

# Relay toolbox

These packages solve relay problems that most Nostr projects run into. None of them requires you to know how nostr.watch monitors relays. If a term is new, the [guide explains what a relay is](https://docs.nostr.watch/guide/what-is-a-relay).

Several npm releases trail the repository, and a few don't load at all. Each page names the version it was tested against and gives a working route when npm doesn't have one. Most packages are also published on [JSR](https://jsr.io/@nostrwatch) at the repository version.

## Pick a package

| Problem | Package | npm | Status on npm |
| --- | --- | --- | --- |
| [Clean up relay URLs](./relay-urls.md) | `@nostrwatch/nostrings` | 0.6.0 | Works. Repository is 0.6.4. |
| [Check whether a relay is up](./check-a-relay.md) | `@nostrwatch/nocap` | 0.9.2 | Works. Repository is 0.10.3, with a different import style. |
| [Write your own check adapter](./nocap-adapter.md) | `@nostrwatch/nocap` | 0.9.2 | Works, with the 0.9.2 naming rule. |
| [Test a relay against the NIPs it claims](./audit.md) | `@nostrwatch/auditor` | 0.0.1 | Browser build works. The Node entry crashes. |
| [Validate events and relay info documents](./validate.md) | `@nostrwatch/schemata-js-ajv` | 1.0.2 | Works. |
| [Use one WebSocket in Node, browsers and Deno](./websocket.md) | `@nostrwatch/websocket` | 0.0.1 | Works. |
| [Sync events with negentropy](./negentropy.md) | `@nostrwatch/negentropy` | 0.0.1 | Exports nothing. Use applesauce instead. |
| [Crawl events from many relays](./crawl.md) | `@nostrwatch/nostrawl` | 0.2.0 | Works in Node with a one-line shim. |
| [Run a relay in the browser](./browser-relay.md) | `@nostrwatch/worker-relay` | 1.3.1 | Browser only. Repository is 1.3.5. |
| [Test against an in-memory relay](./memory-relay.md) | `@nostrwatch/memory-relay` | 2.0.0 | Works with `nostr-tools` 2.10.4. Repository is 4.0.2. |
| [Report relay uptime to Uptime Kuma](./uptime-kuma.md) | `@nostrwatch/kuma` | 0.1.1 | Doesn't load. Use JSR 0.1.5. |

Start with [nostrings](./relay-urls.md). Nearly every client has to clean up relay URLs.

## Relay history and charts

These read the history that nostr.watch monitors publish. They're documented as reference:

- [relay-chronicle](../history/relay-chronicle.md) rebuilds a relay's history and uptime.
- [relay-charts](../history/relay-charts.md) turns that history into chart configs.
- [route66](../history/route66.md) is the older all-in-one client. New projects should use applesauce instead.

## Deprecated packages

| Package | Use instead |
| --- | --- |
| `@nostrwatch/sanitize` | `@nostrwatch/nostrings` |
| `@nostrwatch/schemata` | `@nostrability/schemata` |
| `@nostrwatch/nocapd` | [relaymon](../run/monitor.md) |
| `@nostrwatch/nwcache` | Nothing. Each package now handles its own caching. |
| `@nostrwatch/idb`, `@nostrwatch/kit`, `@nostrwatch/transform` | Nothing. They were never finished. |

`@nostrwatch/schemata` 0.1.0 is still on npm, but its schemas now live in `@nostrability/schemata`.
