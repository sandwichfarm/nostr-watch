<script lang="ts">
  // Sub-nav as real links (static, crawlable); aria-current marks the active tab.
  export type Tab = { href: string; label: string }
  let { tabs, current, label = 'sections' }: { tabs: Tab[]; current: string; label?: string } = $props()
</script>

<nav class="seg-ctl tabs" aria-label={label}>
  {#each tabs as t (t.href)}<a
      href={t.href}
      data-nav-dir="lateral"
      aria-current={t.href === current ? 'page' : undefined}>{t.label}</a
    >{/each}
</nav>
