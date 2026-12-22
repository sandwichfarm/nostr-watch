<script lang="ts">
  // A switchable napplet slot (mockup notes #7, #8): monitor-globe as a flat map or a globe (its `projection`,
  // NAP-CONFIG), remembered per slot id, switched live and re-themed live (NAP-THEME) from the page's skin colours.
  import { onMount, untrack } from 'svelte'
  import {
    shellSrc,
    toHex,
    overPage,
    type Look,
    type PageSettings,
    type Projection,
    type ThemeInput,
  } from './policy.ts'

  let {
    id = 'monitors',
    initial = 'flat' as Projection,
    label = 'monitors',
    // chrome: the napplet badge row above the frame; a bare panel turns it off. Flat or globe is the napplet's own
    // selector (its toolbar): the page only gives the starting projection.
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
    // the page's own context for the napplet (a table filter, …): extra NAP-CONFIG keys (policy.ts › pageSettings).
    // A change restarts the napplet with them in its first push; keys it doesn't declare are dropped.
    settings = {} as PageSettings,
  }: {
    id?: string
    initial?: Projection
    label?: string
    chrome?: boolean
    fill?: boolean
    look?: Look
    relay?: string | null
    monitors?: string[]
    places?: string
    compact?: boolean
    settings?: PageSettings
  } = $props()
  // the starting projection; the napplet's own selector switches (and remembers) it from there
  const current: Projection = untrack(() => initial)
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
      // preferences › relay colours: monitor-globe draws each relay in its own colour, or all in the accent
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

  // a new look or page context (the table's filter, …) restarts the napplet with it in its first NAP-CONFIG push
  $effect(() => {
    const next = shellSrc(current, untrack(pageTheme), look, relay, monitors, places, settings)
    untrack(() => {
      const q = (u: string) => {
        const { searchParams: p, hash } = new URL(u, location.href)
        return [hash, ...['look', 'monitors', 'relay', 'cfg'].map((k) => p.get(k))].join('\n')
      }
      if (src && q(next) !== q(src)) src = next
    })
  })

  onMount(() => {
    src = shellSrc(current, pageTheme(), look, relay, monitors, places, settings)
    const mo = new MutationObserver(() => {
      // a bare look's monitor colour and the relay tint are settings, read once: a change reloads the napplet
      const next = shellSrc(current, pageTheme(), look, relay, monitors, places, settings)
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
  {#if chrome}<div class="slot-switch">
      <span class="badge" title="NIP-5D napplet">napplet</span>
    </div>{/if}
  {#if src}
    <!-- a new frame per URL: navigating the old one would add a history entry, and a change of places alone (the
         URL's fragment) would not even reload it -->
    {#key src}
      <iframe
        bind:this={frame}
        class="napplet-frame"
        {src}
        title={`${label} · monitor-globe`}
        referrerpolicy="no-referrer"
        loading="lazy"
        onload={retheme}
      ></iframe>
    {/key}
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
