<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import {
    cancelAudit,
    initialAudit,
    reduceAudit,
    startAudit,
    nipLabel,
    plannedSuites,
    suiteViews,
    summarize,
    type AuditMessage,
    type AuditState,
  } from './audit-model'

  // relay · audit (mockups js/pages/relay-audit.js): the controls, a summary strip, one panel per suite with its
  // tests, then the log. Opt-in: nothing runs until the button is pressed; until then the suites wait.
  // autostart: the reader pressed "run audit" in the static page before the island mounted (relay/mount.ts)
  let {
    url,
    supportedNips = [],
    autostart = false,
  }: { url: string; supportedNips?: number[]; autostart?: boolean } = $props()

  let state: AuditState = $state(initialAudit())
  let worker: Worker | null = null
  const counts = $derived(summarize(state))
  const suites = $derived(suiteViews(supportedNips, state))
  const planned = $derived(plannedSuites(supportedNips))
  const total = $derived(suites.reduce((a, s) => a + s.tests.length, 0))
  const done = $derived(counts.pass + counts.fail + counts.skip)
  const ran = $derived(counts.pass + counts.fail)
  const host = $derived.by(() => {
    try {
      return new URL(url).host
    } catch {
      return url
    }
  })
  const mark = { pass: '✓', fail: '✕', skip: '–', now: '▸', wait: '·' } as const
  const lineClass = (l: string) => (/: fail$|^error/.test(l) ? 'fail' : /: skip$/.test(l) ? 'skip' : '')

  function stop(): void {
    if (worker) {
      worker.postMessage({ type: 'cancel' })
      worker.terminate()
      worker = null
    }
  }

  onMount(() => {
    if (autostart) start()
  })
  function start(): void {
    stop()
    state = startAudit(state)
    worker = new Worker(new URL('../../workers/relay-audit.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<AuditMessage>) => {
      state = reduceAudit(state, e.data)
      if (state.status !== 'running') stop()
    }
    worker.onerror = () => {
      state = reduceAudit(state, { type: 'error', message: 'the audit worker could not start' })
      stop()
    }
    worker.postMessage({ type: 'start', url, supportedNips: [...supportedNips] })
  }

  function cancel(): void {
    stop()
    state = cancelAudit(state)
  }

  // Abort on navigation (ClientRouter swaps the page; the island is destroyed).
  onDestroy(stop)
</script>

<div class="audit" data-audit-status={state.status}>
  <section class="panel audit-ctl" data-reveal="card">
    <div class="panel-head">
      <h2 class="px-label">audit</h2>
      <span class="end" aria-live="polite"
        >{state.status === 'running'
          ? `running · ${done}/${total}`
          : state.status === 'completed'
            ? `completed · in this browser`
            : state.status === 'cancelled'
              ? 'stopped'
              : state.status === 'error'
                ? `stopped: ${state.error}`
                : 'not run yet'}</span
      >
    </div>
    <p class="muted">
      Runs {planned.length} suites ({planned.map(nipLabel).join(', ')}) from your browser: it connects to {host},
      publishes test events signed by a throwaway key, and reads them back. Nothing is sent to nostr.watch.
    </p>
    <div class="row">
      {#if state.status === 'running'}
        <button type="button" class="btn sm" onclick={cancel}>stop</button>
      {:else}
        <button type="button" class="btn sm primary" onclick={start}>
          {state.status === 'idle' ? 'run audit' : 'run again'}
        </button>
      {/if}
      <span class="muted"
        >AUTH relays give false negatives on write tests; those are skipped, not failed.</span
      >
    </div>
  </section>
  <div class="vitals">
    <div class="tile">
      <span class="px-label">pass rate</span><span class="px-kpi"
        >{ran ? `${Math.round((counts.pass / ran) * 100)}%` : '—'}</span
      >
      <div class="meter"><i style:width={`${total ? (done / total) * 100 : 0}%`}></i></div>
    </div>
    <div class="tile">
      <span class="px-label">passed</span><span class="px-kpi ok-text">{counts.pass}</span>
    </div>
    <div class="tile">
      <span class="px-label">failed</span><span class="px-kpi bad-text">{counts.fail}</span>
    </div>
    <div class="tile">
      <span class="px-label">skipped</span><span class="px-kpi muted">{counts.skip}</span>
    </div>
  </div>
  <div class="grid-2 section">
    {#each suites as s (s.nip)}
      {@const fin = s.tests.filter((t) => t.state !== 'now' && t.state !== 'wait')}
      <section class="panel suite {s.state}" data-reveal="card">
        <div class="panel-head">
          <h2 class="px-label">{nipLabel(s.nip)}</h2>
          <span class="end"
            >{#if s.state === 'waiting'}<span class="muted">waiting</span
              >{:else if s.state === 'running'}<span class="live-text"
                ><i class="spin" aria-hidden="true"></i> {fin.length}/{s.tests.length}</span
              >{:else}{fin.filter((t) => t.state === 'pass').length}/{fin.filter((t) => t.state !== 'skip')
                .length} pass{/if}</span
          >
        </div>
        <div class="tests">
          {#each s.tests as t (t.name)}
            <div class="test {t.state}">
              <span class="mark" aria-hidden="true">{mark[t.state]}</span><span class="name">{t.name}</span
              ><span class="muted num"></span>{#if t.message}<span class="why">{t.message}</span>{/if}
            </div>
          {/each}
        </div>
      </section>
    {/each}
  </div>
  <section class="panel section" data-reveal="card">
    <div class="panel-head">
      <h2 class="px-label">log</h2>
      <span class="end muted">{state.log.length} lines · newest last</span>
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrollable region must take keyboard focus: axe scrollable-region-focusable) -->
    <pre
      class="audit-log"
      aria-live="off"
      aria-label="audit log"
      tabindex="0">{#each state.log.slice(-200) as l, i (i)}<span class="jl {lineClass(l)}">{l}</span
        >{/each}</pre>
  </section>
</div>
