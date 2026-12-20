# monitor-globe

The geo-located NIP-66 monitors on a 3D globe or a flat map. Pick monitors and their relay reports fly out to where
each places the relay. It replaces [`monitor-map`](../monitor-map/README.md), which is deprecated.

- **Projection:** `globe` or `flat`. The flat map is the globe's own surface unrolled (equirectangular, or plate
  carrée, the map a sphere's longitude/latitude grid lies flat in), so the lines, arcs, beacons and fibre network are
  the same objects in both, and switching unrolls one into the other. Reduced motion switches at once.
  The flat map has no edge: it always fills the frame, stops with a pole at the frame's top or bottom, and repeats east
  and west without end, so a report that flies over one side comes in on the other.
- **Modes:** `one` monitor; `many`, each in its own colour, never fewer than one; `cycle`, each active monitor in turn,
  eastward, every `cycle` seconds. Pause stops the turning, the reports and the cycling.
- **Monitors:** click a beacon, or the monitor in the toolbar for a list of them. Hover for names; click a relay to open it.
- **Domains:** requires `storage`, `intent`, `outbox`; optional `theme`, `config`, `relay`, `common`, `resource`.

## What is remembered, and settings

Every setting, the selected monitors, where the globe was left, its zoom, pause and the open controls are kept with
NAP-STORAGE. For each setting, in order:

1. what the user set, here or in the shell's settings while the napplet runs. Only this is remembered.
2. what the shell starts the napplet with (the first NAP-CONFIG push)
3. the default

So a host can start it as it likes without undoing what the user did. A value changed in the shell while the napplet is
closed counts as 2.

| Setting (NAP-CONFIG, draft, napplet/naps PR #14 @ bed9cb5) | Values |
| --- | --- |
| `projection` | `globe` (the default), `flat` |
| `mode`, `cycle` | `cycle` (the default), `one`, `many`; 3–120 seconds (the panel shows it only in cycle mode) |
| `monitors` | monitors to start with: npub or hex, comma-separated |
| `relays-list` | `hide` (the default), `show`: the list on the right |
| `toolbar`, `legend`, `texture`, `controls`, `paused` | booleans: the toolbar, the key, the scanlines, the panel open, start paused |
| `zoom`, `rotation`, `animation`, `flight`, `cooldown`, `pointSize`, `glow`, `mesh`, `borders` | the globe controls |
| `layer` | `monitor` (reports, the default), `relays` (every placed relay), `relay` (the one in `relay`), `monitors` (every located monitor), `reach` (the relays the `monitors` reported, or the host's `places`) |
| `relay`, `places`, `marker`, `tint` | for those layers, as in monitor-map |
| `indexers` | the relays monitor profiles are read from |

**From monitor-map:** its settings have the same names and values here. Add `projection: flat`, `rotation: 0` for a still
map, and `relays-list: hide`.

## Intent

`napplet:monitor-globe/open`, every parameter optional:

| Parameter | |
| --- | --- |
| `monitor` | hex, npub or nprofile. Shown and centred; in many mode it joins the others, in cycle mode the cycling stops. |
| `monitors` | several, comma-separated: shown together (many mode) |
| `relay` | a ws(s) URL: that relay and the monitors that reported it |
| `layer`, `mode`, `cycle`, `projection`, `animation`, `zoom`, `relays-list` | the settings above |

Requests that arrive while it loads are kept and done in order. What it can't do (an unknown monitor, a bad value) changes
nothing and is said; the rest of the request still applies. What an intent sets is remembered like a click.
