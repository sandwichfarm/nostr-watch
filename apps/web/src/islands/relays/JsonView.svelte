<script lang="ts">
  // Security parity item 13: raw JSON shown as text only (Svelte text nodes = textContent). Never {@html}.
  let { value, max = 20000 }: { value: unknown; max?: number } = $props()
  const text = $derived.by(() => {
    try {
      const s = JSON.stringify(value, null, 2) ?? 'null'
      return s.length > max ? `${s.slice(0, max)}\n… (truncated)` : s
    } catch {
      return '(unserialisable)'
    }
  })
</script>

<!-- A scrollable region must be keyboard-focusable so its overflow can be scrolled without a mouse (WCAG 2.1.1). -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<pre class="json" role="region" aria-label="raw json" tabindex="0">{text}</pre>

<style>
  .json {
    margin: 0;
    max-height: 320px;
    overflow: auto;
    font: 12px/1.45 var(--font-mono, monospace);
    white-space: pre-wrap;
    word-break: break-all;
  }
</style>
