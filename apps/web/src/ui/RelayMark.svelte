<script lang="ts">
  // A relay's marker: its own icon when the build copied one (scripts/relay-media.ts, same-origin WebP), else the
  // identicon in the relay's colour. A copy that fails to load falls back to the identicon.
  import RelayIdent from './RelayIdent.svelte'

  let { url, icon = null, cls = 'ident' }: { url: string; icon?: string | null; cls?: string } = $props()
  let failed = $state(false)
  $effect(() => {
    void icon
    failed = false
  })
</script>

{#if icon && !failed}
  <img
    class="{cls} relay-icon"
    src={icon}
    alt=""
    width="14"
    height="14"
    loading="lazy"
    decoding="async"
    draggable="false"
    onerror={() => (failed = true)}
  />
{:else}
  <RelayIdent {url} {cls} />
{/if}
