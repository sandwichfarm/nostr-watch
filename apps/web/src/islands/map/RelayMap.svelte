<script lang="ts">
  // The relays page's map view (lazy chunk; RelaysView imports it on demand): the filtered relays in their own
  // colour, grouped by zoom, a ring on each relay a live report arrived for this visit, and the monitors the
  // live view reads as squares (their locations from /monitors/data.json, fetched once, optional).
  import { onMount } from 'svelte'
  import MapView from './MapView.svelte'
  import { monitorPoints, relayPoints, type RelayLike } from './points.ts'
  import { relayTintColor } from '../../domain/pastel.ts'
  import { toMonitorRows, type MonitorRow } from '../../table/others.ts'

  let {
    rows,
    seen,
    monitors = [],
    scheme = 'dark',
    tint = true,
  }: {
    rows: readonly RelayLike[]
    /** relay keys a live report arrived for (a reactive set: the ring and its ping follow it) */
    seen: ReadonlySet<string>
    /** the monitors the live view reads (hex pubkeys) */
    monitors?: readonly string[]
    scheme?: 'dark' | 'light'
    tint?: boolean
  } = $props()

  let mons: MonitorRow[] = $state([])
  onMount(() => {
    let alive = true
    fetch('/monitors/data.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { data?: unknown } | null) => {
        if (alive && b) mons = toMonitorRows(b.data)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  })

  const now = Date.now()
  const used = $derived(new Set(monitors))
  const points = $derived([
    ...relayPoints(rows, seen, (url) => (tint ? relayTintColor(url, scheme) : null), now),
    // the monitors in use, without a ring: here the ring means a relay seen live
    ...monitorPoints(
      mons.filter((m) => used.has(m.pubkey)),
      now / 1000,
      used,
    ).map((p) => ({ ...p, seen: false })),
  ])
</script>

<MapView
  {points}
  label="map of the relays in this view and the monitors in use"
  nouns={{ relay: ['relay', 'relays'], monitor: ['monitor', 'monitors'] }}
  order={['online', 'stale', 'offline', 'dead']}
  clsLabel={{ dead: 'silent' }}
  seenLabel="seen live"
  testid="relays-map"
/>
