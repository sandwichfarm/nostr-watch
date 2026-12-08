# nostr.watch napplets: ideation

Step 1 of the napplets workflow (ideate, mock up, implement). This document lists the napplets,
their archetypes and intents, and the build order that follows from how they link.

## Data: what the napplets read

The napplets read only NIP-66 events, through NAP-OUTBOX (`outbox.query` / `outbox.subscribe`). They pass the
nostr.watch NIP-66 relays (`wss://relay.nostr.watch`, `wss://relaypag.es`, `wss://monitorlizard.nostr1.com`)
as `relays` hints. None of them opens a relay directly.

Monitor profiles are the one exception (added after the first round, at the user's request). A monitor's kind 0
does not live on the NIP-66 relays: it lives on indexer relays, and the user chooses which ones (the `indexers`
setting, default `wss://purplepag.es`, `wss://relay.primal.net`, `wss://relay.damus.io`). NAP-OUTBOX cannot be
told to ask a particular relay (its `relays` are hints the shell may ignore), so profiles use the NAP-RELAY escape
hatch: one `relay.subscribe` for kind 0 per indexer, each named with `options.relay` and closed on EOSE or after
6s (kit/profiles.ts). Pubkeys the indexers don't resolve, and every pubkey in a shell that gives `common` but not
`relay`, are then looked up with NAP-COMMON's `common.getProfile`, which uses the shell's own relays. Photos come
through NAP-RESOURCE as bytes. All three are optional: without them a monitor shows its short npub and an identicon.

A monitor is *active* when its newest event of any kind (10166, 30166, 1066) is within twice its announced
frequency (an hour when it announces none). The globes and the monitor picker offer only active monitors;
monitor-list hides the rest behind an "inactive" chip (kit/activity.ts). In the fixtures 11 of 46 monitors are
active, 9 of them with geo.

A sample pulled from `wss://relay.nostr.watch` on 2026-12-08 shows what the events carry:

| Kind | Sample | Fields the napplets use |
| --- | --- | --- |
| 10166 monitor announcement | 87 events, 46 monitors | `frequency`, `c` checks, `n` networks, `timeout`, `g` geohash (20 of 46 monitors), `l` ISO-3166-1 / countryName / cityName |
| 30166 relay status | 800 events, 13 monitors | `d` url, `n`, `rtt-open/read/write`, `R` requirements, `N` NIPs, `s` software, `p` operator, `g` geohash (792 of 800), `l` host.isp / host.as / host.asn / countryCode / countryName / dns.ipv4 / nip11.version / ISO-639-1 |
| 1066 relay status delta | 100 events, 1 monitor | `r`, `T`, `rtt-open`: the live "report" stream for globe 1 and the churn timeline |

Only monitors that publish `g` appear on the globes. Relays are placed by their own 30166 `g`, which is where
*that monitor* thinks the relay is.

## Domains

| Domain | Globes | Tables | Vis | Why |
| --- | --- | --- | --- | --- |
| `outbox` | R | R | R | The data. The user's brief leaves it out, but the globes can't show anything without it. |
| `relay` | O | O | O | Only in the napplets that show monitors: their profiles (kind 0) from the user's indexer relays, each named with `options.relay`. Never used for NIP-66 data. |
| `resource` | O | O | O | Only in the napplets that show monitors: profile photo bytes, shown as `blob:` images. |
| `storage` | R | O | O | The globes keep their selections and parameters (required by the brief). Tables and charts keep sort order and filters. |
| `intent` | R | O | O | The globes are required to have it (brief). Tables and charts link out with it, and their links hide when it is absent. |
| `config` | O | O | O | Globe parameters set from the shell, mirroring the in-napplet controls, and the `indexers` list in every napplet that shows monitors (merged into the globes' schema). |
| `theme` | O | O | O | The whole surface follows the shell's theme, falling back to a cypherpunk dark/light palette. |

## Napplets

All archetype names are generic (`relay`, `monitor`), not the brand. Nothing relay- or monitor-shaped exists on
archetypes.napplet.run yet, so these names set the precedent. Query values in an intent URI are text, so lists
are comma-joined (`monitors=<hex>,<hex>`).

### Globes (3D)

| # | Dir / `d` | `z` | `i` (params) | Links out |
| --- | --- | --- | --- | --- |
| G1 | `report-globe` | `report-globe` | `napplet:report-globe/open` (`monitors`) | relay |
| G2 | `monitor-globe` | `monitor-globe` | `napplet:monitor-globe/open` (`monitor`) | relay |

- **Shared globe core (kit):** a mesh/wireframe sphere with country outlines from bundled geometry (no fetch). It
  rotates slowly and has a cypherpunk palette (phosphor green/cyan on black, scanline/glow), built on three.js.
  Controls in a collapsible GUI panel: rotation speed, point cooldown/fade, point size, glow, graticule, networks
  shown, and selected monitors. Every control is also a NAP-CONFIG key, and the state persists through NAP-STORAGE.
- **G1 (reports):** each incoming 1066/30166 report flashes a point at the relay's geohash, which fades over the
  cooldown. Source monitors default to all geo-capable monitors. When `report-globe/open?monitors=` arrives and a
  local selection exists, the napplet prompts *Enable these monitors* (replace) / *Add to current selection* /
  *Ignore*. With no local selection, the incoming list is applied.
- **G2 (monitors):** monitors with `g` are beacons. Clicking one selects it, and its 30166 reports fire as
  projectiles that leave the monitor on a great-circle arc and land at the reported relay geohash, leaving an
  impact ring. A side list shows the reports; clicking one opens `relay`.

### Data tables (shared table kit)

| # | Dir / `d` | `z` | `i` (params) | Links out |
| --- | --- | --- | --- | --- |
| T1 | `monitor-list` | `monitor-list` | `napplet:monitor-list/open` (`network`) | monitor, report-globe, monitor-globe, relay-list |
| T2 | `relay-list` | `relay-list` | `napplet:relay-list/open` (`network`, `software`, `isp`, `country`, `nip`, `monitor`) | relay |
| T3 | `relay-software` | `relay-software` | `napplet:relay-software/open` (`network`) | relay-list?software= |
| T4 | `relay-isp` | `relay-isp` | `napplet:relay-isp/open` (`network`, `country`) | relay-list?isp= |
| T5 | `relay-geo` | `relay-geo` | `napplet:relay-geo/open` (`network`) | relay-list?country= |

The table kit has one `DataTable` component (columns, sort, text filter, virtual rows, compact density, keyboard
navigation), one `aggregate()` helper for the group-by tables (T3 to T5: count,
online share, median RTT, top values), and one `linkCell()` that renders an intent link only when `intent` is present.

### Stats and data visualisation: ideas

High level, the whole network:

| # | Dir / `z` | What it shows | Params | Links out |
| --- | --- | --- | --- | --- |
| V1 | `network-pulse` | KPI tiles: relays by network, active monitors, median RTT, NIP-11 coverage, a report-rate sparkline from the live 1066 stream | — | every napplet (the hub) |
| V2 | `relay-latency` | RTT distribution as a histogram and CDF for open/read/write, split by network or by monitor region | `network`, `monitor` | relay-list |
| V3 | `nip-adoption` | NIP support prevalence (bars), sorted, with a "relays supporting this NIP" drill-down | `network` | relay-list?nip= |
| V4 | `relay-hosting` | Centralisation: share of relays per ISP/ASN as a treemap, HHI concentration index, top-N dependency ("x% of relays run on Cloudflare") | `network` | relay-list?isp= |
| V5 | `relay-policy` | Access policy from `R` tags: auth, payment, restricted writes, PoW as stacked bars by software and network | `network` | relay-list |
| V6 | `monitor-consensus` | Monitor agreement on relays several monitors watch: an agreement matrix, plus a latency heatmap of monitor region × relay region ("how far is the network from where?") | `network` | monitor, relay |
| V7 | `relay-churn` | A timeline of 1066 deltas: relays going up and down, RTT shifts, changes per hour | `network` | relay |

Low level, one entity:

| # | Dir / `z` | What it shows | Params | Links out |
| --- | --- | --- | --- | --- |
| V8 | `relay` | One relay's vitals: RTT per monitor (bars, coloured by monitor region), RTT sparkline from deltas, NIPs, software and version, ISP/AS, mini location, requirements, NIP-11 summary | `url` | — (the sink) |
| V9 | `monitor` | One monitor's profile: checks, cadence and timeouts, freshness (last announcement and last report against its frequency), its RTT distribution, relays it covers | `pubkey` | relay, relay-list?monitor=, report-globe, monitor-globe |

Considered and dropped: a language map (ISO-639-1 appears on 19 of 800 relays, too sparse) and a software
version tree (it folds into T3 as a column).

## Build order (navigation is unidirectional)

The build script sorts the link graph topologically so that every napplet is built after the napplets it links
to. A link is an `intent.open` with a `handlerHint` naming the target's `35129:<pubkey>:<d>` coordinate. A link
that would close a cycle is a back-edge and is dropped:

Layers as `pnpm order` computes them from `kit/registry.ts`:

| Layer | Napplets |
| --- | --- |
| 0 | relay |
| 1 | relay-list, relay-churn, report-globe, monitor-globe |
| 2 | monitor, relay-software, relay-isp, relay-geo, relay-latency, nip-adoption, relay-hosting, relay-policy |
| 3 | monitor-list, monitor-consensus |
| 4 | network-pulse |

Back-edges dropped: relay → relay-list ("more relays like this"), and globe → monitor (monitor links to both globes, and the
side list in G2 links to `relay` instead).

## Repo layout (base PR)

```
packages/napplets/
  package.json, tsconfig.json, vitest.config.ts   one workspace package for every napplet
  kit/        data (NIP-66 parse, outbox queries, geohash), table, globe core, intent links, theme, vite helper
  harness/    test shell plus conformance for every napplet
  scripts/    build.ts (topological), icons.ts, new.ts, screenshots.ts
  template/   what `new` copies
  <name>/     one napplet: .napplet/config.yaml (bunker npub1nwatch3k…), vite.config.ts, src, icon.svg/png, tests
```

`packages/*` is added to `pnpm-workspace.yaml`.

## Decisions (approved 2026-12-08)

- All 16 napplets: 2 globes, 5 tables, 9 vis.
- Navigation stays strictly unidirectional, built in topological order (hints are coordinates, so this is for simplicity, not correctness).
- Globes: `R` storage, intent, outbox; `O` theme, config.
