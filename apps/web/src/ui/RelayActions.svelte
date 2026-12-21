<script lang="ts">
  // The one set of relay actions used wherever a relay is listed: add to a list, favorite, and the lists it is
  // already on. It renders the same static markup on the server and in islands; islands/personal/relay-marks.ts marks the saved
  // state on every copy in the page, and islands/personal/Account.svelte handles the presses (even ones made before it loads).
  import UiIcon from './UiIcon.svelte'
  let { url, label = false }: { url: string; label?: boolean } = $props()
</script>

<span class={['relay-actions', label && 'labeled']} data-relay-actions={url}
  ><button
    type="button"
    class={label ? 'btn ghost xs list-add' : 'iconbtn xs list-add'}
    data-add-relay={url}
    popovertarget="account-loading"
    title="add to a relay list"
    aria-label={label ? `add to list, ${url}` : `add ${url} to a list`}
    aria-haspopup="dialog"
    ><UiIcon name="plus" />{#if label}add to list{/if}</button
  ><button
    type="button"
    class={label ? 'btn ghost xs favorite' : 'iconbtn xs favorite'}
    data-add-favorites={url}
    popovertarget="account-loading"
    title="add to favorites"
    aria-label={label ? `favorite, ${url}` : `add ${url} to favorites`}
    aria-haspopup="dialog"
    ><UiIcon name="favorite" />{#if label}favorite{/if}</button
  ><button
    type="button"
    class={label ? 'btn ghost xs on-lists' : 'iconbtn xs on-lists'}
    data-relay-lists={url}
    popovertarget="account-loading"
    aria-haspopup="dialog"
    hidden><UiIcon name="lists" /></button
  ></span
>
