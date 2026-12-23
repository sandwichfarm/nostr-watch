<script module lang="ts">
  export interface Recipient {
    pubkey: string
    name: string
    address: string
    role: 'operator' | 'monitor'
  }
</script>

<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import Icon from './Icon.svelte'

  let {
    recipient,
    initialAmount,
    relays,
    dismiss,
  }: {
    recipient: Recipient
    initialAmount: number
    relays: string[]
    dismiss: () => void
  } = $props()
  let dialog: HTMLDialogElement
  let amount = $state(untrack(() => initialAmount))
  let busy = $state(false)
  let closing = $state(false)
  let error = $state('')
  let copied = $state(false)
  let result = $state.raw<{ invoice: string; zap: boolean } | null>(null)
  let qr = $state('')
  const abort = new AbortController()

  onMount(() => {
    dialog.showModal()
    return () => abort.abort()
  })

  async function close() {
    if (closing) return
    closing = true
    abort.abort()
    await tick()
    await Promise.allSettled(dialog.getAnimations().map((a) => a.finished))
    dialog.close()
    dismiss()
  }

  async function create(event: SubmitEvent) {
    event.preventDefault()
    if (busy || closing || !Number.isSafeInteger(amount) || amount < 1) return
    busy = true
    error = ''
    try {
      const { requestInvoice } = await import('./zap.ts')
      if (closing) return
      const answer = await requestInvoice(recipient, amount, relays, abort.signal)
      if (closing) return
      result = answer
      // The invoice stays usable via the wallet link and copy button even if it is too long for a QR.
      try {
        const { renderSVG } = await import('uqr')
        const svg = renderSVG(answer.invoice.toUpperCase(), { border: 4, ecc: 'M', pixelSize: 4 })
        qr = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      } catch {
        qr = ''
      }
    } catch (e) {
      if (!closing) error = e instanceof Error ? e.message : 'Could not create an invoice. Try again.'
    } finally {
      busy = false
    }
  }

  async function copy() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.invoice)
      copied = true
      error = ''
    } catch {
      dialog.querySelector<HTMLInputElement>('input[readonly]')?.select()
      error = 'Select and copy the invoice below.'
    }
  }
</script>

<dialog
  bind:this={dialog}
  id="zap-dialog"
  class:closing
  aria-labelledby="zap-name"
  aria-describedby="zap-address"
  oncancel={(event) => event.preventDefault()}
