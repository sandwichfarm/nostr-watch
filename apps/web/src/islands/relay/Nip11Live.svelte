<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import { fetchRelayInformation } from '../../security/nip11-fetch'
  import { fetchRemote } from '../../security/remote-fetch'
  import type { ValidationView } from './relay-models'

  let { url }: { url: string } = $props()

  type Phase = 'loading' | 'ready' | 'unavailable'
  let phase: Phase = $state('loading')
  let raw = $state('')
  let view: ValidationView | null = $state(null)
  let worker: Worker | null = null
  let alive = true

  onMount(async () => {
    try {
      // Through the service-worker broker (parity item 15) with the NIP-11 policy (item 14).
      const doc = await fetchRelayInformation(url, { fetchImpl: fetchRemote })
      if (!alive) return
      // Rendered as text only (never HTML): pretty JSON, capped.
      raw = JSON.stringify(doc, null, 2).slice(0, 64 * 1024)
      phase = 'ready'
      worker = new Worker(new URL('../../workers/relay-validate.worker.ts', import.meta.url), {
        type: 'module',
      })
      worker.onmessage = (e: MessageEvent<{ id: number; view: ValidationView }>) => {
        view = e.data.view
        worker?.terminate()
        worker = null
      }
      worker.postMessage({ id: 1, doc })
    } catch {
      phase = 'unavailable'
    }
  })

  onDestroy(() => {
    alive = false
    worker?.terminate()
  })
</script>

<div class="nip11-live" data-phase={phase}>
  {#if phase === 'loading'}
    <p class="muted">loading the live NIP-11 document…</p>
  {:else if phase === 'unavailable'}
    <p class="muted">
      The relay didn't return a NIP-11 document from your browser. The values above come from monitors.
    </p>
  {:else}
    <div class="validation" data-valid={view ? String(view.valid) : 'pending'}>
      {#if !view}
        <p class="muted">validating…</p>
      {:else if view.issues.length === 0}
        <p>schema · valid</p>
      {:else}
        <p>schema · {view.valid ? 'valid with warnings' : 'invalid'} · {view.issues.length} issues</p>
        <ul class="issues">
          {#each view.issues as issue, i (i)}
            <li data-level={issue.level}><code>{issue.pointer || '/'}</code> {issue.message}</li>
          {/each}
        </ul>
      {/if}
    </div>
    <details>
      <summary>raw document</summary>
      <pre class="json">{raw}</pre>
    </details>
  {/if}
</div>
