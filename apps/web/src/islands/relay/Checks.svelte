<script lang="ts">
  // M8.1: per-monitor checks for one relay, refreshed live from NIP-66 30166 reports via the shared runtime.
  // Renders the same table as the static page (no layout shift on mount). Changed rows flash like the old
  // site (motion/flash.ts) and hold their position while flashing; the sort applies once the flash ends.
  import { onMount, tick } from 'svelte'
  import { createFlasher, FLASH_MS, type FlashMode } from '../../motion/flash.ts'
  import { prefs } from '../../prefs/store.ts'
  import { getRuntime } from '../../runtime/store.ts'
  import { monitorPath } from '../../seo/routes.ts'
  import { mergeChecks, sortChecks, startChecksLive, type CheckKey, type CheckRow } from './checks-model.ts'

  let { url, initial, relays }: { url: string; initial: CheckRow[]; relays: string[] } = $props()

  // svelte-ignore state_referenced_locally
  let rows: CheckRow[] = $state(initial)
  let sort: { key: CheckKey; desc: boolean } = $state({ key: 'monitor', desc: false })
  let frozen: string[] | null = $state(null) // display order held while rows flash
  let tbody: HTMLTableSectionElement | undefined = $state()

  const sorted = $derived(sortChecks(rows, sort.key, sort.desc))
  const shown = $derived.by(() => {
    if (!frozen) return sorted
    const by = new Map(rows.map((r) => [r.monitor, r]))
    const held = frozen.map((m) => by.get(m)).filter((r): r is CheckRow => !!r)
    return [...held, ...rows.filter((r) => !frozen!.includes(r.monitor))]
  })

  const when = (t: number) => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16)
  const msText = (v: number | null) => (v == null ? '—' : String(v))
  const cols: { key: CheckKey; label: string; num?: boolean }[] = [
    { key: 'open', label: 'open', num: true },
    { key: 'read', label: 'read', num: true },
    { key: 'write', label: 'write', num: true },
  ]
  const ariaSort = (k: CheckKey) =>
    sort.key === k ? (sort.desc ? 'descending' : 'ascending') : ('none' as const)
  const setSort = (k: CheckKey) => {
    if (frozen) return // the order is held during a flash; a click re-sorts once it ends
    sort = { key: k, desc: sort.key === k ? !sort.desc : k === 'at' }
  }

  onMount(() => {
    if (!relays.length || prefs().get('table.live') === false) return
    if (!(prefs().get('sources.enabled') as string[]).includes('nip66')) return
    const flasher = createFlasher({
      mode: () => (document.documentElement.dataset.motion as FlashMode) || 'full',
      enabled: () => prefs().get('motion.flash') !== 'off',
    })
    let release: ReturnType<typeof setTimeout> | undefined
    // readiness signal (data-checks-ready): the live subscription is issued on this mounted instance
    const host = tbody?.closest<HTMLElement>('[data-checks-island]')
    const stop = startChecksLive(
      getRuntime(),
      relays,
      url,
      async (live) => {
        const { rows: next, changed } = mergeChecks(rows, live, (m) => ({
          name: m.slice(0, 12),
          href: monitorPath(m),
        }))
        if (!changed.size) return
        frozen ??= shown.map((r) => r.monitor)
        rows = next
        await tick()
        for (const [m, keys] of changed) {
          const tr = tbody?.querySelector<HTMLElement>(`tr[data-monitor="${CSS.escape(m)}"]`)
          if (!tr) continue
          const cells = keys
            .map((k) => tr.querySelector<HTMLElement>(`[data-col="${k}"]`))
            .filter((c): c is HTMLElement => !!c)
          flasher.flash(tr, cells)
        }
        clearTimeout(release)
        release = setTimeout(() => (frozen = null), FLASH_MS + 50)
      },
      undefined,
      () => host && (host.dataset.checksReady = 'on'),
    )
    return () => {
      if (host) delete host.dataset.checksReady
      clearTimeout(release)
      stop()
    }
  })
</script>

<table class="data-table">
  <caption class="sr-only">checks per monitor</caption>
  <thead>
    <tr>
      <th scope="col" aria-sort={ariaSort('monitor')}
        ><button type="button" class="sort" onclick={() => setSort('monitor')}>monitor</button></th
      >
      {#each cols as c (c.key)}
        <th scope="col" class="num" aria-sort={ariaSort(c.key)}
          ><button type="button" class="sort" onclick={() => setSort(c.key)}>{c.label}</button></th
        >
      {/each}
      <th scope="col" aria-sort={ariaSort('at')}
        ><button type="button" class="sort" onclick={() => setSort('at')}>at</button></th
      >
    </tr>
  </thead>
  <tbody bind:this={tbody}>
    {#each shown as o (o.monitor)}
      <tr data-monitor={o.monitor}>
        <th scope="row" data-col="monitor">
          {#if o.href}<a href={o.href}>{o.name}</a>{:else}{o.name}{/if}
        </th>
        <td class="num" data-col="open">{msText(o.open)}</td>
        <td class="num" data-col="read">{msText(o.read)}</td>
        <td class="num" data-col="write">{msText(o.write)}</td>
        <td data-col="at">{when(o.at)}</td>
      </tr>
    {/each}
  </tbody>
</table>

<style>
  .sort {
    all: unset;
    cursor: pointer;
  }
  .sort:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }
</style>
