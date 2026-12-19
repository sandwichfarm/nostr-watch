<script lang="ts">
  import type { Snippet } from 'svelte'
  let {
    variant = 'default',
    type = 'button',
    disabled = false,
    onclick,
    label,
    children,
  }: {
    variant?: 'default' | 'primary' | 'ghost'
    type?: 'button' | 'submit'
    disabled?: boolean
    onclick?: (e: MouseEvent) => void
    label?: string
    children: Snippet
  } = $props()
</script>

<button
  class="btn"
  class:primary={variant === 'primary'}
  class:ghost={variant === 'ghost'}
  {type}
  {disabled}
  aria-label={label}
  {onclick}>{@render children()}</button
>
