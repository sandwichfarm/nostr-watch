<script lang="ts">
  import type { Access } from '../../personal/lists.ts'
  let {
    value,
    change,
    label = 'relay access',
    disabled = false,
  }: { value: Access; change: (v: Access) => void; label?: string; disabled?: boolean } = $props()
  const options: Access[] = ['read', 'write', 'both']
</script>

<div class="seg-ctl xs" role="group" aria-label={label}>
  {#each options as mode}
    <button type="button" {disabled} aria-pressed={value === mode} onclick={() => change(mode)}>{mode}</button
    >
  {/each}
</div>
