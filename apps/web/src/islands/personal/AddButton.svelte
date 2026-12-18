<script lang="ts">
  import UiIcon from '../../ui/UiIcon.svelte'
  let { url, label = false }: { url: string; label?: boolean } = $props()
</script>

<button
  type="button"
  class={label ? 'btn ghost xs' : 'iconbtn xs list-add'}
  data-add-relay={url}
  popovertarget="account-loading"
  title="add to a relay list"
  aria-label={label ? `add to list, ${url}` : `add ${url} to a list`}
  aria-haspopup="dialog"
>
  <UiIcon name="plus" />{#if label}add to list{/if}
</button>
