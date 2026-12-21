<script lang="ts">
  import { localMonitor } from '../../local/monitor.ts'
  import { listTargets } from '../../local/targets.ts'
  import { checkable, listUrls } from '../../personal/lists.ts'
  import { personal } from '../../personal/session.ts'
  import { prefs } from '../../prefs/store.ts'
  import { text } from '../../domain/format.ts'

  let { onapply }: { onapply?: () => void } = $props()
  const lists = $derived(($personal.network?.lists ?? []).filter(checkable))
  const urls = $derived(listUrls(lists))
  const blocked = $derived($personal.network?.blocked)
  let chosen = $state.raw(prefs().get('local.lists') as string[])
  let query = $state('')
  let overflow = $state(false)
  let scroller = $state<HTMLElement>()

  const picked = $derived(chosen.filter((key) => urls.has(key)))
  const relays = $derived(listTargets(urls, picked, blocked).size)
  const shown = $derived(lists.filter((l) => l.name.toLowerCase().includes(query.trim().toLowerCase())))
  const active = $derived(
    $localMonitor.mode === 'lists' &&
      !$localMonitor.stopped &&
      picked.length === $localMonitor.lists.length &&
      picked.every((key) => $localMonitor.lists.includes(key)),
  )
  const count = (key: string) => listTargets(urls, [key], blocked).size

  // The filter appears only when the lists don't fit. Filtering shortens them, so measure the full set.
  $effect(() => {
    void lists
    if (!scroller) return
    const measure = () => {
      if (!query && scroller) overflow = scroller.scrollHeight > scroller.clientHeight + 1
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  })

  // The lists can change from another control on the same page.
  $effect(() =>
    prefs().subscribe((values, keys) => {
      if (keys.includes('local.lists')) chosen = values['local.lists'] as string[]
    }),
  )

  function toggle(key: string) {
    chosen = chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key]
  }
  function apply() {
    const keys = picked
    onapply?.()
    localMonitor.useLists(keys)
  }
</script>

<div class="picker" role="group" aria-label="relay lists to check">
  {#if !$personal.network}
    <p>Sign in to choose from your relay lists.</p>
    <button type="button" class="btn primary" data-sign-in>sign in</button>
  {:else if $personal.syncing && !$personal.ready}
    <p role="status">loading your relay lists…</p>
  {:else}
    {#if overflow || query}
      <input
        class="in"
        type="search"
        placeholder="filter lists…"
        aria-label="filter lists"
        autocomplete="off"
        bind:value={query}
      />
    {/if}
    <div class="options" bind:this={scroller}>
      {#each shown as list (list.key)}
        {@const n = count(list.key)}
        {@const on = chosen.includes(list.key)}
        <label class:off={!n && !on}>
          <input type="checkbox" checked={on} disabled={!n && !on} onchange={() => toggle(list.key)} />
          <span class="ellipsis" title={text(list.name)}>{text(list.name)}</span>
          <span class="num">{n}</span>
        </label>
      {:else}
        <p>no lists match</p>
      {/each}
    </div>
    <div class="foot">
      <a href="/lists/">manage</a>
      <button type="button" class="btn primary" disabled={!relays || active} onclick={apply}>
        {active ? 'checking' : 'check'}
        {relays} relay{relays === 1 ? '' : 's'}
      </button>
    </div>
  {/if}
</div>

<style>
  .picker {
    display: grid;
    gap: 6px;
    font: 13px/1.4 var(--font-ui);
    color: var(--fg);
  }
  p {
    margin: 0;
    padding: 6px 8px;
    color: var(--muted);
  }
  .options {
    max-height: min(224px, 34 * var(--dvh));
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  label {
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 32px;
    padding: 0 8px;
    border-radius: var(--radius-s);
    cursor: pointer;
  }
  label:hover,
  label:has(:focus-visible) {
    background: var(--surface-2);
  }
  label.off {
    color: var(--muted);
    cursor: default;
  }
  [type='checkbox'] {
    flex: none;
    width: 15px;
    height: 15px;
    margin: 0;
    accent-color: var(--primary);
  }
  .num {
    margin-left: auto;
    color: var(--muted);
    font-size: 12px;
  }
  .in {
    width: 100%;
    min-width: 0;
  }
  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 0 0 8px;
    border-top: 1px solid var(--rule);
  }
  .foot a {
    color: var(--muted);
  }
  @media (pointer: coarse) {
    label,
    .btn {
      min-height: 44px;
    }
  }
</style>
