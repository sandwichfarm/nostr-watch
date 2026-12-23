<script lang="ts">
  import { onMount, tick } from 'svelte'
  import type { Viewer } from './LiveAccount.svelte'
  import { reactionChannel, reactionRoutes } from './reactions.ts'
  import { reactionKey, type Reaction } from './reaction-events.ts'
  import Icon from './Icon.svelte'

  let {
    host,
    viewer,
    visible,
    custom,
  }: {
    host: HTMLElement
    viewer: Viewer
    visible: boolean
    custom: boolean
  } = $props()

  const defaults = [
    ['❤️', 'Heart'],
    ['👍', 'Thumbs up'],
    ['🎉', 'Celebrate'],
    ['🚀', 'Rocket'],
    ['📈', 'Chart up'],
    ['📉', 'Chart down'],
  ] as const
  let root: HTMLElement
  let trigger: HTMLButtonElement
  let picker = $state<HTMLElement>()
  let channel = $state.raw<ReturnType<typeof reactionChannel>>()
  let allowed = $state(false)
  let disabledReason = $state('Sign in to react')
  let open = $state(false)
  let busy = $state(false)
  let message = $state('')
  let clear: ReturnType<typeof setTimeout>
  let requested = false
  let choices = $state.raw<Reaction[]>([])
  let storageKey: string
  let preferred = $state('')
  // Only render or sign choices from the defaults or this account's verified packs.
  const preset = $derived(defaults.find(([emoji]) => emoji === preferred) ?? defaults[0])
  const quick = $derived<Reaction>(
    (custom && choices.find((choice) => reactionKey(choice) === preferred)) || { content: preset[0] },
  )
  const quickLabel = $derived(`React with ${quick.emoji ? quick.content : preset[1]}`)
  let columns = $derived(custom ? Math.min(8, Math.max(6, Math.ceil(Math.sqrt(choices.length * 1.4)))) : 6)
  let nextId = 0
  let bubbles = $state.raw<Array<{ id: number; item: Reaction }>>([])

  onMount(() => {
    const account = viewer()
    allowed = !!account && account.type !== 'readonly'
    if (account?.type === 'readonly') disabledReason = 'Sign in with a signer to react'
    if (account && allowed) {
      storageKey = 'nostr.watch.live.reaction.' + account.pubkey
      try {
        preferred = localStorage.getItem(storageKey) ?? ''
      } catch {
        // The quick button still works with storage blocked.
      }
    }
    const canonical =
      document.querySelector<HTMLLinkElement>('link[rel=canonical]')?.href ??
      new URL('/live/', location.origin).href
    channel = reactionChannel({
      account,
      canonical,
      routes: reactionRoutes(host),
      active: () => viewer() === account,
      onReaction: (item) => {
        if (!visible || document.hidden) return
        bubbles = [...bubbles.slice(-19), { id: ++nextId, item }]
      },
    })
    return () => {
      clearTimeout(clear)
      channel?.close()
    }
  })

  $effect(() => {
    channel?.watch(visible)
    if (!visible) bubbles = []
  })
  $effect(() => {
    if (channel && allowed && custom && !requested) {
      requested = true
      void channel.loadEmoji((items) => (choices = items))
    }
  })

  function float(node: HTMLElement, id: number) {
    const reduced =
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.motion === 'off'
    const range = (low: number, high: number) => low + Math.random() * (high - low)
    const rise = Math.min(490, root.getBoundingClientRect().top * range(0.35, 0.62))
    const swing = range(11, 28)
    const drift = range(-52, -12)
    const cycles = range(1.35, 2.25)
    const direction = Math.random() > 0.5 ? 1 : -1
    const frames = Array.from({ length: 33 }, (_, i) => {
      const t = i / 32
      const wave = direction * Math.sin(cycles * t * Math.PI * 2)
      const x = t * drift + wave * swing
      const scale = 0.9 + 0.44 * Math.min(1, t * 1.4)
      return {
        opacity: Math.min(1, t * 10, (1 - t) * 2),
        transform:
          'translate(' + x + 'px, ' + -rise * t + 'px) rotate(' + wave * 8 + 'deg) scale(' + scale + ')',
      }
    })
    const animation = node.animate(
      reduced ? [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }] : frames,
      { duration: reduced ? 1300 : range(3100, 4600), fill: 'both' },
    )
    animation.onfinish = () => (bubbles = bubbles.filter((b) => b.id !== id))
    return { destroy: () => animation.cancel() }
  }

  function notify(text: string) {
    clearTimeout(clear)
    message = text
    clear = setTimeout(() => (message = ''), 3300)
  }

  function close() {
    open = false
    trigger.focus({ preventScroll: true })
  }

  async function toggle() {
    if (!allowed) {
      notify(disabledReason)
      return
    }
    if (busy) return
    if (open) return close()
    message = ''
    open = true
    await tick()
    picker?.querySelector('button')?.focus({ preventScroll: true })
  }

  function choose(item: Reaction) {
    preferred = reactionKey(item)
    try {
      localStorage.setItem(storageKey, preferred)
    } catch {
      // Keep the choice in memory for this visit.
    }
    void send(item)
  }

  async function send(item: Reaction) {
    if (!allowed) return notify(disabledReason)
    if (busy || !channel) return
    if (open) close()
    message = ''
    busy = true
    try {
      await channel.send(item)
      if (!visible) notify('Reaction sent')
    } catch (error) {
      notify(error instanceof AggregateError ? 'No relay accepted the reaction' : 'Reaction wasn’t signed')
    } finally {
      busy = false
    }
  }

  function outside(event: Event) {
    if (event.target instanceof Node && !root.contains(event.target)) {
      open = false
      message = ''
    }
  }

  function navigate(event: KeyboardEvent) {
    if (!open || !picker) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    const buttons = Array.from(picker.querySelectorAll('button'))
    const index = buttons.findIndex((el) => el === document.activeElement)
    if (index < 0) return
    const packs = picker.querySelector('.packs')
    const width = packs ? getComputedStyle(packs).gridTemplateColumns.split(' ').length : 0
    const row = defaults.length
    let next = index
    if (event.key === 'ArrowRight') next++
    if (event.key === 'ArrowLeft') next--
    if (event.key === 'ArrowUp' && index >= row)
      next = index < row + width ? Math.min(index - row, row - 1) : index - width
    if (event.key === 'ArrowDown' && width)
      next = index < row ? row + Math.min(index, width - 1) : index + width
    buttons[Math.min(buttons.length - 1, next)]?.focus()
  }
