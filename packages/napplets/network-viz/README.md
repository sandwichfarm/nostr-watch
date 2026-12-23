# network-viz

[Live](https://nostr.watch/live) as a read-only network visualization. Its name and archetype are both `network-viz`. The shell can open it with `napplet:network-viz/open`.

Drag or zoom the globe, switch to the map, or follow the automatic programme. Select a relay to pause on its routes. Overview pauses the cycle until you press play. Sound starts muted. On narrow frames the active report sits below the globe. At 200 × 160 the view keeps the current subject, a focused relay or an overview total, and the scene controls.

## How reports become scenes

- **Operator Spotlight** groups kind 30166 checks by relay operator. The traces use reporting monitors' colors and the table shows median open times.
- **Monitor Sweep** follows one reporting monitor at a time. Fibre pulses use the individual round-trip times.
- **New Relays** collects kind 1066 `O=init` reports. New arrivals also launch shooting stars over the current scene.
- **Relay Updates** groups kind 1066 `C` changes and compares the reported values.
- **New Versions** tracks the first observation of a software family and version after startup, relative to what this instance has seen.

The shell reads a single named telemetry index, initially `wss://relay.nostr.watch`. Independent subscriptions keep kind 10166 monitor locations, 30166 checks and 1066 changes from competing for the same history limit. The bounded startup window includes up to a day of checks for the overview, replay and software baseline. Only the most recent five minutes enter playback by default. Counts describe the reports available through this index and the selected monitors. They can differ from the website's aggregate.

Overview fills quiet periods and returns between busy scenes. Empty scenes stay available for manual replay. Satellites represent unlocated monitors, unlocated relays and private networks including Tor, I2P and FIPS.

## Shell capabilities

| Domain | How the napplet uses it |
| --- | --- |
| [NAP-RELAY](https://github.com/napplet/naps/pull/2) · `9f30b35` | Required. The named index carries reports from many authors. The shell handles relay transport and event verification. |
| [NAP-COMMON](https://github.com/napplet/naps/pull/67) · `8cd0eae` | Optional public profile lookup for the current operator or monitor. Falls back to a city or short public key. |
| [NAP-RESOURCE](https://github.com/napplet/naps/pull/80) · `ae5b9c6` | Optional image bytes for HTTPS profile photos. Temporary object URLs are revoked on replacement and teardown. An identicon works offline. |
| [NAP-THEME](https://github.com/napplet/naps/blob/005a70f/naps/NAP-THEME.md) · `005a70f` | Optional shell colors. The house palette follows the system scheme otherwise. |
| [NAP-STORAGE](https://github.com/napplet/naps/pull/3) · `4f4cf0c` | Optional `network-viz.preferences` and `network-viz.zoom` keys. Controls work in memory without storage. |
| [NAP-CONFIG](https://github.com/napplet/naps/pull/14) · `bed9cb5` | Optional source, monitor public keys, projection, traces, timing, motion and sound settings. Initial shell defaults yield to saved choices. Subsequent edits in either interface take effect immediately. |
| [NAP-KEYS](https://github.com/napplet/naps/pull/9) · `f3292a1` | Optional remappable shortcuts for playback, scenes, camera, audio and preferences. All actions have pointer controls. |

Preferences → Source and monitors accepts one secure relay URL and an optional list of hexadecimal monitor keys. Leave the list empty for all monitors. Use Reconnect to restart the feed if the host closes a subscription.

## Sharing and verification

The napplet imports the [Live modules](../../../apps/web/src/watch) for event interpretation, presentation, queueing, pacing, globe and map rendering, satellites, shooting stars and audio. It also bundles the website's Geist fonts. A scoped Vite transform adapts the renderer's three synchronous zoom accesses to the in-memory NAP-STORAGE adapter. It fails the build if that integration point changes.

Site navigation, sign-in, social reactions, payments and the website's snapshot and connection infrastructure stay outside this napplet. The artifact has no signer, publishing path, direct asset requests or browser persistence.

After the [workspace setup](../README.md#working-on-them), run these from `packages/napplets`.

```sh
pnpm build network-viz
pnpm check
pnpm test
pnpm e2e network-viz
NAPPLETS=network-viz pnpm frames
pnpm conformance
```

The browser tests load the single-file build inside a Kehto frame. They cover relay-only operation, incoming events, optional capabilities, configuration pushes and restoring preferences after reload. The frame suite captures dark and light screenshots at four sizes.
