<script lang="ts">
  // relay · info (mockups js/pages/relay-info.js): validation and limits as a pair, then the fields and the
  // document with its line numbers, errors pinned to their lines. The document is fetched live from the relay
  // (through the NIP-11 policy and the service-worker broker); until it arrives, or when it can't be fetched,
  // the fields are the ones the build snapshot keeps. Everything renders as text, never as HTML.
  import { onDestroy, onMount } from 'svelte'
  import { fetchRelayInformation } from '../../security/nip11-fetch'
  import { fetchRemote } from '../../security/remote-fetch'
  import { safeHttpUrl } from '../../security/urls'
  import { nipHref } from '../../layouts/relay-view'
  import {
    docText,
    jsonLines,
    snapshotDoc,
    type KnownNip11,
    type ValidationIssue,
    type ValidationView,
  } from './relay-models'

  type Phase = 'static' | 'loading' | 'ready' | 'unavailable'
  let {
    url,
    known,
    requirements = null,
    phase: initialPhase = 'loading',
  }: {
    url: string
    known: KnownNip11
    /** what monitors report in their R tags, shown while there is no live limitation object */
    requirements?: { auth: boolean; payment: boolean; pow: boolean } | null
    phase?: Phase
  } = $props()

  // svelte-ignore state_referenced_locally
  let phase: Phase = $state(initialPhase)
  let live = $state<Record<string, unknown> | null>(null)
  let view = $state<ValidationView | null>(null)
  let viewer: HTMLPreElement | undefined = $state()
  let worker: Worker | null = null
  let alive = true

  const doc = $derived(live ?? snapshotDoc(known))
  const lines = $derived(jsonLines(doc).slice(0, 2000))
  const errAt = $derived(issuesAt('error'))
  const noteAt = $derived(issuesAt('warning'))
  const errors = $derived(view?.issues.filter((i) => i.level === 'error') ?? [])
  const limits = $derived.by(() => {
    const lim = live?.limitation
    return lim && typeof lim === 'object' && !Array.isArray(lim)
      ? Object.entries(lim as Record<string, unknown>).slice(0, 40)
      : []
  })
  const nips = $derived(
    Array.isArray(doc.supported_nips)
      ? (doc.supported_nips as unknown[])
          .filter((n): n is number => Number.isInteger(n) && (n as number) >= 0)
          .slice(0, 200)
      : [],
  )
  const link = (v: unknown) => {
    const safe = safeHttpUrl(typeof v === 'string' ? v : '')
    return safe ? { href: safe, label: safe.replace(/^https?:\/\//, '').replace(/\/$/, '') } : null
  }
  const fields = $derived([
    ['name', docText(doc.name)],
    ['contact', docText(doc.contact)],
    ['version', docText(doc.version)],
    ['countries', docText(doc.relay_countries)],
    ['languages', docText(doc.language_tags)],
    ['tags', docText(doc.tags)],
  ] as const)
  const value = (k: string) => fields.find(([f]) => f === k)?.[1] ?? ''

  function issuesAt(level: ValidationIssue['level']): Map<string, ValidationIssue[]> {
    const m = new Map<string, ValidationIssue[]>()
    for (const i of view?.issues ?? [])
      if (i.level === level) m.set(i.pointer, [...(m.get(i.pointer) ?? []), i])
    return m
  }

  function show(pointer: string) {
    const el = viewer?.querySelector<HTMLElement>(`[data-ptr="${CSS.escape(pointer)}"]`)
    if (!el) return
    el.scrollIntoView({ block: 'center' })
    el.classList.add('ping')
    setTimeout(() => el.classList.remove('ping'), 1200)
  }

  onMount(async () => {
    if (phase !== 'loading') return
    try {
      // Through the service-worker broker (parity item 15) with the NIP-11 policy (item 14).
      const got = await fetchRelayInformation(url, { fetchImpl: fetchRemote })
      if (!alive) return
      live = got
      phase = 'ready'
      worker = new Worker(new URL('../../workers/relay-validate.worker.ts', import.meta.url), {
        type: 'module',
      })
      worker.onmessage = (e: MessageEvent<{ id: number; view: ValidationView }>) => {
        view = e.data.view
        worker?.terminate()
        worker = null
      }
      worker.postMessage({ id: 1, doc: got })
    } catch {
      if (alive) phase = 'unavailable'
    }
  })

  onDestroy(() => {
    alive = false
    worker?.terminate()
  })
</script>

{#snippet kvText(k: string)}{#if value(k)}{value(k)}{:else}<span class="faint">—</span>{/if}{/snippet}
{#snippet kvLink(v: unknown)}{@const l = link(v)}{#if l}<a
      href={l.href}
      rel="noopener noreferrer"
      target="_blank">{l.label}</a
    >{:else}<span class="faint">—</span>{/if}{/snippet}

<div class="nip11-live" data-phase={phase}>
  <div class="grid-2 pair section">
    <section class="panel" id="validation" data-reveal="card">
      <div class="panel-head">
        <h2 class="px-label">validation</h2>
        <span class="end">
          {#if phase === 'ready' && view}
            {#if !errors.length}<span class="badge ok">✓ valid against the NIP-11 schema</span>{:else}<span
                class="badge bad">{errors.length} error{errors.length > 1 ? 's' : ''}</span
              >{/if}
          {:else if phase === 'ready' || phase === 'loading'}<span class="badge">checking…</span>
          {:else if phase === 'static'}<span class="badge">in your browser</span>
          {:else}<span class="badge">no document</span>{/if}
        </span>
      </div>
      <div class="validation" data-valid={view ? String(view.valid) : 'pending'}>
        {#if phase === 'ready' && view}
          {#each view.issues as issue, i (i)}
            <div class="issue {issue.level === 'error' ? 'err' : 'note'}" data-level={issue.level}>
              <code class="ptr">{issue.pointer || '/'}</code><span>{issue.message}</span><button
                type="button"
                class="btn xs ghost"
                onclick={() => show(issue.pointer)}>show</button
              >
            </div>
          {/each}
          {#if !view.issues.length}<p class="muted">No errors and no non-standard fields.</p>{/if}
          <p class="muted note">
            Schema: schemata.nostr.watch/document/info (draft-07). Errors break the spec; notes are fields
            NIP-11 does not define, which clients ignore.
          </p>
        {:else if phase === 'ready' || phase === 'loading'}
          <p class="muted">fetching the live NIP-11 document…</p>
        {:else if phase === 'static'}
          <p class="muted">
            Schema validation of the live NIP-11 document runs in your browser, with JavaScript.
          </p>
        {:else}
          <p class="muted">
            The relay didn't return a NIP-11 document to your browser, so there is nothing to validate. The
            fields below are the ones monitors reported.
          </p>
        {/if}
      </div>
    </section>
    <section class="panel" data-reveal="card">
      <div class="panel-head"><h2 class="px-label">limits</h2></div>
      {#if limits.length}
        <dl class="kv">
          {#each limits as [k, v] (k)}<dt>{k.replace(/_/g, ' ')}</dt>
            <dd>{typeof v === 'boolean' ? (v ? 'yes' : 'no') : docText(v) || String(v ?? '')}</dd>{/each}
        </dl>
      {:else if live}
        <p class="muted">This relay publishes no limitation object.</p>
      {:else if requirements}
        <p class="muted">
          No live limitation object. Monitors report: auth {requirements.auth ? 'required' : 'no'} · payment {requirements.payment
            ? 'required'
            : 'no'} · pow {requirements.pow ? 'yes' : 'no'}.
        </p>
      {:else}
        <p class="muted">No live limitation object.</p>
      {/if}
    </section>
  </div>
  <div class="grid-2 section">
    <section class="panel" data-reveal="card">
      <div class="panel-head"><h2 class="px-label">fields</h2></div>
      <dl class="kv">
        <dt>name</dt>
        <dd>{@render kvText('name')}</dd>
        <dt>description</dt>
        <dd>
          {#if docText(doc.description)}<span class="prose">{docText(doc.description)}</span>{:else}<span
              class="faint">—</span
            >{/if}
        </dd>
        <dt>pubkey</dt>
        <dd>
          {#if docText(doc.pubkey)}<code class="ellipsis">{docText(doc.pubkey)}</code>{:else}<span
              class="faint">—</span
            >{/if}
        </dd>
        <dt>contact</dt>
        <dd>{@render kvText('contact')}</dd>
        <dt>software</dt>
        <dd>{@render kvLink(doc.software)}</dd>
        <dt>version</dt>
        <dd>{@render kvText('version')}</dd>
        <dt>nips</dt>
        <dd>
          {#if nips.length}<div class="chips">
              {#each nips as n (n)}<a class="chip xs" href={nipHref(n)}>{n}</a>{/each}
            </div>{:else}<span class="faint">—</span>{/if}
        </dd>
        <dt>countries</dt>
        <dd>{@render kvText('countries')}</dd>
        <dt>languages</dt>
        <dd>{@render kvText('languages')}</dd>
        <dt>tags</dt>
        <dd>{@render kvText('tags')}</dd>
        <dt>posting policy</dt>
        <dd>{@render kvLink(doc.posting_policy)}</dd>
        <dt>payments</dt>
        <dd>{@render kvLink(doc.payments_url)}</dd>
      </dl>
    </section>
    <section class="panel flush" data-reveal="card">
      <div class="panel-head">
        <h2 class="px-label">document</h2>
        <span class="end">{live ? 'live · as your browser fetched it' : 'the fields the snapshot keeps'}</span
        >
      </div>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrollable region must take keyboard focus: axe scrollable-region-focusable) -->
      <pre
        class="json-view"
        aria-label="NIP-11 document"
        tabindex="0"
        bind:this={viewer}>{#each lines as l, i (i)}{@const e = errAt.get(l.p)}{@const w = noteAt.get(
            l.p,
          )}<span class="jl {e ? 'err' : w ? 'note' : ''}" data-ptr={l.p}
            ><i class="ln" data-n={i + 1}></i>{l.t}{#if e}<em>{`  ← ${e[0]!.message}`}</em>{:else if w}<em
                >{`  ← ${w[0]!.message}`}</em
              >{/if}</span
          >{/each}</pre>
    </section>
  </div>
</div>
