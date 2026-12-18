<script lang="ts">
  let {
    metric,
    max,
    overview = false,
  }: {
    metric: 'open' | 'read'
    max: number
    overview?: boolean
  } = $props()
</script>

<div class="mon-row" data-local-breakdown={metric} data-scale={Math.max(1, max)} hidden>
  <a href="/monitors/local/" class="ellipsis">local tests</a>
  <span class="bar"><i></i></span>
  <span class="num" data-local-ms></span>
  {#if overview}
    <span class="muted num" data-local-time></span>
  {:else}
    <span class="muted">{metric === 'read' ? 'first reply' : 'browser'}</span>
  {/if}
</div>
