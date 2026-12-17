<script lang="ts">
  import { onMount } from 'svelte'
  import { resolveFallback, type FallbackTarget } from './relay-models'
  import Nip11Live from './Nip11Live.svelte'

  /**
   * /relays/_/ and the 404 page for relay paths not in the snapshot. Reads the
   * visitor's location, canonicalises it through the relay-path codec (never
   * echoing raw input), and loads what it can live in the browser.
   */
  let target: FallbackTarget | null = $state(null)

  onMount(() => {
    const params = new URLSearchParams(location.search)
    const fromQuery = params.get('relay')
    const path = fromQuery && fromQuery.startsWith('/relays/') ? fromQuery : location.pathname
    target = resolveFallback(path)
  })
</script>

<div class="fallback-live" data-fallback={target ? (target.ok ? 'ok' : target.reason) : 'pending'}>
  {#if !target}
    <p class="muted">resolving…</p>
  {:else if !target.ok}
    <p class="muted">
      {target.reason === 'blocked'
        ? 'Local and private network relays are not looked up.'
        : target.reason === 'invalid'
          ? "That isn't a valid relay address."
          : 'No relay was given.'}
      <a href="/relays/">Browse all relays</a>
    </p>
  {:else}
    <p>
      <code>{target.url}</code> isn't in the current snapshot, so it hasn't been observed by the monitors recently.
      Live details:
    </p>
    <Nip11Live url={target.url} />
  {/if}
</div>
