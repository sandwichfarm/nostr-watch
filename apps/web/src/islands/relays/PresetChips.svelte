<script lang="ts">
  import type { FilterPreset } from '../../table/presets.ts'

  let {
    presets,
    counts,
    active,
    dirty = false,
    apply,
  }: {
    presets: FilterPreset[]
    counts: Map<string, number>
    active: string | null
    dirty?: boolean
    apply?: (id: string) => void
  } = $props()
</script>

{#each presets as p (p.id)}
  {@const n = counts.get(p.id) ?? 0}
  {@const description = `${p.name} ${n} ${n === 1 ? 'relay' : 'relays'}`}
  {#snippet label()}
    <span class="preset-name">{p.name}</span>
    <span class="num preset-count">{n}</span>
    {#if active === p.id && dirty}<span class="dirty" title="edited" aria-hidden="true">•</span>{/if}
  {/snippet}
  {#if !apply && n}
    <a
      class="chip"
      href={`/relays/?preset=${p.id}`}
      aria-label={description}
      aria-current={active === p.id ? 'true' : undefined}
    >
      {@render label()}
    </a>
  {:else}
    <button
      class={['chip', !p.builtin && 'mine']}
      aria-label={description}
      aria-pressed={active === p.id}
      disabled={!n}
      title={p.builtin ? 'built-in preset' : 'your preset'}
      onclick={() => apply?.(p.id)}>{@render label()}</button
    >
  {/if}
{/each}

<style>
  .preset-count {
    font-size: 0.9em;
    font-variant-numeric: tabular-nums;
  }
  .chip:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
</style>
