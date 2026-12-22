<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import AuditBoard from './AuditBoard.svelte'
  import AuditCards from './AuditCards.svelte'
  import AuditConversation from './AuditConversation.svelte'
  import { prefs } from '../../prefs'
  import { copyText } from '../../ui/copy'
  import { AUDIT_VIEWS, toAuditView, type AuditView } from '../../prefs/audit-views'
  import {
    auditReport,
    cancelAudit,
    countRows,
    initialAudit,
    plannedSuites,
    reduceAudit,
    startAudit,
    suiteViews,
    verdict,
    type AuditMessage,
    type AuditState,
  } from './audit-model'

  // relay · audit: the verdict and controls, then the results in the layout the visitor chose (board, conversation or
  // cards: preference appearance.auditView), then the log. Opt-in: nothing runs until the button is pressed.
  // autostart: the reader pressed "run audit" in the static page before the island mounted (relay/mount.ts)
  let {
    url,
    supportedNips = [],
    autostart = false,
  }: { url: string; supportedNips?: number[]; autostart?: boolean } = $props()

  let run: AuditState = $state.raw(initialAudit())
  let view: AuditView = $state('board')
  let copied = $state(false)
  let worker: Worker | null = null
  const host = $derived.by(() => {
    try {
      return new URL(url).host
    } catch {
      return url
    }
  })
  const running = $derived(run.status === 'running')
  const suites = $derived(suiteViews(supportedNips, run))
  const rows = $derived(suites.flatMap((s) => s.tests))
  const counts = $derived(countRows(rows))
  const now = $derived(rows.find((t) => t.state === 'now') ?? null)
  const headline = $derived(verdict(run, suites, host))
  const ran = $derived(counts.pass + counts.fail + counts.skip > 0)
  // announced once per phase, not once per test
  const phase = $derived(run.status === 'idle' ? '' : running ? 'audit running' : headline.join('. '))

  function stop(): void {
    if (worker) {
      worker.postMessage({ type: 'cancel' })
      worker.terminate()
      worker = null
    }
  }

  function start(plan: number[] = plannedSuites(supportedNips)): void {
    stop()
    copied = false
    run = startAudit(run, plan)
    worker = new Worker(new URL('../../workers/relay-audit.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<AuditMessage>) => {
      run = reduceAudit(run, e.data)
      if (run.status !== 'running') stop()
    }
    worker.onerror = () => {
      run = reduceAudit(run, { type: 'error', message: 'the audit could not start' })
      stop()
    }
    worker.postMessage({ type: 'start', url, suites: plan })
  }

  function cancel(): void {
    stop()
    run = cancelAudit(run)
  }

  async function copy(): Promise<void> {
    if (!(await copyText(auditReport(run, suites, url)))) return
    copied = true
    setTimeout(() => (copied = false), 1600)
  }

  const again = $derived(running ? undefined : (nip: number) => start([nip]))

  onMount(() => {
    const read = (all: Record<string, unknown>) => (view = toAuditView(all['appearance.auditView']))
    read({ 'appearance.auditView': prefs().get('appearance.auditView') })
    const off = prefs().subscribe((p) => read(p))
    if (autostart) start()
    return off
  })
  // Abort on navigation (ClientRouter swaps the page; the island is destroyed).
  onDestroy(stop)

  const lineClass = (l: string) => (/: fail$|^error/.test(l) ? 'r-fail' : /: skip$/.test(l) ? 'r-skip' : '')
</script>

<div class="audit" data-audit-status={run.status} data-audit-layout={view}>
  <div class="audit-top" data-reveal="card">
    <div class="audit-say">
      <h2>{headline[0]}</h2>
      <p>{headline[1]}</p>
    </div>
    <div class="audit-act">
      <span class="seg-ctl" role="group" aria-label="layout">
        {#each AUDIT_VIEWS as v (v)}
          <button
            type="button"
            data-press={v}
            aria-pressed={view === v}
            onclick={() => prefs().set('appearance.auditView', v)}>{v}</button
          >
        {/each}
      </span>
      {#if ran && !running}
        <button type="button" class="btn" onclick={copy}>{copied ? 'copied' : 'copy report'}</button>
      {/if}
      {#if running}
        <button type="button" class="btn" onclick={cancel}>stop</button>
      {:else}
        <button type="button" class="btn primary" onclick={() => start()}>
          {run.status === 'idle' ? 'run audit' : run.unreachable ? 'try again' : 'run again'}
        </button>
      {/if}
    </div>
    <span class="sr-only" role="status">{phase}</span>
  </div>
  {#if !run.unreachable}
    <div data-reveal="card">
      {#if view === 'conversation'}
        <AuditConversation {suites} {running} {again} />
      {:else if view === 'cards'}
        <AuditCards {suites} {counts} {again} />
      {:else}
        <AuditBoard {suites} {now} {running} {again} />
      {/if}
    </div>
  {/if}
  {#if run.log.length}
    <details class="audit-logbox">
      <summary>log <span class="muted">{run.log.length} lines</span></summary>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrollable region must take keyboard focus: axe scrollable-region-focusable) -->
      <pre class="audit-log" aria-label="audit log" tabindex="0">{#each run.log as l, i (i)}<span
            class="jl {lineClass(l)}">{l}</span
          >{/each}</pre>
    </details>
  {/if}
</div>
