---
title: Docker stacks
description: Run relaymon, and optionally trawler, Tor, I2P or a VPN, from the ready-made Docker Compose stacks in apps/docker-stacks.
---

# Docker stacks

Each folder in `apps/docker-stacks` is a complete Compose project. Copy the example config, add your key, and start it.

```bash
cd nostr-watch/apps/docker-stacks/relaymon-clearnet
cp config.yaml.example config.yaml
echo "RELAYMON_NSEC=<your nsec or hex key>" > .env
docker compose up -d
docker compose logs -f
```

You need Docker Engine 24 or later with Compose v2 (`docker compose`, not `docker-compose`).

The stack READMEs say to `cp .env.example .env`, but the `relaymon-clearnet`, `relaymon-multinet` and `relaymon-vpn` folders have no `.env.example`. Create `.env` yourself, as above. The compose file mounts it into the container, so it must exist before you start.

## Stacks

| Folder | Containers | Use it for |
| --- | --- | --- |
| `relaymon-clearnet` | relaymon | Monitoring ordinary relays |
| `relaymon-multinet` | relaymon, tor-proxy, i2pd | Adding Tor and I2P relays |
| `relaymon-vpn` | gluetun, relaymon | Sending the monitor's traffic through a VPN |
| `trawler-relaymon-clearnet` | relaymon, trawler | Discovering relays and monitoring them |
| `trawler-relaymon-multinet` | relaymon, trawler, tor-proxy, i2pd | The same, with Tor and I2P |

All stacks use `nostrwatch/relaymon:latest` and, where included, `nostrwatch/trawler:latest`. The relaymon README also names `:clearnet` and `:multinet` tags. They aren't on Docker Hub. The mode comes from `RELAYMON_MODE` in the compose file instead.

## Files you edit

| Stack | Files |
| --- | --- |
| relaymon only | `.env` and `config.yaml` |
| trawler + relaymon | `relaymon.env`, `relaymon-config.yaml`, `trawler.env` and `trawler-config.yaml`, each from its `.example` |
| `relaymon-vpn` | Also `.env.gluetun`, with your VPN provider's settings. Its README mentions a `.env.gluetun.example`, which isn't in the folder. See the [Gluetun wiki](https://github.com/qdm12/gluetun-wiki) for the variables. |

Keep `RELAYMON_NSEC` in the `.env` file, never in `config.yaml`. For `config.yaml` keys, see [relaymon configuration](./relaymon-config.md).

The multinet examples list the network `i2pd`, which relaymon rejects. Change it to `i2p` before you start.

## Set in the compose files

| Variable | Value | Does |
| --- | --- | --- |
| `RELAYMON_MODE` | `clearnet` or `multinet` | Whether to start the Tor and I2P routing |
| `RELAYMON_CONFIG_PATH` | `/opt/config.yaml` | Config file inside the container |
| `RELAYMON_DB_PATH` | `/opt/data/relays.db` | relaymon's database inside the container |
| `RELAYMON_SKIP_PID_CHECK` | `true` | Needed in containers |

## Data

Every stack mounts `./data` to `/opt/data`. Back it up: relaymon's database holds the baseline it compares relay changes against. In the trawler stacks, `trawler.db` and relaymon's database sit side by side there, and relaymon reads `trawler.db` as a seed source.

## Multinet

After `docker compose up -d`, Tor and I2P need time to connect. Watch them with `docker compose logs -f tor-proxy i2pd`. See [Monitor Tor, I2P and FIPS](./networks.md) for the timeouts and the strict-start option.
