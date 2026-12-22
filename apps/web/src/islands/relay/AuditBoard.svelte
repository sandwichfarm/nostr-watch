<script lang="ts">
  import { tick } from 'svelte'
  import AuditRow from './AuditRow.svelte'
  import { MARK, nipLabel, tally, type SuiteView, type TestRow } from './audit-model'

  // One cell per test, one line per NIP; then what failed; then every test.
  let {
    suites,
    now,
    running,
    again,
  }: { suites: SuiteView[]; now: TestRow | null; running: boolean; again?: (nip: number) => void } = $props()

  const FILTERS = ['all', 'fail', 'skip', 'pass'] as const
  const WORD = { all: 'all', fail: 'failed', skip: 'skipped', pass: 'passed' } as const
  let filter: (typeof FILTERS)[number] = $state('all')
  let root: HTMLElement
  const failed = $derived(suites.flatMap((s) => s.tests.filter((t) => t.state === 'fail')))
  const ran = $derived(suites.some((s) => s.tests.some((t) => t.test)))
  const shown = $derived(
    suites
      .map((s) => ({ s, rows: s.tests.filter((t) => filter === 'all' || t.state === filter) }))
      .filter((g) => g.rows.length),
  )

  async function show(t: TestRow): Promise<void> {
    filter = 'all'
    await tick()
    const el = root.querySelector<HTMLDetailsElement>(`[data-test="${t.nip}.${t.id}"]`)
    if (!el) return
    el.open = true
    el.scrollIntoView({ block: 'center' })
    el.querySelector('summary')?.focus({ preventScroll: true })
  }
</script>

<div bind:this={root}>
  <div class="audit-board">
    {#each suites as s (s.nip)}
      <div class="bline" class:on={s.state === 'running' && running}>
        <span class="bname"><b>{nipLabel(s.nip)}</b> {s.title}</span>
        <span class="cells">
          {#each s.tests as t (t.id)}
            {#if t.test}
              <button
                type="button"
                class="cell r-{t.state}"
                title={t.does}
                aria-label="{t.does}: {WORD[t.test.outcome]}"
                onclick={() => show(t)}><span aria-hidden="true">{MARK[t.state]}</span></button
              >
            {:else}
              <span class="cell r-{t.state}" title={t.does}></span>
            {/if}
          {/each}
        </span>
        <span class="btally num">{tally(s)}</span>
      </div>
    {/each}
    {#if now}
      <div class="bnow">
        <i class="spin" aria-hidden="true"></i><span>{now.does}</span><code class="tid"
          >{nipLabel(now.nip)} {now.id}</code
        >
      </div>
    {/if}
  </div>
  {#if ran}
    <div class="audit-key" aria-hidden="true">
      {#each ['pass', 'fail', 'skip', 'wait'] as k (k)}
        <span><i class="cell r-{k}"></i>{k === 'wait' ? 'waiting' : WORD[k as 'pass' | 'fail' | 'skip']}</span
        >
      {/each}
    </div>
  {/if}
  {#if failed.length}
    <h2 class="audit-h">{running ? `${failed.length} failed so far` : `${failed.length} failed`}</h2>
    <div class="audit-rows failed">
      {#each failed as t (`${t.nip}.${t.id}`)}<AuditRow row={t} />{/each}
    </div>
  {/if}
  <h2 class="audit-h">
    all tests
    {#if ran}
      <span class="seg-ctl xs" role="group" aria-label="show tests">
        {#each FILTERS as f (f)}
          <button type="button" aria-pressed={filter === f} onclick={() => (filter = f)}>{WORD[f]}</button>
        {/each}
      </span>
    {/if}
  </h2>
  {#each shown as { s, rows } (s.nip)}
    <div class="audit-sh">
      <h3>{nipLabel(s.nip)}</h3>
      <span class="muted">{s.title}</span>
      <span class="end">{tally(s)}</span>
      {#if again && s.state === 'done'}
        <button
          type="button"
          class="btn xs"
          aria-label="run again {nipLabel(s.nip)}"
          onclick={() => again(s.nip)}>run again</button
        >
      {/if}
    </div>
    <div class="audit-rows">
      {#each rows as t (t.id)}<AuditRow row={t} anchor />{/each}
    </div>
  {:else}
    <p class="muted">no {WORD[filter]} tests</p>
  {/each}
</div>
