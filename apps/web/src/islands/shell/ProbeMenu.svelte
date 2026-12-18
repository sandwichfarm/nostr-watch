<script lang="ts">
  import { onMount } from 'svelte'
  import { localMonitor } from '../../local/monitor.ts'
  import { PROBE_MODES, modeLabel, type Mode } from '../../local/modes.ts'
  import { prefs } from '../../prefs/store.ts'

  let { trigger, panel }: { trigger: HTMLButtonElement; panel: HTMLElement } = $props()
  let info = $state<Mode | null>(null)
  const descriptions = {
    fallback:
      'No supplemental checks. You can still run a manual test or use local fallback when live sources are unavailable.',
    exhaustive:
      'Check every relay in parallel, as fast as your browser allows. This uses the most bandwidth.',
    passive: 'Check every relay gradually in the background. Start one connection every two seconds.',
    opportunistic: 'Check a relay when you visit its page. You can also start a check manually.',
  }

  function choose(mode: Mode) {
    panel.hidePopover()
    trigger.focus({ preventScroll: true })
    if (mode !== 'fallback' && mode === $localMonitor.mode && $localMonitor.stopped) localMonitor.resume()
    else prefs().set('local.mode', mode)
  }

  onMount(() => {
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>('[aria-pressed]')]
    const move = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const n = buttons.length
      const next = { ArrowDown: (i + 1) % n, ArrowUp: (i + n - 1) % n, Home: 0, End: n - 1 }[event.key]
      if (i < 0 || next === undefined) return
      event.preventDefault()
      buttons[next]?.focus()
    }
    buttons.find((b) => b.getAttribute('aria-pressed') === 'true')?.focus({ preventScroll: true })
    panel.addEventListener('keydown', move)
    return () => panel.removeEventListener('keydown', move)
  })
</script>

<div class="probe-panel">
  <div class="px-label">supplemental local probes</div>
  {#each PROBE_MODES as mode (mode)}
    {@const name = modeLabel(mode)}
    {@const selected = $localMonitor.mode === mode}
    {@const paused = selected && mode !== 'fallback' && $localMonitor.stopped}
    <div class="choice" class:selected>
      <button type="button" class="mode" aria-pressed={selected} onclick={() => choose(mode)}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          {#if selected}
            <path d="m2 8 4 4 8-8" stroke="currentColor" stroke-width="1.8" />
          {/if}
        </svg>
        {name}
        {#if mode === 'fallback'}
          <small>default</small>
        {:else if paused}
          <small><span class="sr-only">paused, </span>resume</small>
        {/if}
      </button>
      <div
        role="presentation"
        onpointerenter={(e) => {
          if (e.pointerType === 'mouse') info = mode
        }}
        onpointerleave={(e) => {
          if (e.pointerType === 'mouse' && info === mode) info = null
        }}
      >
        <button
          type="button"
          class="info"
          aria-label={`About ${name} mode`}
          aria-describedby={info === mode ? 'probe-tip' : undefined}
          onfocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) info = mode
          }}
          onblur={() => {
            if (info === mode) info = null
          }}
          onclick={(e) => {
            info = 'pointerType' in e && e.pointerType === 'touch' && info === mode ? null : mode
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="6.4" />
            <path stroke-linecap="round" d="M8 7.4v3.7M8 4.9v.1" />
          </svg>
        </button>
        {#if info === mode}
          <div id="probe-tip" role="tooltip">
            <strong>{name}</strong>
            {descriptions[mode]}
          </div>
        {/if}
      </div>
    </div>
  {/each}
  <a href="/monitors/local/">
    local tests
    <span>
      {#if $localMonitor.pending}
        {$localMonitor.pending.toLocaleString()} remaining
      {:else if $localMonitor.fallback && !$localMonitor.error}
        fallback active
      {/if}
      <span aria-hidden="true">→</span>
    </span>
  </a>
</div>

<style>
  .probe-panel {
    padding: 6px;
    font: 13px/1.4 var(--font-ui);
    display: grid;
    gap: 2px;
  }
  .px-label {
    padding: 6px 8px 8px;
    color: var(--muted);
  }
  .choice {
    display: flex;
    position: relative;
    border-radius: var(--radius-s);
  }
  .choice:hover,
  .choice:has(:focus-visible) {
    background: var(--surface-2);
  }
  .selected {
    background: color-mix(in srgb, var(--primary) 10%, transparent);
    color: var(--primary-text);
  }
  button,
  a {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 0 10px;
    min-height: 36px;
    border: 0;
    border-radius: var(--radius-s);
    font: inherit;
    color: inherit;
    background: none;
    cursor: pointer;
  }
  .mode {
    flex: 1;
  }
  small {
    color: var(--muted);
    font-size: 11px;
  }
  .info {
    color: var(--muted);
    opacity: 0;
  }
  .choice:hover .info,
  .choice:has(:focus-visible) .info {
    opacity: 1;
  }
  .info:hover,
  .info:focus-visible,
  .info[aria-describedby] {
    color: var(--primary-text);
    opacity: 1;
  }
  [role='tooltip'] {
    position: absolute;
    left: calc(100% + 14px);
    bottom: 0;
    width: 225px;
    padding: 12px 14px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 6px 22px #0003;
    color: var(--fg);
    font-size: 12px;
    line-height: 1.5;
    text-wrap: pretty;
  }
  strong {
    display: block;
    margin-bottom: 4px;
    font-weight: 600;
    color: var(--primary-text);
  }
  a {
    justify-content: space-between;
    margin-top: 4px;
    padding-top: 4px;
    border-top: 1px solid var(--rule);
    border-radius: 0;
    color: var(--muted);
    text-decoration: none;
  }
  a:hover,
  a:focus-visible {
    color: var(--primary-text);
  }
  @media (hover: none), (pointer: coarse) {
    button,
    a {
      min-height: 44px;
    }
    .info {
      opacity: 1;
      min-width: 44px;
      justify-content: center;
    }
  }
  @media (min-width: 540px) {
    .choice:nth-child(-n + 3) [role='tooltip'] {
      top: 0;
      bottom: auto;
    }
    /* Keep the explanation visible as the pointer crosses the gap. */
    [role='tooltip']::before {
      content: '';
      position: absolute;
      inset: 0 100% 0 auto;
      width: 16px;
    }
  }
  @media (max-height: 410px) {
    button,
    a {
      min-height: 32px;
    }
    .probe-panel {
      gap: 0;
      padding: 4px;
    }
    .px-label {
      padding-block: 4px;
    }
  }
  @media (max-width: 539px) {
    .choice {
      position: static;
    }
    [role='tooltip'] {
      inset: auto 0 calc(100% + 8px);
      width: auto;
    }
    @media (max-height: 510px) {
      [role='tooltip'] {
        bottom: auto;
        top: 0;
      }
      .choice:nth-child(-n + 3) [role='tooltip'] {
        top: auto;
        bottom: 0;
      }
    }
  }
</style>
