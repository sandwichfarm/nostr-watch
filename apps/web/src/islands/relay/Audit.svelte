<script lang="ts">
  import { onDestroy } from 'svelte'
  import {
    cancelAudit,
    initialAudit,
    reduceAudit,
    startAudit,
    summarize,
    type AuditMessage,
    type AuditState,
  } from './audit-model'

  let { url, supportedNips = [] }: { url: string; supportedNips?: number[] } = $props()

  let state: AuditState = $state(initialAudit())
  let worker: Worker | null = null
  const counts = $derived(summarize(state))

  function stop(): void {
    if (worker) {
      worker.postMessage({ type: 'cancel' })
      worker.terminate()
      worker = null
    }
  }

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
  <div class="audit-bar">
    {#if state.status === 'running'}
      <button type="button" class="btn" onclick={cancel}>cancel audit</button>
      <span class="muted" aria-live="polite">running · {state.suites.length} suites</span>
    {:else}
      <button type="button" class="btn btn-primary" onclick={start}>
        {state.status === 'idle' ? 'run audit' : 'run again'}
      </button>
      <span class="muted">
        {#if state.status === 'idle'}Opens test connections to this relay from your browser. Nothing runs
          until you click.
        {:else if state.status === 'completed'}completed · {counts.pass} pass · {counts.fail} fail · {counts.skip}
          skip
        {:else if state.status === 'cancelled'}cancelled
        {:else}stopped: {state.error}{/if}
      </span>
    {/if}
  </div>

  {#if state.suites.length}
    <table class="tbl audit-results">
      <thead><tr><th>nip / suite</th><th>test</th><th>result</th></tr></thead>
      <tbody>
        {#each state.suites as suite (suite.key)}
          {#each suite.tests as t, i (suite.key + ':' + i)}
            <tr data-outcome={t.outcome}>
              <td>{i === 0 ? suite.key : ''}</td>
              <td
                >{t.key}{#if t.message}<span class="muted"> · {t.message}</span>{/if}</td
              >
              <td class="outcome">{t.outcome}</td>
            </tr>
          {:else}
            <tr
              ><td>{suite.key}</td><td class="muted">{suite.state === 'running' ? 'running…' : 'no tests'}</td
              ><td></td></tr
            >
          {/each}
        {/each}
      </tbody>
    </table>
  {/if}

  {#if state.log.length}
    <details class="audit-log">
      <summary>log · {state.log.length} lines</summary>
      <pre>{state.log.join('\n')}</pre>
    </details>
  {/if}
</div>
