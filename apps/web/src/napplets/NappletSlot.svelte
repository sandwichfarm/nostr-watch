<script lang="ts">
  // A switchable napplet slot (mockup notes #7, #8): flat map or globe, remembered per slot id,
  // re-themed live from the page's computed skin colours.
  import { onMount, untrack } from 'svelte'
  import {
    NAPPLETS,
    readSlot,
    shellSrc,
    toHex,
    writeSlot,
    type Look,
    type NappletName,
    type ThemeInput,
  } from './policy.ts'

  let {
    id = 'monitors',
    initial = 'monitor-map' as NappletName,
    label = 'monitors',
    // chrome: the map/globe switcher row (home); a page with its own view switcher turns it off.
    // fill: the slot fills its pane (mockups components.css › .napplet-slot.fill).
    chrome = true,
    fill = false,
    // look: `panel` puts the napplet bare inside a page's own frame (the relays page's .map panel):
    // no slot border, the surface colour as the napplet's background, and its settings (policy.ts › configFor).
    look = 'default' as Look,
  }: {
    id?: string
    initial?: NappletName
    label?: string
    chrome?: boolean
    fill?: boolean
    look?: Look
  } = $props()
  const store = typeof localStorage === 'undefined' ? null : localStorage
  // Seeded once from the props (and the remembered choice); later switches go through choose().
  let current = $state<NappletName>(untrack(() => readSlot(store, id, initial)))
  let frame: HTMLIFrameElement | undefined = $state()
  let host: HTMLDivElement | undefined = $state()
  let src = $state('')

  // a fully transparent colour is no colour (rgba(…, 0) would read as black)
  const opaqueHex = (css: string) => (/,\s*0(\.0*)?\)$/.test(css) ? undefined : toHex(css))

  function pageTheme(): ThemeInput {
    const root = document.documentElement
    const cs = getComputedStyle(root)
    return {
      scheme: root.dataset.scheme === 'light' ? 'light' : 'dark',
      skin: root.dataset.skin,
      // a bare slot takes its frame's colour (the panel it sits in), so the napplet reads as that panel
      bg:
        (look === 'panel' && host?.parentElement
          ? opaqueHex(getComputedStyle(host.parentElement).backgroundColor)
          : undefined) ?? toHex(cs.getPropertyValue(look === 'panel' ? '--surface' : '--bg')),
      fg: toHex(cs.getPropertyValue('--fg')),
      // the text-safe accent: napplets set names and links in it, so it must meet text contrast on --bg
      primary: toHex(cs.getPropertyValue('--primary-text') || cs.getPropertyValue('--primary')),
    }
  }

  function retheme() {
    try {
      const shell = (frame?.contentWindow as unknown as { nwShell?: { setTheme(t: ThemeInput): void } })
        ?.nwShell
      shell?.setTheme(pageTheme())
    } catch {
      /* shell not ready yet; it reads the theme from its URL */
    }
  }

  function choose(name: NappletName) {
    if (name === current) return
    current = name
    writeSlot(store, id, name)
    src = shellSrc(name, pageTheme(), look)
  }

  onMount(() => {
    src = shellSrc(current, pageTheme(), look)
    const mo = new MutationObserver(retheme)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme', 'data-skin'] })
    return () => mo.disconnect()
  })
</script>

<div
  class={['napplet-slot', fill && 'fill']}
  class:bare={look === 'panel'}
  bind:this={host}
  data-napplet-slot={id}
  data-current={current}
>
  {#if chrome}<div class="slot-switch" role="tablist" aria-label={`${label} view`}>
      {#each NAPPLETS as name (name)}
        <button
          type="button"
          role="tab"
          aria-selected={name === current}
          class:on={name === current}
          onclick={() => choose(name)}>{name === 'monitor-map' ? 'map' : 'globe'}</button
        >
      {/each}
      <span class="badge" title="NIP-5D napplet">napplet</span>
    </div>{/if}
  {#if src}
    <iframe
      bind:this={frame}
      {src}
      title={`${label} · ${current}`}
      referrerpolicy="no-referrer"
      loading="lazy"
      onload={retheme}
    ></iframe>
  {/if}
</div>

<style>
  .napplet-slot {
    display: flex;
    flex-direction: column;
    min-height: 320px;
    height: 100%;
  }
  .slot-switch {
    display: flex;
    gap: 4px;
    align-items: center;
    padding-bottom: 8px;
  }
  .slot-switch button {
    font: inherit;
    padding: 2px 8px;
    border-radius: var(--radius-sm, 4px);
    background: transparent;
    color: var(--muted, inherit);
    border: 0;
    cursor: pointer;
  }
  .slot-switch button.on {
    color: var(--fg);
    background: var(--surface-2);
  }
  .badge {
    margin-left: auto;
    font-size: 11px;
    color: var(--muted, inherit);
  }
  .bare {
    position: absolute;
    inset: 0;
    min-height: 0;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    backdrop-filter: none;
  }
  .bare iframe {
    min-height: 0;
  }
  iframe {
    flex: 1;
    width: 100%;
    min-height: 300px;
    border: 0;
    background: transparent;
  }
</style>
