<script lang="ts">
  // Sub-nav as real links (static, crawlable); aria-current marks the active tab. Mockups pages.css › .subnav:
  // underlined text tabs on a hairline, an optional count badge per tab and an optional link at the end.
  export type Tab = { href: string; label: string; badge?: string; badgeTitle?: string }
  let {
    tabs,
    current,
    label = 'sections',
    end,
  }: {
    tabs: Tab[]
    current: string
    label?: string
    /** a link at the right; without an href it is a muted note (the mockup's "operator unknown") */
    end?: { href?: string; label: string; title?: string }
  } = $props()
</script>

<nav class="subnav tabs" aria-label={label} data-reveal="toolbar">
  {#each tabs as t (t.href)}<a
      href={t.href}
      data-nav-dir="lateral"
      aria-current={t.href === current ? 'page' : undefined}
      >{t.label}{#if t.badge}<span class="count" title={t.badgeTitle}>{t.badge}</span>{/if}</a
    >{/each}
  {#if end}<span class="spacer"></span>{#if end.href}<a class="out" href={end.href}
        >{end.label}<span aria-hidden="true"> ↗</span></a
      >{:else}<span class="out muted" title={end.title}>{end.label}</span>{/if}{/if}
</nav>
