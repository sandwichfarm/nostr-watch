---
title: Pick a tool
description: Choose between NIP-66 events with applesauce, the REST API, CVM, the site's JSON files and the relay toolbox packages.
---

# Pick a tool

| You want to | Use | Start here |
|---|---|---|
| Show or rank relays in a TypeScript app | NIP-66 events, read with applesauce | [Your first query](./first-query.md) |
| Get the same data without speaking Nostr | REST API | [REST API](./api/index.md) |
| Give an AI agent relay data | CVM (MCP over Nostr) | [CVM](./cvm/index.md) |
| Grab one page's data once, from a script or an LLM | The site's `data.json` and `index.md` files | [Site data](./site-data.md) |
| Clean up relay URLs | `@nostrwatch/nostrings` | [Clean up relay URLs](./toolbox/relay-urls.md) |
| Check a relay yourself | `@nostrwatch/nocap` | [Check a relay](./toolbox/check-a-relay.md) |
| Test whether a relay follows the NIPs it claims | `@nostrwatch/auditor` | [Audit a relay](./toolbox/audit.md) |
| Publish your own observations | `relaymon` | [Run a monitor](./run/monitor.md) |

## Events, API or CVM

All three carry the same observations. They differ in who does the combining.

| | NIP-66 events | REST API | CVM |
|---|---|---|---|
| Transport | Nostr relays (WebSocket) | HTTPS, JSON | MCP tool calls over Nostr |
| What you get | One report per monitor per relay | One combined state per relay | Same as REST |
| Who decides online or offline | You, from each monitor's `frequency` | The server | The server |
| Which monitors count | You choose | The server's policy | The server's policy |
| Live updates | Keep a subscription open | Poll | Call again |
| Depends on nostr.watch | No: any monitor, any relay that stores the events | Yes, `api.nostr.watch` | Yes, one server pubkey |

**Pick events** when you want to choose which monitors you trust, keep working if nostr.watch is down, or show what each monitor saw. You'll do the freshness and combining yourself; [Combine several monitors](./data/combine-monitors.md) shows how.

**Pick the REST API** for a backend, a quick script, or any language that isn't TypeScript. One request answers "which relays support NIP-50 in Germany".

**Pick CVM** when the consumer is an AI agent or an MCP client. The tool names mirror the REST paths.

**Pick site data** when you want exactly what a nostr.watch page shows. It's generated with the site, so it's a snapshot, not live.

nostr.watch itself reads all of them: the API first, then CVM, then NIP-66 events, with the order configurable.
