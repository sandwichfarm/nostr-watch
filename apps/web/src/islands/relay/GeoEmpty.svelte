<script lang="ts">
  import { GEO_HOW, GEO_WHY, geoCoverage, geoSummary, type GeoPoint } from './relay-models'

  // No location: a neutral collapsible, never an empty map (note #22; mockups js/charts.js › geoBlock).
  // Renders nothing when every point is located; the map itself is drawn elsewhere.
  let { points, noun = 'relays' }: { points: Array<Partial<GeoPoint> | null>; noun?: string } = $props()
  const coverage = $derived(geoCoverage(points))
  // "location · …": the label part in the label face, the rest muted
  const rest = $derived(geoSummary(coverage, noun).replace(/^location/, ''))
</script>

{#if coverage.kind !== 'all'}
  <details class="geo-empty" data-geo={coverage.kind} data-reveal="card">
    <summary
      >{#if coverage.kind === 'none'}<span class="px-label">location</span>{/if}<span class="muted"
        >{rest}</span
      ></summary
    >
    <div class="geo-why">
      <p>Why a location can be missing:</p>
      <ul>
        {#each GEO_WHY as line (line)}<li>{line}</li>{/each}
      </ul>
      <p>How an operator can help:</p>
      <ul>
        {#each GEO_HOW as line (line)}<li>{line}</li>{/each}
      </ul>
    </div>
  </details>
{/if}
