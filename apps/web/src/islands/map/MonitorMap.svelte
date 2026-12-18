<script lang="ts">
  // The monitors page's map view (lazy chunk; MonitorsView imports it on demand): every located monitor as a
  // square in its schedule state, grouped by zoom, a ring on the active ones (on schedule), and "in use" in the
  // tooltip for the monitors the live view reads.
  import MapView from './MapView.svelte'
  import { monitorPoints, type MonitorLike } from './points.ts'
  import type { MonitorState } from '../../domain/monitor-view.ts'

  let {
    rows,
    at,
    used = new Set(),
    state,
  }: {
    rows: readonly MonitorLike[]
    /** when schedules are judged (unix seconds) */
    at: number
    used?: ReadonlySet<string>
    /** the page's own judgement of a monitor (default: domain/monitor-view.ts › monitorState) */
    state?: (m: MonitorLike) => MonitorState
  } = $props()

  const points = $derived(monitorPoints(rows, at, used, state))
</script>

<MapView
  {points}
  label="map of the NIP-66 monitors that publish a location"
  nouns={{ monitor: ['monitor', 'monitors'] }}
  order={['online', 'stale', 'offline', 'dead']}
  clsLabel={{ online: 'on schedule', stale: 'behind', offline: 'overdue', dead: 'silent' }}
  seenLabel="active"
  testid="monitors-map"
  byState
/>
