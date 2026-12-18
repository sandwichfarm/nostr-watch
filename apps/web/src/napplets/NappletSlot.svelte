<script lang="ts">
  // A switchable napplet slot (mockup notes #7, #8): flat map or globe, remembered per slot id,
  // re-themed live from the page's computed skin colours.
  import { onMount, untrack } from 'svelte'
  import {
    NAPPLETS,
    readSlot,
    shellSrc,
    toHex,
    overPage,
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
    // the relay a `relay` look focuses (the relay page's geo map)
    relay = null as string | null,
    // the monitors that reported it, from the page's snapshot (all are plotted)
    monitors = [] as string[],
    // a `reach` look's places, from the page's snapshot (policy.ts › focusPlaces)
    places = '',
    // compact: the relay geo page's 300 px monitor network slot (mockups pages.css › .napplet-slot.compact)
    compact = false,
  }: {
    id?: string
    initial?: NappletName
    label?: string
    chrome?: boolean
    fill?: boolean
    look?: Look
    relay?: string | null
    monitors?: string[]
    places?: string
    compact?: boolean
  } = $props()
  const store = typeof localStorage === 'undefined' ? null : localStorage
  // Seeded once from the props (and the remembered choice); later switches go through choose().
  let current = $state<NappletName>(untrack(() => readSlot(store, id, initial)))
  let frame: HTMLIFrameElement | undefined = $state()
  let host: HTMLDivElement | undefined = $state()
  let src = $state('')

  // a fully transparent colour is no colour (rgba(…, 0) would read as black)
  const opaqueHex = (css: string) => (/,\s*0(\.0*)?\)$/.test(css) ? undefined : toHex(css))

  /** The skin's colour for a slot in a panel, measured on a hidden probe (mockups js/shell.js › skinColors). */
  function slotColour(): string {
    const probe = document.createElement('div')
    probe.className = 'panel'
    probe.style.cssText = 'position:absolute;visibility:hidden'
    const slot = probe.appendChild(document.createElement('div'))
    slot.className = 'napplet-slot'
    document.body.append(probe)
    const bg = getComputedStyle(slot).backgroundColor
    probe.remove()
    return bg
  }

  function pageTheme(): ThemeInput {
    const root = document.documentElement
    const cs = getComputedStyle(root)
    return {
      scheme: root.dataset.scheme === 'light' ? 'light' : 'dark',
      skin: root.dataset.skin,
      // a bare slot takes its frame's colour (the panel it sits in), so the napplet reads as that panel; a framed
      // slot takes the skin's slot colour (translucent over the page), as the mockups' skinColors measures it
      bg:
        (look !== 'default' && host?.parentElement
          ? opaqueHex(getComputedStyle(host.parentElement).backgroundColor)
          : look === 'default'
            ? overPage(slotColour(), cs.getPropertyValue('--bg'))
            : undefined) ?? toHex(cs.getPropertyValue(look !== 'default' ? '--surface' : '--bg')),
      fg: toHex(cs.getPropertyValue('--fg')),
      // the text-safe accent: napplets set names and links in it, so it must meet text contrast on --bg
      primary: toHex(cs.getPropertyValue('--primary-text') || cs.getPropertyValue('--primary')),
      // the monitor colour a bare look draws its monitor cells in
      live: toHex(cs.getPropertyValue('--live')),
      // preferences › relay colours: monitor-map draws each relay in its own colour, or all in the accent
      tint: root.hasAttribute('data-relay-colors'),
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

  /** Switch the napplet (the slot's own tabs, or a page's switch wired by mount.ts › data-switch). */
  export function choose(name: NappletName) {
    if (name === current) return
    current = name
    writeSlot(store, id, name)
    src = shellSrc(name, pageTheme(), look, relay, monitors, places)
  }

  onMount(() => {
    src = shellSrc(current, pageTheme(), look, relay, monitors, places)
    const mo = new MutationObserver(() => {
      // a bare look's monitor colour and the relay tint are settings, read once: a change reloads the napplet
      const next = shellSrc(current, pageTheme(), look, relay, monitors, places)
      const q = (u: string, k: string) => new URL(u, location.href).searchParams.get(k)
      if (
        src &&
        (q(next, 'rc') !== q(src, 'rc') || (look !== 'default' && q(next, 'live') !== q(src, 'live')))
      )
        src = next
      else retheme()
    })
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-scheme', 'data-skin', 'data-relay-colors'],
    })
    return () => mo.disconnect()
  })
</script>

<div
  class={['napplet-slot', fill && 'fill', compact && 'compact']}
  class:bare={look !== 'default'}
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
      class="napplet-frame"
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