</script>

<svelte:document onpointerdown={outside} onfocusin={outside} onkeydown={navigate} />
<div class="reactions" bind:this={root}>
  <button
    id="react"
    aria-label={quickLabel}
    aria-disabled={!allowed || busy}
    aria-busy={busy}
    aria-describedby={!allowed ? 'reaction-tip' : undefined}
    title={allowed ? quickLabel : undefined}
    onclick={() => send(quick)}
  >
    {#if !allowed}
      <Icon name="heart" />
    {:else if quick.emoji}
      <img src={quick.emoji[2]} alt={quick.content} width="22" height="22" referrerpolicy="no-referrer" />
    {:else}
      <span>{quick.content}</span>
    {/if}
  </button>
  <button
    id="reaction-toggle"
    bind:this={trigger}
    aria-label="Choose reaction"
    aria-expanded={open}
    aria-controls={open ? 'reaction-picker' : undefined}
    aria-disabled={!allowed || busy}
    aria-describedby={!allowed ? 'reaction-tip' : undefined}
    title={allowed ? 'Choose reaction' : undefined}
    onclick={toggle}
  >
    <Icon name="up" />
  </button>
  {#if !allowed}
    <span id="reaction-tip" role="tooltip" class:shown={!!message}>{disabledReason}</span>
  {:else if open}
    <div id="reaction-picker" role="group" aria-label="Reactions" bind:this={picker} style:--cols={columns}>
      <div class="defaults">
        {#each defaults as [content, name]}
          <button title={name} aria-label={name} onclick={() => choose({ content })}>{content}</button>
        {/each}
      </div>
      {#if custom && choices.length}
        <div class="collection"><span>Your emoji</span><span>{choices.length}</span></div>
        <div class="packs">
          {#each choices as item}
            <button title={item.content} aria-label={item.content} onclick={() => choose(item)}>
              <img
                src={item.emoji![2]}
                alt={item.content}
                width="26"
                height="26"
                loading="lazy"
                decoding="async"
                referrerpolicy="no-referrer"
              />
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {:else if message}
    <span class="notice" role="status">{message}</span>
  {/if}
  <div class="float-origin" aria-hidden="true">
    {#each bubbles as { id, item } (id)}
      <span class="live-reaction" use:float={id}>
        {#if item.emoji && custom}
          <img
            src={item.emoji[2]}
            alt={item.content}
            width="31"
            height="31"
            decoding="async"
            referrerpolicy="no-referrer"
          />
        {:else}
          {item.emoji ? '❤️' : item.content}
        {/if}
      </span>
    {/each}
  </div>
</div>

<style>
  .reactions {
    position: relative;
    display: flex;
    flex: none;
    --panel: rgb(5 21 24 / 98%);
    --face: 42px;
    --arrow: 30px;
  }
  #react,
  #reaction-toggle {
    height: 40px;
    border: 1px solid #335c56;
    color: #b7ddd5;
  }
  #react {
    width: var(--face);
    border-radius: 4px 0 0 4px;
    font:
      20px/1 'Apple Color Emoji',
      'Segoe UI Emoji',
      'Noto Color Emoji',
      sans-serif;
  }
  #reaction-toggle {
    width: var(--arrow);
    border-left: 0;
    border-radius: 0 4px 4px 0;
  }
  #react :global(svg) {
    width: 18px;
  }
  #reaction-toggle :global(svg) {
    width: 15px;
    stroke-width: 2;
    transition: transform 180ms ease;
  }
  #reaction-toggle[aria-expanded='true'] :global(svg) {
    transform: rotate(180deg);
  }
  #react:hover,
  #reaction-toggle:hover,
  #reaction-toggle[aria-expanded='true'] {
    background: #10302b;
    color: var(--mint);
    border-color: #467e72;
  }
  #react[aria-disabled='true'],
  #reaction-toggle[aria-disabled='true'] {
    color: #8da7a6;
    border-color: #294442;
    cursor: help;
    background: transparent;
  }
  #react[aria-busy='true'],
  #react[aria-busy='true'] + #reaction-toggle {
    cursor: progress;
  }
  #react[aria-busy='true'] > * {
    animation: pulse 0.8s ease-in-out alternate infinite;
  }
  #reaction-picker,
  #reaction-tip,
  .notice {
    position: absolute;
    bottom: calc(100% + 15px);
    right: 0;
    z-index: 3;
    background: var(--panel);
    border: 1px solid #356159;
    border-radius: 8px;
    box-shadow:
      0 12px 40px #0009,
      inset 0 1px 0 #92ffe615;
    color: var(--fg);
  }
  #reaction-picker::after,
  #reaction-tip::after,
  .notice::after {
    content: '';
    position: absolute;
    bottom: -6px;
    right: calc(var(--arrow) / 2 - 5px);
    width: 10px;
    height: 10px;
    transform: rotate(45deg);
    background: var(--panel);
    border: solid #356159;
    border-width: 0 1px 1px 0;
  }
  #reaction-tip,
  .notice {
    width: max-content;
    max-width: min(280px, 85vw);
    padding: 10px 14px;
    font: 12px/1.45 var(--mono);
  }
  #reaction-tip {
    visibility: hidden;
    opacity: 0;
    pointer-events: none;
    transition: opacity 150ms ease;
  }
  .reactions:hover #reaction-tip,
  .reactions:focus-within #reaction-tip,
  #reaction-tip.shown {
    opacity: 1;
    visibility: visible;
  }
  #reaction-picker {
    display: flex;
    flex-direction: column;
    padding: 8px;
    width: calc(44px * var(--cols) + 18px);
    max-width: calc(100vw - 2 * var(--edge));
    max-height: min(364px, 48dvh);
    transform-origin: calc(100% - var(--arrow) / 2) bottom;
    animation: appear 180ms cubic-bezier(0.2, 0.8, 0.25, 1);
  }
  .defaults,
  .packs {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
  .packs {
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: #467e72 transparent;
    grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
  }
  #reaction-picker button {
    display: flex;
    width: 100%;
    height: 44px;
    font:
      23px/1 'Apple Color Emoji',
      'Segoe UI Emoji',
      'Noto Color Emoji',
      sans-serif;
    border-radius: 5px;
  }
  #reaction-picker button:is(:hover, :focus-visible) {
    background: #133831;
    outline-offset: -2px;
  }
  #react img,
  #reaction-picker img,
  .live-reaction img {
    display: block;
    object-fit: contain;
    overflow: hidden;
    font: 9px var(--mono);
  }
  .collection {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 6px 7px 4px;
    padding: 10px 0 3px;
    border-top: 1px solid var(--rule);
    font: 10px/1.3 var(--mono);
    color: #a4bebb;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  .float-origin {
    position: absolute;
    pointer-events: none;
    left: calc(var(--face) / 2);
    top: -4px;
    width: 0;
    height: 0;
    user-select: none;
  }
  .live-reaction {
    position: absolute;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    left: -18px;
    bottom: 0;
    filter: drop-shadow(0 2px 6px #000c);
    font:
      29px/1 'Apple Color Emoji',
      'Segoe UI Emoji',
      'Noto Color Emoji',
      sans-serif;
  }
  @keyframes pulse {
    from {
      opacity: 0.4;
    }
    to {
      opacity: 1;
    }
  }
  @keyframes appear {
    from {
      opacity: 0;
      transform: translateY(7px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
  @media (max-width: 759px) {
    .reactions {
      --face: 36px;
      --arrow: 28px;
    }
    #react,
    #reaction-toggle {
      height: 34px;
    }
    #reaction-picker {
      max-width: calc(100vw - 30px);
      max-height: min(344px, 48dvh);
    }
  }
</style>
