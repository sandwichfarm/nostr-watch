<script lang="ts">
  import { numMode } from '../../prefs/modes.svelte.ts'
  // The operators page (mockups js/pages/operators.js): the .app-head (title, the "known" note, search) and the
  // operators table.dt. Search and sort live in the URL (the relays table's engine and URL state). Rendered at
  // build time for no-JS (`ssr`) and again on mount.
  import { onMount } from 'svelte'
  import { createEngine } from '../../table/engine.ts'
  import { decodeState, encodeState, type TableState } from '../../table/url-state.ts'
  import { operatorsSpec, type OperatorRow } from '../../table/others.ts'
  import { fmtN as fmtNum, shortKey } from '../../domain/monitor-view.ts'
  // whole numbers in the visitor's digit grouping (preferences › numbers)
  const fmtN = (n: number | null | undefined) => fmtNum(n, numMode())
  import { SHARE_COLORS, softwareMix } from '../../domain/operator-view.ts'
  import { nip05Display } from '../../domain/nip05.ts'
  import OperatorAvatar from '../../ui/OperatorAvatar.svelte'
  import UiIcon from '../../ui/UiIcon.svelte'

  let {
    rows: given,
    known,
    ssr = false,
  }: {
    rows: OperatorRow[]
    /** operators the snapshot knows of (the note's count) */
    known: number
    /** the build-time render: marks the no-JS table so the mounted island can replace it */
    ssr?: boolean
  } = $props()

  /** the mockup renders at most this many rows (the count in the status bar is the whole match) */
  const LIMIT = 200
  // the mockup's order: most relays first
  // svelte-ignore state_referenced_locally
  const rows = [...given].sort((a, b) => b.relays - a.relays)
  const spec = operatorsSpec()
  const { fields, columns } = spec
  const colKeys = columns.map((c) => c.key)
  const engine = createEngine(rows, fields, spec.text)

  /** the table's columns: label, the field a header click sorts by (none: not sortable), right-aligned */
  const COLS: { label: string; sort?: string; num?: boolean }[] = [
    { label: 'operator', sort: 'operator' },
    { label: 'relays', sort: 'relays', num: true },
    { label: 'online', sort: 'online', num: true },
    { label: 'software mix' },
    { label: 'countries', sort: 'countries' },
    { label: 'hosting' },
    { label: 'identity' },
  ]

  let st: TableState = $state(decodeState(new URLSearchParams(), fields, colKeys))
  const shown = $derived(engine.run({ filter: st.filter, search: st.q, sort: st.sort }))
  /** with no sort in the URL the rows keep the mockup's order: relays, most first */
  const sortOf = $derived(st.sort ?? { key: 'relays', dir: 'desc' as const })

  function push(next: Partial<TableState>) {
    st = { ...st, ...next }
    const q = encodeState(st).toString()
    history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}`)
  }
  const sortBy = (key: string) =>
    push({
      sort: sortOf.key === key ? { key, dir: sortOf.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    })
  /** the npub is the path's last segment (/operators/<npub>/): no bech32 code in the island */
  const npubOf = (r: OperatorRow) => r.path.split('/')[2] ?? ''
  const nameOf = (r: OperatorRow) => r.name ?? shortKey(npubOf(r))

  function open(e: MouseEvent, tr: HTMLTableRowElement) {
    if ((e.target as Element).closest('input, a, button')) return
    tr.querySelector<HTMLAnchorElement>('a')?.click()
  }

  $effect(() => {
    const n = shown.length
    document.querySelectorAll('[data-shown-n]').forEach((el) => (el.textContent = fmtN(n)))
  })

  onMount(() => {
    st = decodeState(new URLSearchParams(location.search), fields, colKeys)
    document
      .querySelectorAll<HTMLElement>('[data-static-table="operators"]')
      .forEach((el) => (el.hidden = true))
  })
</script>

<div class="app-head" data-static-table={ssr ? 'operators' : undefined}>
  <div class="app-row">
    <h1 class="px-h1 app-title" data-reveal="0">operators</h1>
    <span
      class="muted hide-sm"
      data-reveal="1"
      title="profiles are untrusted: names render as text only, pictures are served from this site."
      >{fmtN(known)} known · nip-11 pubkey and 30166 p tags</span
    >
    <span class="spacer"></span>
    <label class="search-field sm" data-reveal="1"
      ><UiIcon name="search" /><input
        type="search"
        placeholder="search operators…"
        aria-label="search operators"
        maxlength="128"
        value={st.q}
        oninput={(e) => push({ q: e.currentTarget.value.slice(0, 128) })}
      /></label
    >
  </div>
</div>

<div class="viewhost">
  <div
    class="table-wrap"
    data-reveal="2"
    data-testid="operators-scroll"
    data-static-table={ssr ? 'operators' : undefined}
  >
    <table class="dt op-dt" aria-label="operators">
      <thead>
        <tr>
          {#each COLS as c (c.label)}
            {@const sorted = !!c.sort && sortOf.key === c.sort}
            <th
              scope="col"
              class={[c.num && 'num', c.sort && 'sortable']}
              data-reveal="1"
              aria-sort={sorted ? (sortOf.dir === 'asc' ? 'ascending' : 'descending') : undefined}
              tabindex={c.sort ? 0 : undefined}
              onclick={c.sort ? () => sortBy(c.sort!) : undefined}
              onkeydown={c.sort ? (e) => e.key === 'Enter' && sortBy(c.sort!) : undefined}>{c.label}</th
            >
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each shown.slice(0, LIMIT) as r (r.pubkey)}
          {@const mix = softwareMix(r.software)}
          <tr data-reveal="2" onclick={(e) => open(e, e.currentTarget)}>
            <td
              ><a href={r.path} class="row op-link"
                ><OperatorAvatar pubkey={r.pubkey} src={r.avatar} /><span
                  ><span class="ellipsis op-name">{nameOf(r)}</span><span class="sub"
                    >{r.name ? shortKey(npubOf(r)) : r.nip05 ? nip05Display(r.nip05) : 'no profile'}</span
                  ></span
                ></a
              ></td
            >
            <td class="num">{r.relays}</td>
            <td class="num"><span class={r.online === r.relays ? 'ok-text' : ''}>{r.online}</span></td>
            <td
              ><span class="row op-mix"
                ><span class="share"
                  >{#each mix as p, i (p.label)}<span
                      style:width={`${p.pct}%`}
                      style:background={SHARE_COLORS[i]}
                    ></span>{/each}</span
                ><span class="muted ellipsis op-mix-l">{mix.map((p) => p.label).join(' · ')}</span></span
              ></td
            >
            <td class="muted">{r.countries.join(' ') || '—'}</td>
            <td class="muted ellipsis op-host">{r.hosting.map(([h]) => h).join(' · ')}</td>
            <td
              >{#if r.nip05}<span
                  class="badge"
                  title={`${nip05Display(r.nip05)}: claimed in the operator's profile, not verified by this build`}
                  >nip-05</span
                >{:else}<span class="badge">unverified</span>{/if}</td
            >
          </tr>
        {:else}
          <tr>
            <td colspan={COLS.length}>
              <div class="empty"><div>no operators match this search.</div></div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>
