<script lang="ts">
  import Panel from '../Panel.svelte'
  import PanelRow from '../PanelRow.svelte'
  import PageHeader from '../PageHeader.svelte'
  let { title }: { title?: string } = $props()
</script>

<PageHeader title="relays" count="189 of 1,545"
  >{#snippet actions()}<b>views</b>{/snippet}{#snippet toolbar()}<i>tools</i>{/snippet}</PageHeader
>
<PanelRow
  ><Panel {title}
    >{#snippet end()}<a href="/x/">all</a>{/snippet}
    <p>body</p></Panel
  ><Panel><p>plain</p></Panel></PanelRow
>
