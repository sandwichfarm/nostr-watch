<script lang="ts">
  import Popover from '../Popover.svelte'
  import Drawer from '../Drawer.svelte'
  let { drawer = false }: { drawer?: boolean } = $props()
  // svelte-ignore state_referenced_locally
  let dOpen = $state(drawer)
</script>

<Popover label="sources"
  >{#snippet trigger()}via nip-66{/snippet}
  <p>source list</p></Popover
>
<button type="button" id="outside">outside</button>
<Drawer bind:open={dOpen} label="preferences"><p>prefs</p></Drawer>
<span id="dstate">{dOpen ? 'open' : 'closed'}</span>
