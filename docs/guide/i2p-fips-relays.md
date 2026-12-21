---
title: Find Nostr I2P and FIPS relays
description: Find a Nostr I2P relay or a FIPS relay on nostr.watch and check which ones are online.
---

# Find Nostr I2P and FIPS relays

Besides [Tor](./tor-relays.md), nostr.watch lists relays on two other private networks. A Nostr I2P relay has an address ending in `.i2p`. A FIPS relay has an address ending in `.fips`, on the [Free Internetworking Peering System](https://fips.network/). Both lists are short, so check every entry.

## I2P relays

The I2P link at the end of this page selects the **i2p** preset. The filter bar shows **network is any of i2p** and **state is any of online**, so the list holds only I2P relays that monitors can reach now.

![The relays table with the i2p preset selected, listing online .i2p relays with their open times](/img/i2p-relays-light.png#light)
![The relays table with the i2p preset selected, listing online .i2p relays with their open times](/img/i2p-relays-dark.png#dark)

Open times of several seconds are common on these networks. To see I2P relays that are down too, press **×** on **state is any of online**.

## FIPS relays

**[Open FIPS relays →](https://nostr.watch/relays/?preset=fips)**

This selects the **fips** preset, with the rules **network is any of fips** and **state is any of online**. Press **×** on **state is any of online** to see FIPS relays that are down too.

## Before you add one

- Your device has to be connected to that network. An `.i2p` or `.fips` address won't connect from the regular internet.
- Few monitors cover these networks, so the **seen** column (monitors with a current report) is often low. On the **monitors** page, the **networks** column shows which monitors test `i2p` and `fips`.
- With one monitor, one bad check can drop a relay from these lists. If a relay you expect is missing, remove **state is any of online**, then open the relay's **checks** tab to see which monitor reported it, and when.

**[Open I2P relays →](https://nostr.watch/relays/?preset=i2p)**

**Read the specification:** [Networks and relay URLs](https://docs.nostr.watch/protocol/reference/networks-urls)
