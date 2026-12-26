<!-- styles travel with the component: the modal loads on its first open, and so should its CSS -->
<svelte:options css="injected" />

<script lang="ts">
  import { onMount } from 'svelte'
  import type { Credit } from './data.ts'
  import type { CreditLookup } from './profiles.ts'

  let {
    who,
    lookup,
    relays,
    back,
  }: { who: Credit; lookup: CreditLookup; relays: string[]; back: () => void } = $props()
  const PRESETS = [21, 210, 1000, 5000, 21000]
  // undefined while the profile is being read; null when it names no Lightning address
  let address = $state<string | null>()
  let amount = $state(1000)
  let busy = $state(false)
  let error = $state('')
  let copied = $state(false)
  let invoice = $state('')
  let qr = $state('')
  const abort = new AbortController()

  // no relay answered: say so and let the visitor ask again, rather than claim the profile has no address
  let unreachable = $state(false)

  function find() {
    address = undefined
    unreachable = false
    void lookup(who.pubkey).then((profile) => {
      if (abort.signal.aborted) return
      address = profile.address
      unreachable = !profile.address && !profile.answered
    })
  }
  onMount(() => {
    find()
    return () => abort.abort()
  })

  async function create(event: SubmitEvent) {
    event.preventDefault()
    if (busy || !address || !Number.isSafeInteger(amount) || amount < 1) return
    busy = true
    error = ''
    try {
      const { requestInvoice } = await import('../../watch/zap.ts')
      const answer = await requestInvoice({ pubkey: who.pubkey, address }, amount, relays, abort.signal)
      if (abort.signal.aborted) return
      invoice = answer.invoice
      // The invoice stays usable through the wallet link and the copy button if it is too long for a QR.
      try {
        const { renderSVG } = await import('uqr')
        const svg = renderSVG(invoice.toUpperCase(), { border: 3, ecc: 'M', pixelSize: 4 })
        qr = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      } catch {
        qr = ''
      }
    } catch (e) {
      if (!abort.signal.aborted)
        error = e instanceof Error && e.name !== 'AbortError' ? e.message : 'Could not create an invoice.'
    } finally {
      busy = false
    }
  }

  async function copy(event: MouseEvent) {
    try {
      await navigator.clipboard.writeText(invoice)
      copied = true
    } catch {
      ;(event.currentTarget as HTMLElement).closest('.side')?.querySelector('input')?.select()
    }
  }
</script>

