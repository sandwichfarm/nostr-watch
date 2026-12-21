---
title: Glossary of Nostr relay terms
description: Plain definitions of the Nostr relay terms used in this guide and on nostr.watch, from relay and monitor to stale and outlier.
---

# Glossary of Nostr relay terms

Short definitions of the terms you'll meet in this guide and on nostr.watch.

## Relays

- **Relay**: A server that stores Nostr posts and hands them out. Your app sends posts to relays and reads from them. See [What is a Nostr relay?](./what-is-a-relay.md)
- **Relay address**: Where a relay lives, usually starting with `wss://`, such as `wss://relay.damus.io/`.
- **Relay list**: A list of relays you publish to Nostr, so every app you use, and other people's apps, know where to find you. See [Manage your relay lists](./relay-lists.md).
- **Write relays (outbox)**: The relays your posts go to, and where others read them. See [Inbox and outbox relays](./inbox-outbox.md).
- **Read relays (inbox)**: The relays where other people's replies and mentions reach you.
- **Inbox relays (direct messages)**: On nostr.watch, the list of relays where you receive direct messages. Keep it to 1–3.
- **Information document**: A short file a relay publishes about itself: its name, contact, supported features, limits and fees. Shown on a relay's **info** tab.
- **NIP**: A numbered Nostr specification, such as NIP-65 for relay lists. Presets like **auth · nip-42** name the NIP a relay supports.

## Access

- **open**: The relay takes no payment and doesn't ask you to sign in.
- **auth**: The relay supports or requires signing in with your Nostr key. See [Public, paid and private relays](./paid-private-relays.md).
- **paid**: The relay requires payment before you can use it.
- **Restricted writes**: The relay only accepts posts that meet a condition, such as payment or proof of work.

## Networks

- **clearnet**: The regular internet.
- **Tor relay (onion relay)**: A relay with a `.onion` address, reached through Tor. See [Find Tor relays](./tor-relays.md).
- **I2P relay**: A relay with a `.i2p` address, reached through the I2P network.
- **FIPS relay**: A relay with a `.fips` address, on the Free Internetworking Peering System. See [Find I2P and FIPS relays](./i2p-fips-relays.md).

## Checks

- **Monitor**: A service that tests relays on a schedule and publishes a report for each one. See [Choose which monitors you trust](./monitors.md).
- **Report**: One monitor's result for one relay: whether it connected, how fast and what it supports.
- **open ms**: How long a WebSocket connection to the relay took, in milliseconds. Also called open RTT.
- **read ms**: How long the relay took to answer a request.
- **online**: A monitor you use has a report on the relay inside that monitor's window.
- **stale**: The latest report has missed its window, by less than one more window.
- **offline**: The latest report is later than that.
- **dead**: Offline for 30 days on nostr.watch. The nostr.watch API uses 7 days.
- **freshness**: How late a report may be, as a multiple of the monitor's schedule. Set in preferences. The default is 1.10×.
- **uptime 30d**: The share of the last 30 days the relay was up.
- **seen**: How many monitors have a current report on the relay.
- **outlier**: A monitor whose time for a relay is far from the others'. The rest are marked **agrees**.
- **Local tests**: Tests your own browser runs against relays. Results stay in your browser. See [Test relays from your browser](./test-relays.md).
- **Preset**: A saved filter for the relays table, such as **online** or **fast**. See [Find a relay](./find-relays.md).
