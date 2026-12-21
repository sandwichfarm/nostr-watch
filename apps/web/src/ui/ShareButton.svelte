<script lang="ts">
  // A share button that always answers. Desktop: copy the link, flip the icon to a check and float "link copied"
  // (with the link itself) under the button, without moving anything around it. Touch devices with a share
  // sheet: open the sheet. If the copy is refused, the bubble holds the link, selected, ready for ⌘C / Ctrl+C.
  import UiIcon from './UiIcon.svelte'
  import { shareLink } from './share.ts'

  let {
    link,
    label,
    title = label,
    shareTitle,
    class: cls = 'btn ghost sm',
  }: {
    /** the link to share, read at click time (the view's URL changes as the visitor works) */
    link: () => string | null | undefined
    /** what the button does, for screen readers and the tooltip */
    label: string
    title?: string
    /** the share sheet's title (default: the page's) */
    shareTitle?: string
    class?: string
  } = $props()

  let btn: HTMLButtonElement | undefined = $state()
  let bubble: HTMLDivElement | undefined = $state()
  let field: HTMLInputElement | undefined = $state()
  let state = $state<'idle' | 'copied' | 'shared' | 'failed'>('idle')
  let url = $state('')
  let at = $state({ top: 0, right: 0 })
  let timer: ReturnType<typeof setTimeout> | undefined

  const mac =
    typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)

  const close = () => {
    clearTimeout(timer)
    state = 'idle'
  }
  const place = () => {
    if (!btn) return
    const r = btn.getBoundingClientRect()
    at = { top: r.bottom + 6, right: Math.max(8, innerWidth - r.right) }
  }

  async function onclick() {
    clearTimeout(timer)
    url = link() ?? ''
    const outcome = await shareLink(url, shareTitle ?? document.title)
    if (outcome === 'cancelled') return close()
    place()
    state = outcome
    if (outcome === 'failed') {
      // nothing reached the clipboard: hand the link over, selected
      queueMicrotask(() => field?.select())
      return
    }
    timer = setTimeout(close, outcome === 'copied' ? 2400 : 1400)
  }

  const onkeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && state !== 'idle') {
      close()
      btn?.focus()
    }
  }
  const onpointerdown = (e: PointerEvent) => {
    const t = e.target as Node
    if (state !== 'idle' && !bubble?.contains(t) && !btn?.contains(t)) close()
  }
  // a fixed bubble would drift from its button when any scroller moves: a passing note just goes
  $effect(() => {
    if (state !== 'copied' && state !== 'shared') return
    const off = () => close()
    addEventListener('scroll', off, { capture: true, passive: true })
    return () => removeEventListener('scroll', off, { capture: true })
  })
  const short = (u: string) => u.replace(/^https?:\/\//, '')
</script>

<svelte:window {onkeydown} {onpointerdown} onresize={close} />

<button
  bind:this={btn}
  class={[
    cls,
    'share-btn',
    state === 'copied' || state === 'shared' ? 'done' : '',
    state === 'failed' && 'fail',
  ]}
  aria-label={label}
  title={state === 'idle' ? title : undefined}
  aria-expanded={state === 'failed'}
  {onclick}><UiIcon name={state === 'copied' || state === 'shared' ? 'check' : 'share'} /></button
>
<!-- announced to screen readers whatever the visitor's eyes are on -->
<span class="sr-only" role="status" aria-live="polite"
  >{state === 'copied'
    ? 'link copied'
    : state === 'shared'
      ? 'link shared'
      : state === 'failed'
        ? 'copy failed'
        : ''}</span
>
{#if state !== 'idle'}
  <div
    bind:this={bubble}
    class={['share-bubble', state]}
    role={state === 'failed' ? 'dialog' : undefined}
    aria-label={state === 'failed' ? 'copy this link' : undefined}
    style:top={`${at.top}px`}
    style:right={`${at.right}px`}
  >
    {#if state === 'failed'}
      <div class="sb-head">
        <span>Copy this link</span>
        <button class="iconbtn xs" aria-label="close" onclick={close}><UiIcon name="x" /></button>
      </div>
      <input
        bind:this={field}
        class="in sb-field"
        readonly
        value={url}
        aria-label="link"
        onfocus={(e) => e.currentTarget.select()}
      />
      <span class="sb-hint">press <kbd>{mac ? '⌘' : 'Ctrl'}</kbd> <kbd>C</kbd> to copy</span>
    {:else}
      <div class="sb-head ok">
        <UiIcon name="check" /><span>{state === 'shared' ? 'Link shared' : 'Link copied'}</span>
      </div>
      {#if state === 'copied'}<span class="sb-url" title={url}>{short(url)}</span>{/if}
    {/if}
  </div>
{/if}

<style>
  .share-btn.done {
    color: var(--live);
  }
  .share-btn.fail {
    color: var(--warn);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .share-bubble {
    position: fixed;
    z-index: 70;
    display: grid;
    gap: 4px;
    max-width: min(360px, calc(100vw - 16px));
    padding: 8px 10px;
    background: var(--surface);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: var(--radius, 5px);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.3);
    font-size: 12px;
    animation: sb-in var(--dur-s, 0.15s) ease-out;
  }
  .share-bubble.failed {
    width: min(360px, calc(100vw - 16px));
  }
  .sb-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 500;
  }
  .sb-head .iconbtn {
    margin-left: auto;
  }
  .sb-head.ok {
    color: var(--live-text, var(--live));
  }
  .sb-head :global(svg) {
    width: 13px;
    height: 13px;
  }
  .sb-url {
    color: var(--muted);
    font-family: var(--font-data);
    font-size: 11px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sb-field {
    width: 100%;
    font-family: var(--font-data);
    font-size: 11px;
  }
  .sb-hint {
    color: var(--muted);
    font-size: 11px;
  }
  .sb-hint kbd {
    font-family: inherit;
    padding: 0 4px;
    border: 1px solid var(--border);
    border-radius: 3px;
  }
  @keyframes sb-in {
    from {
      opacity: 0;
      translate: 0 -3px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .share-bubble {
      animation: none;
    }
  }
</style>
