<script lang="ts">
  import { MAX_COMPARE, compareHref, keepSelection } from '../compare/model.ts'
  import { bindSelection } from '../personal/list-action.ts'
  import UiIcon from '../../ui/UiIcon.svelte'

  let { selected, clear }: { selected: string[]; clear: () => void } = $props()
  const compareTo = $derived(selected.length <= MAX_COMPARE ? compareHref(selected) : null)
</script>

<div class="compare-bar" hidden={!selected.length}>
  <span class="sel-info" id="compare-why">
    {selected.length} selected{#if !compareTo}{' · '}{selected.length < 2
        ? 'select one more to compare'
        : selected.length > MAX_COMPARE
          ? `compare up to ${MAX_COMPARE}`
          : 'these addresses can’t be compared'}{/if}
  </span>
  {#if compareTo}
    <a class="btn" href={compareTo} onclick={() => keepSelection(selected)}>compare</a>
  {:else}
    <button class="btn" disabled aria-describedby="compare-why">compare</button>
  {/if}
  <button
    class="btn"
    data-add-selection
    use:bindSelection={selected}
    popovertarget="account-loading"
    aria-haspopup="dialog"
  >
    <UiIcon name="plus" />add to a list
  </button>
  <button
    class="btn"
    data-add-selection
    data-add-favorites
    use:bindSelection={selected}
    popovertarget="account-loading"
    aria-haspopup="dialog"
  >
    <UiIcon name="favorite" />add to favorites
  </button>
  <button class="btn ghost" onclick={clear}>clear</button>
</div>
