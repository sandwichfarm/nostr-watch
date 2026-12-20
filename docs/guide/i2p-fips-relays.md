---
title: Find Nostr I2P and FIPS relays
description: Find a Nostr I2P relay or a FIPS relay on nostr.watch and check which ones are online.
---

# Find Nostr I2P and FIPS relays

Besides [Tor](./tor-relays.md), nostr.watch lists relays on two other private networks. A Nostr I2P relay has an address ending in `.i2p`. A FIPS relay has an address ending in `.fips`, on the [Free Internetworking Peering System](https://fips.network/). Both lists are short, so check every entry.

## I2P relays

The I2P link at the end of this page opens the relays table with the filter **network is any of i2p** and the **all** preset, so offline relays show too.

![The relays table filtered to network is any of i2p, listing .i2p relays with their state and open times](/img/i2p-relays-light.png#light)
![The relays table filtered to network is any of i2p, listing .i2p relays with their state and open times](/img/i2p-relays-dark.png#dark)

Pick relays whose **state** is **online**. Open times of several seconds are common on these networks.

## FIPS relays

**[Open FIPS relays →](https://nostr.watch/relays/?f=eyJtb2RlIjoiYW5kIiwiaXRlbXMiOlt7ImYiOiJuZXR3b3JrIiwib3AiOiJpbiIsInYiOlsiZmlwcyJdfV19&preset=all)**

This opens the table with **network is any of fips**.

## Before you add one

- Your device has to be connected to that network. An `.i2p` or `.fips` address won't connect from the regular internet.
- Few monitors cover these networks, so the **seen** column (monitors with a current report) is often low. On the **monitors** page, the **networks** column shows which monitors test `i2p` and `fips`.
- With one monitor, one bad check can show a relay as offline. Open the relay's **checks** tab to see which monitor reported it, and when.

**[Open I2P relays →](https://nostr.watch/relays/?f=eyJtb2RlIjoiYW5kIiwiaXRlbXMiOlt7ImYiOiJuZXR3b3JrIiwib3AiOiJpbiIsInYiOlsiaTJwIl19XX0&preset=all)**

**Read the specification:** [Networks and relay URLs](https://docs.nostr.watch/protocol/reference/networks-urls)
