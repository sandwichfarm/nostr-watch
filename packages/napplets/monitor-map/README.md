# monitor-map

> **Deprecated.** [`monitor-globe`](../monitor-globe/README.md) does all of this, with a flat projection and the same settings
> (see "From monitor-map" in its README). This one stays published for hosts that still load it, and gets no new features.

A flat-map sibling of [`monitor-globe`](../monitor-globe/README.md): an equirectangular world map (84°N–58°S) with the
active, geo-located NIP-66 monitors as cells. Pick a monitor and its relay reports ping out to where it places
each relay; a ping takes the report's open RTT (clamped to 260–1400 ms) and lands with a short cell decay.
Hover for a tooltip, click a monitor to select it (remembered with NAP-STORAGE), click a relay to open it
(`napplet:relay/open?url=…`). Reduced motion draws still lines.

- **Domains:** requires `outbox`, `storage`; optional `theme`, `intent`, `relay`, `common`, `config`. No signer
  and no network outside the shell.
- **Settings (NAP-CONFIG, draft, napplet/naps PR #14 @ bed9cb5):** `layer` (`monitor`, the default above, or
  `relays`: every relay a monitor places, in its own nostr.watch colour, offline ones faint, with every active
  monitor as a cyan square, on the whole world at 2:1 and without animation; or `relay`: the one relay named by
  the `relay` setting, a ws(s) url, in its colour with the located monitors that reported it, the map fitted to
  them; `monitors`, comma-separated hex pubkeys, adds monitors the host knows reported it; or `monitors`: every
  monitor that publishes a location, active or not, with no relays, on the whole world at 2:1, limited to the
  `monitors` setting when it is given; or `reach`: the relays the monitors named by the `monitors` setting placed,
  in their colours, with those monitors, the map fitted to them; with `places`, the host's own snapshot instead:
  space-separated `lat,lon,o|s|x,wss://relay` entries for relays (online, stale, offline) and `lat,lon,m,<hex>`
  for monitors, so the map plots what the host page says; with `places` and no `monitors`, just those relays,
  fitted, as an operator's location map), `marker` (the monitor cells' `#rrggbb` on the
  relays-style layers), and `toolbar`, `legend` and `texture` (the
  scanlines), all on by default. Without `config` the defaults
  apply.
- **Snapshots:** when nothing loaded is recent enough for any monitor to count as active (a shell serving an
  hours-old snapshot), activity and relay liveness are judged as of the newest event instead of now.
- **Intent:** `napplet:monitor-map/open?monitor=<hex pubkey>` selects that monitor.
- **Reuse:** the same artifact loads in any NIP-5D shell and in the nostr.watch site's monitors panel, where it
  can be switched with `monitor-globe`.

Build, test and publish it like the other napplets (see the package README): `pnpm build`, `pnpm test`,
`pnpm e2e`, `pnpm conformance`.
