<script lang="ts">
  import type { Snippet } from 'svelte'
  let { summary, open = false, children }: { summary: string; open?: boolean; children: Snippet } = $props()
</script>

<details class="collapsible" {open}>
  <summary>{summary}</summary>
  <div class="collapsible-body">{@render children()}</div>
</details>

<style>
  .collapsible summary {
    cursor: pointer;
    color: var(--muted);
  }
  .collapsible-body {
    padding-top: var(--sp-2, 8px);
  }
</style>
