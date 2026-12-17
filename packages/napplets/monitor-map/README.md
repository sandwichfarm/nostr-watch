# monitor-map

A flat-map sibling of [`monitor-globe`](../monitor-globe/): an equirectangular world map (84°N–58°S) with the
active, geo-located NIP-66 monitors as cells. Pick a monitor and its relay reports ping out to where it places
each relay; a ping takes the report's open RTT (clamped to 260–1400 ms) and lands with a short cell decay.
Hover for a tooltip, click a monitor to select it (remembered with NAP-STORAGE), click a relay to open it
(`napplet:relay/open?url=…`). Reduced motion draws still lines.

- **Domains:** requires `outbox`, `storage`; optional `theme`, `intent`, `relay`, `common`. No signer and no
  network outside the shell.
- **Intent:** `napplet:monitor-map/open?monitor=<hex pubkey>` selects that monitor.
- **Reuse:** the same artifact loads in any NIP-5D shell and in the nostr.watch site's monitors panel, where it
  can be switched with `monitor-globe`.

Build, test and publish it like the other napplets (see the package README): `pnpm build`, `pnpm test`,
`pnpm e2e`, `pnpm conformance`.
