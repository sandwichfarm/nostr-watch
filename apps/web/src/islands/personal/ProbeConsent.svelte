<script lang="ts">
  import { localMonitor } from '../../local/monitor.ts'

  let dialog: HTMLDialogElement
  let cancel = $state<HTMLButtonElement>()
  let remember = $state(false)
  const request = $derived($localMonitor.consent)
  const relays = $derived(
    request?.count ? `${request.count.toLocaleString()} relay${request.count === 1 ? '' : 's'}` : 'relays',
  )

  $effect(() => {
    if (!request) return
    remember = false
    function open() {
      if (document.querySelector('dialog[open]')) return
      document.removeEventListener('close', open, true)
      dialog.showModal()
      cancel?.focus({ preventScroll: true })
    }
    document.addEventListener('close', open, true)
    open()
    return () => {
      document.removeEventListener('close', open, true)
      dialog.close()
    }
  })
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="probe-title"
  aria-describedby="probe-reason probe-privacy"
  onkeydown={(event) => event.stopPropagation()}
  oncancel={(event) => {
    event.preventDefault()
    localMonitor.declineProbes()
  }}
>
  {#if request}
    <div class="content">
      <div>
        <h2 id="probe-title" class="px-h2">Allow local probes?</h2>
        <p id="probe-reason">
          {#if request.reason === 'fallback'}
            Live sources are unavailable. Your browser can connect directly to
            {request.url
              ? 'this relay'
              : request.lists
                ? 'the relays in your chosen lists'
                : 'all current and newly discovered relays'} until live data returns.
          {:else if request.reason === 'exhaustive'}
            Exhaustive mode checks all known relays in parallel and repeats while this tab is open.
          {:else if request.reason === 'passive'}
            Passive mode checks all known relays in the background, starting one every two seconds.
          {:else if request.reason === 'opportunistic'}
            Opportunistic mode checks each relay when you visit its page.
          {:else if request.reason === 'lists'}
            Lists mode checks only the relays in the lists you chose, including relays you add to them later.
          {:else if request.reason === 'network'}
            Your browser will check {relays} in your network once.
          {:else if request.reason === 'sweep'}
            Your browser will run a one-time check of {request.count ? relays : 'all known relays'}.
          {:else}
            Your browser will check this relay once.
          {/if}
          {#if request.url}<code>{request.url}</code>{/if}
        </p>
      </div>
      <p id="probe-privacy">
        <strong>Each relay you check can see your IP address.</strong>
        Probes request one note and a count of events in the past hour. They never sign in, sign events or publish
        anything. Results stay in this browser.
      </p>
      <div>
        <label>
          <input type="checkbox" bind:checked={remember} aria-describedby="probe-remember" />
          Don't ask me again
        </label>
        <p id="probe-remember">Allow all future checks in this browser. Reset in Local tests.</p>
      </div>
    </div>
    <footer>
      <button type="button" class="btn" bind:this={cancel} onclick={() => localMonitor.declineProbes()}>
        cancel
      </button>
      <button type="button" class="btn primary" onclick={() => localMonitor.allowProbes(remember)}>
        allow local probes
      </button>
    </footer>
  {/if}
</dialog>

<style>
  dialog {
    position: fixed;
    inset: 0;
    margin: auto;
    padding: 0;
    width: min(440px, 94 * var(--vw));
    max-height: calc(92 * var(--dvh));
    overscroll-behavior: contain;
    background: var(--surface);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 18px 52px #0004;
    font: 14px/1.5 var(--font-prose);
    text-align: left;
    white-space: normal;
  }
  dialog::backdrop {
    background: var(--overlay);
    backdrop-filter: blur(3px);
  }
  .content {
    display: grid;
    gap: 16px;
    padding: 20px;
  }
  h2 {
    margin: 0 0 6px;
    font-size: 19px;
    line-height: 1.3;
  }
  p {
    text-wrap: pretty;
    margin: 0;
  }
  code {
    display: block;
    margin-top: 6px;
    overflow-wrap: anywhere;
    font-size: 13px;
    color: var(--primary-text);
  }
  #probe-privacy {
    border-radius: var(--radius-s);
    background: var(--surface-2);
    padding: 12px;
  }
  strong {
    display: block;
    margin-bottom: 3px;
  }
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-weight: 600;
  }
  input {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--primary);
  }
  #probe-remember {
    margin: 3px 0 0 24px;
    color: var(--muted);
    font-size: 13px;
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 20px;
    border-top: 1px solid var(--border);
  }
  .btn {
    min-height: 36px;
  }
  @media (pointer: coarse) {
    .btn,
    label {
      min-height: 44px;
    }
  }
</style>
