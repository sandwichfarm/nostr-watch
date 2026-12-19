<script lang="ts">
  let { keys }: { keys: string[] } = $props()
</script>

<span class="kbd-group"
  >{#each keys as k, i (i)}<kbd>{k}</kbd>{/each}</span
>
