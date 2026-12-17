<script lang="ts">
  import FillList from '../FillList.svelte'
  let { items, rowHeight = 32 }: { items: string[]; rowHeight?: number } = $props()
</script>

<FillList {items} {rowHeight}
  >{#snippet row(item: string, i: number)}<span>{i}:{item}</span>{/snippet}</FillList
>
