<script lang="ts">
  import { onMount, tick } from 'svelte'
  import Icon from './Icon.svelte'
  import { sceneSeconds } from './pacing.ts'
  import {
    bounded,
    displaySetting,
    watchDefaults,
    watchRanges,
    type RangeKey,
    type WatchPreferences,
  } from './preferences.ts'

  let {
    settings,
    configure,
    dismiss,
    sound,
    toggleSound,
    saved,
  }: {
    settings: WatchPreferences
    configure: (settings: WatchPreferences, resetZoom?: boolean) => void
    dismiss: () => void
    sound: boolean
    toggleSound: () => void
    saved: boolean
  } = $props()

  const sections = ['Timing', 'Visuals', 'Sound', 'Data'] as const
  let section = $state<(typeof sections)[number]>('Timing')
  let dialog: HTMLDialogElement
  let content: HTMLElement
  let closing = $state(false)
  const estimate = (recent: number) =>
    Math.round(sceneSeconds('sweep', settings.batchSize, 0, recent, settings))

  onMount(() => dialog.showModal())

  function change(key: RangeKey, value: number) {
    const next = { ...settings, [key]: bounded(key, value) }
    if (key === 'traceMin') next.traceMax = Math.max(next.traceMax, next.traceMin)
    if (key === 'traceMax') next.traceMin = Math.min(next.traceMin, next.traceMax)
    configure(next)
  }

  async function close() {
    if (closing) return
    closing = true
    await tick()
    await Promise.allSettled(dialog.getAnimations().map((animation) => animation.finished))
    dialog.close()
    dismiss()
  }
</script>

