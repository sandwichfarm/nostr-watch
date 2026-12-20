---
title: Find Nostr Tor relays
description: Find a working Nostr Tor relay (an onion relay) on nostr.watch and check that it's up before you add it.
---

# Find Nostr Tor relays

A Nostr Tor relay has an address ending in `.onion`. Your app reaches an onion relay through the Tor network. nostr.watch keeps a live list of them.

## Open the Tor list

1. Open the Tor relays link at the end of this page. It opens the relays table with the filter **network is any of tor** and the **all** preset, so you see Tor relays in every state.
2. Look at **state**. Pick relays that say **online**.
3. Check **open ms** and **uptime 30d**. Expect slower times than on the regular internet: open times above a second are common for onion relays.

![The relays table filtered to network is any of tor, listing .onion relays with their state, open ms and software](/img/tor-relays-light.png#light)
![The relays table filtered to network is any of tor, listing .onion relays with their state, open ms and software](/img/tor-relays-dark.png#dark)

The **cc** column shows **—** for onion relays. A Tor address doesn't reveal where the server is.

## Who checks them

Only monitors that can reach Tor test onion relays. On the **monitors** page, the **networks** column lists `tor` for those monitors. Fewer monitors cover Tor than the regular internet, so the **seen** column, the number of monitors with a current report, is often lower for onion relays. See [Choose which monitors you trust](./monitors.md).

## Before you add one

- Your app or device has to route traffic through Tor. Without that, an onion address won't connect at all.
- Open the relay and check the **checks** tab. **OPEN** shows how many monitors could connect, and **READ** how many got a reply.
- Pick two or more onion relays, so one going down doesn't cut you off.

To narrow the list further, press **edit** and add a **rule**, for example on **access** or **software**. [Find a relay](./find-relays.md) shows how filters work.

**[Open Tor relays →](https://nostr.watch/relays/?f=eyJtb2RlIjoiYW5kIiwiaXRlbXMiOlt7ImYiOiJuZXR3b3JrIiwib3AiOiJpbiIsInYiOlsidG9yIl19XX0&preset=all)**

**Build with this:** [Monitor Tor, I2P and FIPS relays](https://docs.nostr.watch/dev/run/networks)
