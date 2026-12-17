<script lang="ts">
  // Test harness: renders a component with a text child snippet.
  import type { Component } from 'svelte'
  let {
    is: Is,
    text = 'child',
    ...rest
  }: { is: Component<any>; text?: string; [k: string]: unknown } = $props()
</script>

<Is {...rest}>{text}</Is>
