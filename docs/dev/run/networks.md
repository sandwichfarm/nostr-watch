---
title: Monitor Tor, I2P and FIPS relays
description: Configure relaymon to check .onion, .i2p and .fips relays, and what each network needs from the host or container.
---

# Monitor Tor, I2P and FIPS relays

List the networks in `relaymon.networks`. relaymon only checks relays on networks in that list.

```yaml
relaymon:
  networks:
    - clearnet
    - tor
    - i2p
    - fips
```

Valid values are `clearnet`, `tor`, `i2p`, `lokinet` and `fips`. Some sample files write `i2pd`, which fails validation with `Invalid network type: "i2pd"`.

relaymon doesn't start or configure Tor, I2P or FIPS. It opens ordinary WebSocket and HTTP connections, so each network must already be reachable from where relaymon runs. Your monitor announces the networks it covers in its kind 10166 event as `n` tags.

## Tor and I2P

The easiest route is the multinet [Docker stack](./docker.md). It runs three containers on one bridge network:

- `relaymon` in multinet mode, which sends `.onion` and `.i2p` connections through a proxy inside the container to the other two
- `tor-proxy`, a Tor daemon with a SOCKS proxy on port 9050
- `i2pd`, an I2P router

Tor and I2P take a while to connect after startup. The container waits up to 180 seconds for Tor and 300 seconds for I2P (`TOR_BOOTSTRAP_TIMEOUT`, `I2P_BOOTSTRAP_TIMEOUT`). Set `REQUIRE_NETWORK_CONNECTIVITY=true` to refuse to start if they don't come up.

Outside Docker, relaymon needs a transparent proxy that routes `.onion` and `.i2p` traffic for it.

## FIPS

[FIPS](https://fips.network/) relays have hostnames ending in `.fips`, usually `<npub>.fips`. The host must already resolve `.fips` names and route IPv6 traffic into the mesh. relaymon doesn't need a FIPS-specific proxy.

In a container, check DNS and IPv6 routing from inside the container's own network namespace. The host being connected doesn't mean the container is.

To add a FIPS relay by hand, use the `config` seed source:

```yaml
relaymon:
  networks: [clearnet, fips]
  seed:
    sources: [config]
    options:
      config:
        - ws://<npub>.fips:7777
```

Ports, paths, uppercase hostnames and a trailing root dot are accepted. relaymon doesn't send `.fips` names to public DNS-over-HTTPS or geolocation services, so the DNS check reports that the public lookup was skipped. FIPS doesn't make a monitor or relay anonymous.

To find FIPS relays automatically, [trawler](./trawler.md) records `<npub>.fips` URLs it finds in relay lists, if `fips` is in its `allowedNetworks`.

## What other monitors cover

On 20 December 2026, nostr.watch listed 251 Tor relays, 7 I2P relays and 4 FIPS relays, and no monitor reported a Lokinet relay. See the current lists:

- [Tor relays](https://nostr.watch/relays/?f=eyJtb2RlIjoiYW5kIiwiaXRlbXMiOlt7ImYiOiJuZXR3b3JrIiwib3AiOiJpbiIsInYiOlsidG9yIl19XX0&preset=all)
- [I2P relays](https://nostr.watch/relays/?f=eyJtb2RlIjoiYW5kIiwiaXRlbXMiOlt7ImYiOiJuZXR3b3JrIiwib3AiOiJpbiIsInYiOlsiaTJwIl19XX0&preset=all)
- [FIPS relays](https://nostr.watch/relays/?f=eyJtb2RlIjoiYW5kIiwiaXRlbXMiOlt7ImYiOiJuZXR3b3JrIiwib3AiOiJpbiIsInYiOlsiZmlwcyJdfV19&preset=all)

**Find relays as a user:** [Find Tor relays](https://docs.nostr.watch/guide/tor-relays) and [I2P and FIPS relays](https://docs.nostr.watch/guide/i2p-fips-relays).

**Read the specification:** [Networks and relay URLs](https://docs.nostr.watch/protocol/reference/networks-urls).