<section class="zap" aria-label={`zap ${who.name}`}>
  <div class="head">
    <button class="btn xs ghost" type="button" onclick={back}><span aria-hidden="true">←</span> back</button>
    <span class="label">zap</span>
  </div>
  <div class="body" class:has-invoice={!!invoice}>
    <h3><span aria-hidden="true">⚡</span> Zap {who.name}</h3>
    <p class="addr">
      {#if address === undefined}finding their Lightning address…
      {:else if address}{address}
      {:else if unreachable}could not reach their profile.
        <button class="again" type="button" onclick={find}>try again</button>
      {:else}no Lightning address on this profile{/if}
    </p>
    {#if invoice}
      <div class="step invoice">
        {#if qr}<img class="qr" src={qr} alt="Lightning invoice QR code" />{/if}
        <div class="side">
          <strong>{amount.toLocaleString('en-US')} sats</strong>
          <input
            aria-label="Lightning invoice"
            value={invoice}
            readonly
            onfocus={(e) => e.currentTarget.select()}
          />
          <div class="acts">
            <button class="btn sm" type="button" onclick={copy}>{copied ? 'Copied' : 'Copy invoice'}</button>
            <a class="btn sm primary" data-astro-reload href={'lightning:' + invoice}>Open wallet</a>
          </div>
        </div>
      </div>
    {:else}
      <form class="step" onsubmit={create}>
        <label for="credits-amount">Amount in sats</label>
        <div class="amount">
          <input
            id="credits-amount"
            type="number"
            step="1"
            min="1"
            required
            bind:value={amount}
            disabled={busy}
          />
          <span>sats</span>
        </div>
        <div class="presets">
          {#each PRESETS as n (n)}
            <button
              class="chip"
              type="button"
              disabled={busy}
              aria-pressed={amount === n}
              onclick={() => (amount = n)}>{n.toLocaleString('en-US')}</button
            >
          {/each}
        </div>
        <button class="btn primary wide" type="submit" disabled={busy || !address}>
          <span aria-hidden="true">⚡</span>
          {busy ? 'Creating invoice…' : 'Create invoice'}
        </button>
        {#if error}<p class="fine warn-text" role="alert" title={error}>{error}</p>
        {:else}<p class="fine">You pay from your own wallet. Nothing is charged here.</p>{/if}
      </form>
    {/if}
  </div>
</section>

<style>
  .zap {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-4);
    min-width: 0;
    min-height: 0;
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding-right: 26px;
    min-height: 26px;
  }
  .label {
    font: var(--fs-label) / var(--lh-label) var(--font-label);
    letter-spacing: var(--track-label);
    text-transform: uppercase;
    color: var(--muted);
  }
  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: center;
    justify-items: center;
    gap: 6px;
    text-align: center;
  }
  h3 {
    margin: 0;
    font: var(--w-display) var(--fs-h1) / var(--lh-h1) var(--font-display);
  }
  .addr {
    margin: 0 0 6px;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 12px var(--font-num);
    color: var(--muted);
  }
  .step {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    width: min(320px, 100%);
    margin: 0;
  }
  .again {
    all: unset;
    cursor: pointer;
    color: var(--primary-text);
    text-decoration: underline;
  }
  .again:focus-visible {
    outline: 2px solid var(--live);
    outline-offset: 2px;
  }
  label {
    font-size: 12px;
    color: var(--muted);
    text-align: left;
  }
  .amount {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    height: 38px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--bg);
  }
  .amount:focus-within {
    border-color: var(--live);
  }
  .amount input {
    all: unset;
    flex: 1;
    min-width: 0;
    text-align: left;
    font: 18px var(--font-num);
    appearance: textfield;
  }
  .amount span {
    color: var(--muted);
    font-size: 12px;
  }
  .presets {
    display: flex;
    gap: 4px;
  }
  .presets .chip {
    flex: 1;
    min-width: 0;
    padding: 0;
    justify-content: center;
  }
  .btn {
    justify-content: center;
  }
  .btn.wide {
    height: 34px;
  }
  .btn:disabled {
    color: var(--muted);
    cursor: default;
  }
  .fine {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11.5px;
    color: var(--muted);
  }
  .fine.warn-text {
    color: var(--warn-text);
  }
  .invoice {
    justify-items: center;
  }
  .qr {
    width: min(190px, 100%);
    aspect-ratio: 1;
    border-radius: var(--radius-s);
    background: #fff;
  }
  .side {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    width: 100%;
    min-width: 0;
  }
  .side input {
    width: 100%;
    box-sizing: border-box;
    height: 26px;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    background: var(--bg);
    color: var(--muted);
    font: 11px var(--font-num);
  }
  .acts {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  /* a narrow column: one action per row */
  .body {
    container-type: inline-size;
  }
  @container (max-width: 250px) {
    .acts {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 559px) {
    .zap {
      padding: var(--sp-3);
    }
  }
  /* a phone on its side: the code beside its actions, and no room spent on the heading */
  @media (max-height: 540px) {
    .invoice {
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      width: min(440px, 100%);
      gap: 12px;
    }
    .qr {
      width: 112px;
    }
    .acts {
      grid-template-columns: minmax(0, 1fr);
    }
    h3 {
      font-size: 15px;
    }
    .addr {
      margin: 0;
    }
    .has-invoice :is(h3, .addr),
    .fine:not(.warn-text) {
      display: none;
    }
  }
</style>
