# @nostrwatch/auditor

## 0.1.1

### Patch Changes

- [#1083](https://github.com/sandwichfarm/nostr-watch/pull/1083) [`f886c44`](https://github.com/sandwichfarm/nostr-watch/commit/f886c445d081b5538844673686d4970fe8b53d7d) Thanks [@dskvr](https://github.com/dskvr)! - Skip a test whose prerequisites are missing instead of running it anyway, contain errors thrown in message handlers, and let the NIP-50 search tests finish.

## 0.1.0

### Minor Changes

- [#960](https://github.com/sandwichfarm/nostr-watch/pull/960) [`919e6a0`](https://github.com/sandwichfarm/nostr-watch/commit/919e6a0edd24ce9a3a7628dea2346bc7b5fa76ec) Thanks [@dskvr](https://github.com/dskvr)! - Add modular NIP-01 conversation checks and deterministic faulty-relay fixtures for filters, subscriptions, event lifecycles, and child-path diagnostics. Support bounded independent message sessions, preserve transport settings when forking connections, retain per-test evidence, and wait for asynchronous legacy test completion before reporting results.

### Patch Changes

- Updated dependencies [[`919e6a0`](https://github.com/sandwichfarm/nostr-watch/commit/919e6a0edd24ce9a3a7628dea2346bc7b5fa76ec)]:
  - @nostrwatch/websocket@0.0.2
