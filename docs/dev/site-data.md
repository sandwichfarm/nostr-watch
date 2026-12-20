---
title: Read any nostr.watch page as JSON or Markdown
description: Fetch the data.json and index.md twins of nostr.watch pages, and llms.txt, to reuse what a page shows in scripts or LLM tools.
---

# Read any nostr.watch page as JSON or Markdown

```js
// site-data.mjs
const page = 'https://nostr.watch/relays/wss/nos.lol/'
const twin = await (await fetch(page + 'data.json')).json()

console.log(twin.kind, twin.path, new Date(twin.snapshotAt * 1000).toISOString(), twin.source)
const { url, network, nips, rtt, software, observations } = twin.data
console.log(url, network, nips, rtt, software.family, `${observations.length} monitors`)
```

```text
relay /relays/wss/nos.lol/ 2026-12-20T09:35:18.000Z rest
wss://nos.lol/ clearnet [ 1, 2, 4, 9, 11, 28, 40, 45, 70 ] { open: 831, read: 139, write: 271 } strfry 9 monitors
```

Most nostr.watch pages have two twins at the same path: `data.json` with the page's data, and `index.md` with the same content as Markdown. They're static files, and need no key.

## The twins are snapshots

`snapshotAt` (seconds) is when the site was last built; the twins don't change until the next build. The run above, at about 21:00 UTC, got a snapshot from 09:35 UTC the same day. The HTML pages update themselves in the browser; the twins don't.

Use them when "as of the last build" is good enough: a weekly report, a static site of your own, an LLM that needs context. For live state, use the [REST API](./api/index.md) or [NIP-66 events](./first-query.md).

## Which pages have twins

Checked on 20 December 2026:

| Page | Twins |
|---|---|
| [`/relays/`](https://nostr.watch/relays/) | `data.json` (every relay, about 3.6 MB), `index.md` |
| `/relays/<wss\|ws>/<host>/` | Yes, plus the `checks/`, `info/`, `audit/` and `geo/` sub-pages |
| [`/monitors/`](https://nostr.watch/monitors/) and `/monitors/<npub>/` | Yes |
| [`/operators/`](https://nostr.watch/operators/), [`/software/`](https://nostr.watch/software/) | Yes |
| [`/sources/`](https://nostr.watch/sources/), [`/about/`](https://nostr.watch/about/) | Yes |
| `/compare/`, `/lists/`, `/for-you/`, `/preferences/`, `/monitors/local/` | No. These show your own lists, settings or local tests |

For a relay page, the path is the URL's scheme, then its host: `wss://nos.lol/` is at `/relays/wss/nos.lol/`. For a monitor, use the `path` field from `/monitors/data.json`.

## The JSON shape

Every `data.json` has the same envelope:

```json
{
  "$schema": "https://nostr.watch/schemas/twin-v1.json",
  "kind": "relay",
  "path": "/relays/wss/nos.lol/",
  "snapshotAt": 1797759318,
  "source": "rest",
  "data": { "url": "wss://nos.lol/", "...": "..." }
}
```

| Field | Means |
|---|---|
| `kind` | What `data` holds: `relays`, `relay`, `monitors` and so on |
| `path` | The page's path |
| `snapshotAt` | Build time, in seconds |
| `source` | Where the build got the data: `rest` for the REST API |
| `data` | The page's data. An array on list pages, an object on detail pages |

The `$schema` URL returned 404 on 20 December 2026, so don't validate against it yet.

On `/relays/data.json`, each relay has `url`, `host`, `name`, `description`, `network`, `requirements` (booleans for `auth`, `payment`, `pow`, `writes`), `state` (`online`, `stale` or `offline`), `rtt` (`open`, `read`, `write` in ms), `software`, `nips` (numbers), `cc`, `country`, `geo`, `seenBy`, `lastSeen`, `operator`, `uptime30d` (percent), `uptimeDays` and more. Relay URLs keep the trailing slash, as in recent NIP-66 reports from nostr.watch monitors.

## Markdown and llms.txt

```bash
curl -s 'https://nostr.watch/relays/wss/nos.lol/index.md'
```

```markdown
# Relay wss://nos.lol/

Data from NIP-66 monitors, snapshot 2026-12-20T09:35:18.000Z. Live values may differ; the HTML page updates in the browser.

- url: wss://nos.lol/
- state: online
- name: nos.lol
- software: strfry 1.1.3\-8\-gf969e32
- rtt: open 831 ms, read 139 ms, write 271 ms
```

[`/llms.txt`](https://nostr.watch/llms.txt) is the entry point for LLM tools: a short Markdown file with a summary line (relay, online and monitor counts at the snapshot), links to the section twins, the per-relay URL pattern, and the relays that carry live NIP-66 data. Point an agent at it, and it can find the rest.