>
  <div class="top">
    <span><Icon name="zap" /> Zap {recipient.role === 'monitor' ? 'monitor' : 'relay operator'}</span>
    <button class="dismiss" aria-label="Close zap dialog" onclick={close}><Icon name="close" /></button>
  </div>
  <h2 id="zap-name">{recipient.name}</h2>
  <p id="zap-address">{recipient.address}</p>
  {#if result}
    <section aria-label="Lightning invoice">
      <strong>{amount.toLocaleString('en-US')} sats</strong>
      {#if qr}
        <img src={qr} alt="Lightning invoice QR code" />
      {/if}
      <p>{result.zap ? 'Anonymous zap' : 'Lightning payment · no Nostr receipt'}</p>
      <input
        aria-label="Lightning invoice"
        value={result.invoice}
        readonly
        onfocus={(e) => e.currentTarget.select()}
      />
      <div class="actions">
        <button onclick={copy}>{copied ? 'Copied' : 'Copy invoice'}</button>
        <a class="primary" data-astro-reload href={'lightning:' + result.invoice}>Open wallet</a>
      </div>
    </section>
  {:else}
    <form onsubmit={create}>
      <label for="zap-amount">Amount in sats</label>
      <div class="amount">
        <input id="zap-amount" type="number" step="1" min="1" required bind:value={amount} disabled={busy} />
        <span>sats</span>
      </div>
      <div class="presets">
        {#each [21, 100, 500, 1000] as n}
          <button type="button" disabled={busy} aria-pressed={amount === n} onclick={() => (amount = n)}
            >{n.toLocaleString('en-US')}</button
          >
        {/each}
      </div>
      <button class="primary" type="submit" disabled={busy}>
        <Icon name="zap" />{busy ? 'Creating invoice…' : 'Create invoice'}
      </button>
      <p>Anonymous zap · Confirm payment in your wallet.</p>
    </form>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <button class="close" onclick={close}>Close</button>
</dialog>

<style>
  dialog {
    --mint: #66ffd0;
    --rule: #28504c;
    --mono: 'Geist Mono', monospace;
    width: min(410px, calc(100 * var(--vw) - 28px));
    max-height: calc(100 * var(--dvh) - 28px);
    padding: 18px clamp(18px, 5vw, 28px) 12px;
    color-scheme: dark;
    color: #e4faf2;
    font:
      14px/1.45 Geist,
      sans-serif;
    background: #071516;
    border: 1px solid #39685e;
    border-radius: 10px;
    box-shadow: 0 24px 96px #0009;
    text-align: left;
    overscroll-behavior: contain;
    transition:
      opacity 200ms ease,
      transform 200ms ease;
  }
  dialog::backdrop {
    background: #01101280;
    backdrop-filter: blur(4px);
    transition:
      background-color 240ms ease,
      backdrop-filter 200ms ease;
  }
  dialog.closing {
    opacity: 0;
    transform: translateY(6px) scale(0.985);
  }
  dialog.closing::backdrop {
    background: transparent;
    backdrop-filter: blur(0);
  }
  @starting-style {
    dialog[open] {
      opacity: 0;
      transform: translateY(6px) scale(0.985);
    }
    dialog[open]::backdrop {
      background: transparent;
      backdrop-filter: blur(0);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    dialog,
    dialog::backdrop {
      transition: none;
    }
  }
  .top,
  .top span,
  .amount,
  .actions,
  .presets,
  button,
  a {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .top {
    justify-content: space-between;
    font: 550 12px var(--mono);
    letter-spacing: 1.65px;
    text-transform: uppercase;
    color: #ffba68;
  }
  :global(#zap-dialog svg) {
    width: 18px;
    height: 18px;
    stroke: currentColor;
    fill: none;
    stroke-width: 1.75;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  button,
  a,
  input {
    border: 1px solid var(--rule);
    background: transparent;
    border-radius: 5px;
    min-width: 0;
    height: 42px;
    flex: 1;
    color: inherit;
    font-weight: 500;
  }
  button,
  a {
    cursor: pointer;
    text-decoration: none;
  }
  button:disabled {
    opacity: 0.65;
    cursor: progress;
  }
  button:hover,
  button[aria-pressed='true'] {
    color: var(--mint);
    border-color: #417b70;
    background: #12362d;
  }
  .dismiss,
  .close {
    color: #a7c3bd;
    border-color: transparent;
  }
  .dismiss {
    flex: 0 0 42px;
    margin-right: -10px;
  }
  .close {
    width: 100%;
    margin-top: 10px;
  }
  h2 {
    margin: 8px 0 3px;
    font:
      540 32px/1.08 Geist,
      sans-serif;
    letter-spacing: -0.04em;
    overflow-wrap: anywhere;
  }
  p {
    color: #a7c3bd;
    font-size: 13px;
    margin: 12px 0 0;
    text-align: center;
  }
  #zap-address {
    font: 13px var(--mono);
    margin: 7px 0 20px;
    text-align: left;
    overflow-wrap: anywhere;
  }
  section,
  form {
    border-top: 1px solid var(--rule);
    padding-top: 20px;
  }
  label,
  .amount span {
    color: #bdd9d1;
  }
  .amount {
    margin: 8px 0 10px;
    padding: 3px 14px;
    border: 1px solid #39685e;
    background: #030d0e;
    border-radius: 5px;
    font: 14px var(--mono);
  }
  .amount input {
    font: 24px var(--mono);
    padding: 0;
    border: 0;
    outline: none;
    appearance: textfield;
  }
  .amount:focus-within {
    outline: 1px solid var(--mint);
  }
  .presets {
    font: 13px var(--mono);
    margin-bottom: 20px;
  }
  .primary {
    width: 100%;
    background: var(--mint);
    color: #031c16;
    border-color: transparent;
    font-weight: 630;
  }
  .primary:hover {
    color: #031c16;
    background: #9fffe0;
  }
  section {
    text-align: center;
  }
  strong {
    font:
      26px Pixel,
      var(--mono);
  }
  img {
    display: block;
    margin: 14px auto 0;
    width: min(244px, 100%, calc(34 * var(--dvh)));
    aspect-ratio: 1;
    border-radius: 5px;
  }
  input[readonly] {
    width: 100%;
    font: 12px var(--mono);
    color: #a7c3bd;
    height: 36px;
    padding: 0 9px;
    margin: 14px 0 10px;
  }
  .error {
    color: #ffb885;
  }
</style>
