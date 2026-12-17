<script lang="ts">
  import Collapsible from '../../ui/Collapsible.svelte'
  import { GEO_HOW, GEO_WHY, geoCoverage, geoSummary, type GeoPoint } from './relay-models'

  /** Renders nothing when every point is located; the map itself is drawn elsewhere. */
  let { points, noun = 'relays' }: { points: Array<Partial<GeoPoint> | null>; noun?: string } = $props()
  const coverage = $derived(geoCoverage(points))
</script>

{#if coverage.kind !== 'all'}
  <div class="geo-empty" data-geo={coverage.kind}>
    <Collapsible summary={geoSummary(coverage, noun)}>
      <p>Why a location can be missing:</p>
      <ul>
        {#each GEO_WHY as line (line)}<li>{line}</li>{/each}
      </ul>
      <p>How an operator can help:</p>
      <ul>
        {#each GEO_HOW as line (line)}<li>{line}</li>{/each}
      </ul>
    </Collapsible>
  </div>
{/if}
