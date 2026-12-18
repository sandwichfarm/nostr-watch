# monitor-globe

The geo-located NIP-66 monitors on a 3D globe or a flat map. Pick monitors and their relay reports fly out to where
each places the relay. It replaces [`monitor-map`](../monitor-map/), which is deprecated.

- **Projection:** `globe` or `flat`. The flat map is the globe's own surface unrolled (equirectangular, or plate
  carrée, the map a sphere's longitude/latitude grid lies flat in), so the lines, arcs, beacons and fibre network are
  the same objects in both, and switching unrolls one into the other. Reduced motion switches at once.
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
| `projection` | `globe`, `flat` |
| `mode`, `cycle` | `one`, `many`, `cycle`; 3–120 seconds (the panel shows it only in cycle mode) |
| `monitors` | monitors to start with: npub or hex, comma-separated |
| `relays-list` | `show`, `hide`: the list on the right |
| `toolbar`, `legend`, `texture`, `controls`, `paused` | booleans: the toolbar, the key, the scanlines, the panel open, start paused |
| `zoom`, `rotation`, `animation`, `flight`, `cooldown`, `pointSize`, `glow`, `mesh`, `borders` | the globe controls |
| `layer` | `monitor` (reports, the default), `relays` (every placed relay), `relay` (the one in `relay`), `monitors` (every located monitor), `reach` (the relays the `monitors` reported, or the host's `places`) |
| `relay`, `places`, `marker`, `tint` | for those layers, as in monitor-map |
| `indexers` | the relays monitor profiles are read from |

**From monitor-map:** its settings have the same names and values here. Add `projection: flat`, `rotation: 0` for a still
map, and `relays-list: hide`.

## Using the map

- **Zoom and pan:** drag to pan, the wheel to zoom (on the flat map about the pointer: the place under it stays put;
  the globe zooms about its centre), double-click empty map to zoom in there, or the `+` `−` `⟲` buttons at the left
  edge (hidden in a tiny frame). Zoom stays between 0.5× and 6×; latitude stops at the map's edge and longitude wraps
  round. Reset goes back to the view a fitted layer (`relay`, `reach`) chose, else the whole world.
- **Groups:** on the relays, relay, reach and monitors layers, markers closer than about 26 px merge into one with a
  count; they split as you zoom in (the level changes near 0.84×, 1.7× and 3.4×); the dots of a group are drawn as its badge. Clicking a group zooms in until it splits; a group
  whose members share one place lists them (each relay opens `relay`; Escape closes the list and the map has focus
  again). The reports layer's beacons never group: a click picks a monitor.
- **Tooltips:** on hover and on the keyboard's marker, above it, below or beside it, always inside the frame.
- **Keyboard:** the map is one tab stop. Arrows move to the nearest marker that way (the first press from the centre;
  with none that way they pan), Shift+arrows pan a quarter of the frame, `+`/`=` and `−`/`_` zoom (about the focused
  marker on the flat map), `0` resets, Enter or Space opens the focused marker (a relay opens `relay`; a beacon on the
  reports layer is picked; a group zooms in or lists), Escape closes the list or lets go of the marker. The globe holds
  still while a marker is focused; a screen reader hears the marker's name and state.
- **Seen live:** a relay gets a ring once a 30166 for it arrives while the napplet is open (the history it starts with
  never counts), on the relay layers and on the reports layer where its report lands.
- **Monitors layer:** each monitor's ring says how often it announces it checks (solid ≤15 min, dashed ≤1 h, dotted
  less often, faint: no `frequency`), and a monitor that publishes while the napplet is open gets an outer ring.
- A monitor marker on the layers other than reports opens nothing: `monitor` links to monitor-globe, and links go
  one way (kit/registry.ts).
- Reduced motion: no glide, no unrolling, no ping on a new ring; zoom and pan are always instant.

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