{#snippet slider(key: RangeKey)}
  {@const spec = watchRanges[key]}
  {@const value = settings[key]}
  {@const formatted = displaySetting(key, value)}
  <div class="setting" class:primary={key === 'sceneMultiplier'}>
    <label for={'live-' + key}>{spec.label}</label>
    <output for={'live-' + key}>{formatted}</output>
    <input
      id={'live-' + key}
      type="range"
      min={spec.min}
      max={spec.max}
      step={spec.step}
      {value}
      aria-valuetext={formatted}
      style:--fill={(100 * (value - spec.min)) / (spec.max - spec.min) + '%'}
      oninput={(event) => change(key, event.currentTarget.valueAsNumber)}
    />
  </div>
{/snippet}

<dialog
  id="live-preferences"
  bind:this={dialog}
  class:closing
  aria-labelledby="prefs-title"
  oncancel={(event) => {
    event.preventDefault()
    void close()
  }}
  onpointerdown={(event) => {
    if (event.target === dialog && event.clientX < dialog.getBoundingClientRect().left) void close()
  }}
>
  <div class="top">
    <Icon name="settings" />
    <h2 id="prefs-title">Live preferences</h2>
    <button class="close" aria-label="Close preferences" onclick={close}><Icon name="close" /></button>
  </div>
  <div class="sections" role="group" aria-label="Preference sections">
    {#each sections as name}
      <button
        aria-pressed={section === name}
        onclick={() => {
          section = name
          content.scrollTop = 0
        }}>{name}</button
      >
    {/each}
  </div>
  <div class="content" bind:this={content}>
    {#if section === 'Timing'}
      {@render slider('sceneMultiplier')}
      <p class="estimate">
        Allow about <strong>{estimate(400)} s</strong> when busy and <strong>{estimate(0)} s</strong> when quiet.
        Longer scenes fit more operators and monitors.
      </p>
      {@render slider('rotationSpeed')}
      <details>
        <summary>Operators and monitors</summary>
        <p>Each group finishes its relay list. Short lists stay visible for the minimum time.</p>
        {@render slider('relayDwell')}
        {@render slider('groupMinimum')}
      </details>
      <h3>Network Overview</h3>
      {@render slider('overviewInterval')}
      {@render slider('overviewMinimum')}
      {@render slider('settleSeconds')}
      <p>Overview waits for reports to collect. A scheduled return lets the current scene finish.</p>
      <details>
        <summary>Rare events</summary>
        <p>Scale the extra time for each announcement. A single sighting gets the longest hold.</p>
        {@render slider('versionBonus')}
        {@render slider('initBonus')}
        {@render slider('updateBonus')}
      </details>
      <details>
        <summary>Activity and reading time</summary>
        <p>Half-life sets how long it takes a burst of reports to lose half its influence.</p>
        {@render slider('activityMemory')}
        {@render slider('sensitivity')}
        {@render slider('readingMultiplier')}
      </details>
    {:else if section === 'Visuals'}
      <button
        class="sound"
        aria-label="Show live reactions"
        aria-pressed={settings.showReactions}
        onclick={() => configure({ ...settings, showReactions: !settings.showReactions })}
      >
        <Icon name="heart" /> Live reactions {settings.showReactions ? 'on' : 'off'}
      </button>
      <p>Show floating emoji from other viewers. You can still send reactions when this is off.</p>
      <button
        class="sound"
        aria-label="Custom emoji"
        aria-pressed={settings.customEmoji}
        onclick={() => configure({ ...settings, customEmoji: !settings.customEmoji })}
      >
        <Icon name="smile" /> Custom emoji {settings.customEmoji ? 'on' : 'off'}
      </button>
      <p>Turn off to show custom reactions as hearts and use only the six default emoji.</p>
      <h3>Projection</h3>
      <div class="choices" role="group" aria-label="Projection">
        {#each ['auto', 'globe', 'map'] as const as option}
          <button
            aria-pressed={settings.projection === option}
            onclick={() => configure({ ...settings, projection: option })}>{option}</button
          >
        {/each}
      </div>
      <h3>Monitor traces</h3>
      <div class="choices" role="group" aria-label="Monitor traces">
        {#each ['auto', 'projectile', 'fibre'] as const as option}
          <button
            aria-pressed={settings.traces === option}
            onclick={() => configure({ ...settings, traces: option })}>{option}</button
          >
        {/each}
      </div>
      {#if settings.traces === 'auto'}
        <p>Alternate styles after a random number of scenes between these limits.</p>
        {@render slider('traceMin')}
        {@render slider('traceMax')}
      {/if}
      <details>
        <summary>Projectile and fibre</summary>
        {@render slider('projectileSpeed')}
        <p>
          Each fibre pulse uses the monitor’s measured round trip. The fallback applies only when timing is
          missing.
        </p>
        {@render slider('fibreFade')}
        {@render slider('fibreRest')}
        {@render slider('fibreFallback')}
      </details>
      <details>
        <summary>Globe, satellites and zoom</summary>
        {@render slider('globeSpin')}
        {@render slider('orbitSpeed')}
        {@render slider('cameraSpeed')}
        {@render slider('zoomStep')}
        <button class="link" onclick={() => configure(settings, true)}>Reset globe and map zoom</button>
      </details>
      <details>
        <summary>Shooting stars</summary>
        <p>New relays launch one star each. Set the queue to zero to switch them off.</p>
        {@render slider('starLimit')}
        {@render slider('starSpeed')}
        {@render slider('starLength')}
        {@render slider('starSpacing')}
      </details>
    {:else if section === 'Sound'}
      <button class="sound" aria-label="Playback sound" aria-pressed={sound} onclick={toggleSound}>
        <Icon name={sound ? 'sound' : 'mute'} /> Sound {sound ? 'on' : 'off'}
      </button>
      <p>Playback starts muted each visit. Your levels are remembered.</p>
      {@render slider('volume')}
      {@render slider('cueLevel')}
      {@render slider('pulseLevel')}
      <h3>Relay tones</h3>
      {@render slider('accentEvery')}
      {@render slider('pitchRange')}
      <p>Higher round-trip times play higher notes. Accents add an occasional second note.</p>
    {:else}
      <h3>Live reports</h3>
      {@render slider('lookbackMinutes')}
      <p>
        On connection, collect recent reports from your enabled monitors. Changing history or connection times
        refreshes the feed when you close this drawer.
      </p>
      {@render slider('batchSize')}
      <p>
        Sets the sample size for sweeps, new relays, updates and versions. Totals include all reports in the
        group.
      </p>
      <details>
        <summary>Connection timing</summary>
        {@render slider('responseSeconds')}
        {@render slider('retrySeconds')}
      </details>
      <h3>Zaps</h3>
      <div class="amount">
        <label for="live-zapAmount">{watchRanges.zapAmount.label}</label>
        <input
          type="number"
          id="live-zapAmount"
          min="1"
          max="10000"
          value={settings.zapAmount}
          onchange={(e) => {
            change('zapAmount', e.currentTarget.valueAsNumber)
            e.currentTarget.value = String(settings.zapAmount)
          }}
        /> sats
      </div>
      <p>You can adjust this each time before creating an invoice.</p>
    {/if}
  </div>
  <div class="bottom">
    {#if !saved}<p role="status">Storage unavailable. Changes apply for this visit.</p>{/if}
    <button class="reset" onclick={() => configure({ ...watchDefaults }, true)}>Reset defaults</button>
    <button class="done" onclick={close}>Done</button>
  </div>
</dialog>

<style>
  dialog {
    --mint: #66ffd0;
    --line: #24413f;
    --mono: 'Geist Mono', monospace;
    color-scheme: dark;
    position: fixed;
    inset: 0 0 0 auto;
    margin: 0;
    padding: 0;
    width: min(440px, 100%);
    height: calc(100 * var(--dvh));
    max-width: none;
    max-height: none;
    color: #e4faf2;
    background: #061213;
    border: 0;
    border-left: 1px solid #335953;
    box-shadow: -16px 0 72px #0007;
    text-align: left;
    font:
      15px/1.45 Geist,
      sans-serif;
    transition: transform 230ms cubic-bezier(0.2, 0.8, 0.2, 1);
    --pad: clamp(18px, 5vw, 28px);
  }
  dialog[open] {
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
  }
  dialog::backdrop {
    background: #000a0d66;
    backdrop-filter: blur(1.5px);
    transition:
      background-color 200ms ease,
      backdrop-filter 200ms ease;
  }
  dialog.closing {
    transform: translateX(100%);
  }
  dialog.closing::backdrop {
    background: transparent;
    backdrop-filter: none;
  }
  @starting-style {
    dialog[open] {
      transform: translateX(100%);
    }
    dialog[open]::backdrop {
      background: transparent;
      backdrop-filter: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    dialog,
    dialog::backdrop {
      transition: none;
    }
  }
  :global(#live-preferences *) {
    box-sizing: border-box;
  }
  :global(#live-preferences svg) {
    width: 20px;
    height: 20px;
    stroke: currentColor;
    fill: none;
    stroke-width: 1.65;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .top,
  .bottom,
  .amount,
  .sections,
  .choices,
  button,
  summary {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .top {
    color: var(--mint);
    padding: max(14px, env(safe-area-inset-top)) var(--pad) 4px;
  }
  h2 {
    font:
      550 22px/1.2 Geist,
      sans-serif;
    text-transform: none;
    letter-spacing: -0.5px;
    margin: 0;
    color: #e4faf2;
  }
  button,
  summary {
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    justify-content: center;
    padding: 0;
    min-height: 42px;
  }
  button:hover,
  summary:hover,
  button[aria-pressed='true'],
  .link {
    color: var(--mint);
  }
  :focus-visible {
    outline: 2px solid #fff;
    outline-offset: 2px;
  }
  .close {
    margin: 0 -10px 0 auto;
    width: 42px;
    color: #b6d2cb;
  }
  .sections {
    padding: 0 var(--pad);
    border-bottom: 1px solid var(--line);
    gap: 0;
    justify-content: space-between;
  }
  .sections button {
    font: 13px var(--mono);
    color: #a7bfbc;
    position: relative;
    min-height: 48px;
  }
  .sections button[aria-pressed='true'] {
    color: var(--mint);
  }
  .sections button[aria-pressed='true']::after {
    content: '';
    position: absolute;
    inset: auto 0 -1px;
    background: currentColor;
    height: 2px;
    box-shadow: 0 -1px 9px #66ffd052;
  }
  .content {
    overflow: auto;
    overscroll-behavior: contain;
    padding: 24px var(--pad) 32px;
    scrollbar-width: thin;
    scrollbar-color: #37615b transparent;
  }
  .setting {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    gap: 4px 12px;
    margin: 0 0 14px;
  }
  .primary label {
    font-size: 19px;
    font-weight: 500;
    letter-spacing: -0.5px;
  }
  output {
    color: var(--mint);
    font: 13px var(--mono);
  }
  .primary output {
    font:
      30px/1 Pixel,
      var(--mono);
  }
  input[type='range'] {
    grid-column: 1 / -1;
    appearance: none;
    background: linear-gradient(90deg, var(--mint) var(--fill), #2a4a46 var(--fill)) center / 100% 3px
      no-repeat;
    accent-color: var(--mint);
    cursor: pointer;
    margin: 0;
    height: 28px;
    width: 100%;
  }
  input::-webkit-slider-thumb {
    appearance: none;
    height: 14px;
    width: 14px;
    background: var(--mint);
    border-radius: 50%;
    box-shadow: 0 0 0 4px #66ffd01c;
  }
  input::-moz-range-thumb {
    background: var(--mint);
    border: 0;
    box-shadow: 0 0 0 4px #66ffd01c;
  }
  input[type='number'] {
    width: 78px;
    color: var(--mint);
    border: 1px solid var(--line);
    background: #030b0d;
    padding: 8px;
    margin-left: auto;
    font: 14px var(--mono);
  }
  p {
    color: #9eb9b6;
    margin: 0 0 20px;
    font-size: 13px;
  }
  .setting + p {
    margin-top: -6px;
  }
  strong {
    font: 13px var(--mono);
    color: #e4faf2;
    white-space: nowrap;
  }
  h3 {
    font: 500 11px var(--mono);
    text-transform: uppercase;
    letter-spacing: 1.6px;
    color: #a3c4bd;
    margin: 22px 0 15px;
  }
  h3:first-child {
    margin-top: 0;
  }
  .choices {
    gap: 0;
    border-radius: 5px;
    border: 1px solid var(--line);
    margin-bottom: 16px;
  }
  .choices button {
    flex: 1;
    text-transform: capitalize;
    color: #b9d1cf;
    font-size: 14px;
  }
  .choices button[aria-pressed='true'],
  .sound[aria-pressed='true'] {
    color: var(--mint);
    background: #11312a;
  }
  .sound {
    border: 1px solid #335953;
    padding: 0 14px;
    border-radius: 5px;
    margin-bottom: 14px;
  }
  details {
    border-top: 1px solid var(--line);
  }
  summary {
    min-height: 54px;
    justify-content: space-between;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary::after {
    content: '+';
    color: var(--mint);
    font: 20px var(--mono);
  }
  details[open] summary::after {
    content: '−';
  }
  details[open] summary {
    margin-bottom: 6px;
  }
  .amount {
    margin-bottom: 8px;
  }
  .bottom {
    flex-wrap: wrap;
    border-top: 1px solid var(--line);
    padding: 15px var(--pad) max(15px, env(safe-area-inset-bottom));
    justify-content: space-between;
    background: #071819;
  }
  .bottom p {
    width: 100%;
    margin: 0;
    color: #ffbf78;
  }
  .reset {
    color: #b6cfcb;
    font-size: 14px;
  }
  .done {
    min-width: 100px;
    background: var(--mint);
    color: #001711;
    border-radius: 5px;
    font-weight: 600;
  }
  .done:hover {
    color: #001711;
    background: #a1ffe3;
  }
</style>
