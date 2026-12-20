---
title: Clean up relay URLs (nostrings)
description: Turn a messy list of relay URLs into a clean, deduplicated one with @nostrwatch/nostrings, and add your own rules.
---

# Clean up relay URLs

Relay lists from profiles, follow lists and user input are full of mixed case, duplicates, query strings, local addresses and things that aren't relay URLs at all. `sanitize` fixes that in one call.

```ts
import { sanitize } from '@nostrwatch/nostrings'

const clean = sanitize([
  'WSS://Relay.Damus.io',
  'wss://relay.damus.io/',
  'wss://nos.lol?ref=profile#top',
  'wss://relay.primal.net,wss://nostr.wine',
  'wss://localhost:7777',
  'wss://192.168.1.20',
  'nos.lol',
  'https://example.com',
])

// [ 'wss://relay.damus.io/', 'wss://nos.lol/', 'wss://relay.primal.net/', 'wss://nostr.wine/' ]
```

```bash
npm install @nostrwatch/nostrings@0.6.0
```

This page describes 0.6.0, the version on npm. The repository is at 0.6.4, which is also on [JSR](https://jsr.io/@nostrwatch/nostrings).

## What `sanitize` does

In order:

1. Splits entries that contain commas into separate URLs.
2. Drops anything that doesn't qualify as a relay URL. See [What gets rejected](#what-gets-rejected).
3. Runs your discriminators, then your mutators, if you pass any.
4. Normalizes each URL: lowercases the scheme and host, adds a trailing `/` to a bare host, and strips the query string, fragment and username.
5. Removes duplicates.

It returns a new array. An empty array returns `undefined`, not `[]`, so guard for it:

```ts
const relays = sanitize(input) ?? []
```

A bare host such as `nos.lol` is dropped, not upgraded to `wss://nos.lol/`. Add a scheme first if your input can contain bare hosts.

## What gets rejected

`qualifyRelayUrl(url)` returns `false`, and `sanitize` drops the URL, when:

- the scheme isn't `wss://` or `ws://`
- the URL can't be parsed, or the hostname has no dot
- the host is `localhost`, a loopback address or a private network address
- the URL contains a second scheme, such as `wss://http//example.com`
- the URL contains `|`, a line break or `[object object]`
- the URL contains an `npub`
- the last path segment is a run of one to three spam words, such as `/alpha-bravo`

```ts
import { qualifyRelayUrl } from '@nostrwatch/nostrings'

qualifyRelayUrl('wss://nos.lol')   // true
qualifyRelayUrl('wss://127.0.0.1') // false
```

## Add your own rules

The second argument takes two maps of named functions:

- **Discriminators** return `true` to keep a URL. They run on the sanitized URL, before normalization.
- **Mutators** return a changed URL. They run after the discriminators.

```ts
const relays = sanitize(['wss://relay.damus.io', 'ws://nos.lol', 'wss://relay.example.com/inbox'], {
  discriminators: {
    noPaths: (url) => new URL(url).pathname === '/',
  },
  mutators: {
    forceTls: (url) => url.replace(/^ws:\/\//, 'wss://'),
  },
})

// [ 'wss://relay.damus.io/', 'wss://nos.lol/' ]
```

## Other exports

| Export | Does |
| --- | --- |
| `normalizeRelayUrl(url)` | Normalizes one URL. Returns `''` and logs a warning if the URL can't be parsed. |
| `normalizeRelayUrls(urls)` | Normalizes each URL in an array. It doesn't filter or deduplicate. |
| `dedup(urls)` | Removes exact duplicates. |
| `maybeSplitRelayList(urls)` | Splits comma-separated entries. |
| `isLocalNet(url)` | `true` for `127.*`, `10.*`, `192.168.*` and `172.16–31.*` hosts. |
| `isLocal(url)` | `true` for `file:` URLs and Windows paths. |
| `isNatoPhoneticSpam(url)` | Takes a `URL` object. `true` if the last path segment is a run of spam words. |

The package has no `normalize` export. Use `normalizeRelayUrl`.
